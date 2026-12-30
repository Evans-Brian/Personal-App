"""Daily app activity exported by iPhone Shortcuts."""
from datetime import date, datetime, timedelta, timezone
import json
import math
import re


def calendar_day(value):
    if isinstance(value, str):
        try:
            day = date.fromisoformat(value)
            if day.isoformat() == value:
                return value
        except ValueError:
            pass
    raise ValueError('Use a date in YYYY-MM-DD format.')


PART = r'(\d+(?:[ \u00a0\u202f]\d{3})*(?:[.,]\d+)?)\s*(hours?|hrs?|h|minutes?|mins?|m|seconds?|secs?|s)\b'
ENTRY = re.compile(
    r'(?P<name>[^\r\n]{1,512}?)(?:[ \t]*[:–-]\s*|\s+)'
    rf'(?P<duration>{PART}(?:(?:[ \t]*,[ \t]*|[ \t]+){PART}){{0,2}})'
    r'[ \t]*(?:[,;\r\n]\s*|$)', re.IGNORECASE)
UNITS = {'h': 3600, 'm': 60, 's': 1}


def parse_activity(text):
    """Accept Shortcuts text such as 'App (com.example.app)\n65.5 sec' or 'App: 1 hr 5 min'."""
    if not isinstance(text, str) or not text.strip():
        raise ValueError('Activity is empty. Check Screen Time access and select Apps on your iPhone.')
    text = text.strip()
    if text.startswith('['):
        return json.loads(text)
    apps = []
    position = 0
    while position < len(text):
        entry = ENTRY.match(text, position)
        if not entry:
            raise ValueError('Each app needs a name and a duration. Check the Activity text in Shortcuts.')
        name = re.sub(r'\s+\([\w-]+(?:\.[\w-]+)+\)$', '', entry['name'].strip())
        seconds = sum(float(''.join(amount.split()).replace(',', '.')) * UNITS[unit[0].lower()]
                      for amount, unit in re.findall(PART, entry['duration'], re.IGNORECASE))
        apps.append({'name': name, 'seconds': seconds})
        position = entry.end()
    return apps


def label(value, field):
    if not isinstance(value, str) or not value.strip() or len(value) > 512 or not value.isprintable():
        raise ValueError(f'Each {field} needs a name.')
    return value.strip()


def normalize_apps(apps):
    if not isinstance(apps, list) or len(apps) > 2000:
        raise ValueError('Send an array of apps with a name and minutes or seconds for each.')
    totals = {}
    for app in apps:
        if not isinstance(app, dict) or ('minutes' in app) == ('seconds' in app):
            raise ValueError('Each app needs either minutes or seconds.')
        name = label(app.get('name'), 'app')
        amount = app.get('seconds', app.get('minutes'))
        if type(amount) not in (int, float) or not 0 <= amount <= 90000:
            raise ValueError('App durations must be nonnegative numbers.')
        seconds = amount if 'seconds' in app else amount * 60
        item = totals.setdefault(name.casefold(), {'name': name, 'seconds': 0})
        item['seconds'] += seconds
        if item['seconds'] > 25 * 3600:
            raise ValueError('An app duration exceeds a calendar day. Check the time units.')
    for item in totals.values():
        item['seconds'] = round(item['seconds'], 3)
    return sorted(totals.values(), key=lambda app: (-app['seconds'], app['name'].casefold()))


class ScreenTimeStore:
    def __init__(self, store):
        self.store = store
        with store.connect() as db:
            db.execute('''CREATE TABLE IF NOT EXISTS screen_time (
                day TEXT NOT NULL, device TEXT NOT NULL COLLATE NOCASE,
                apps_json TEXT NOT NULL, imported_at TEXT NOT NULL, PRIMARY KEY(day,device))''')

    def save(self, data):
        day = data.get('date')
        if day == 'yesterday':
            day = (date.today() - timedelta(days=1)).isoformat()
        day = calendar_day(day)
        device = label(data.get('device'), 'device')
        if ('apps' in data) == ('activity' in data):
            raise ValueError('Provide either an apps array or Activity text.')
        apps = normalize_apps(data['apps'] if 'apps' in data else parse_activity(data['activity']))
        test = data.get('test', False)
        if not isinstance(test, bool):
            raise ValueError('Use a Boolean for test.')
        if not test:
            # Each export is a complete day. Replace the snapshot as one transaction.
            with self.store.connect() as db:
                db.execute('''INSERT INTO screen_time(day,device,apps_json,imported_at) VALUES(?,?,?,?)
                    ON CONFLICT(day,device) DO UPDATE SET apps_json=excluded.apps_json,
                    imported_at=excluded.imported_at''',
                    (day, device, json.dumps(apps), datetime.now(timezone.utc).isoformat()))
        total = sum(app['seconds'] for app in apps)
        return {'ok': True, 'saved': not test, 'date': day, 'device': device,
                'app_count': len(apps), 'total_minutes': round(total / 60, 3)}

    def read(self, start=None, end=None):
        start = calendar_day(start) if start else '0001-01-01'
        end = calendar_day(end) if end else '9999-12-31'
        if start > end:
            raise ValueError('Choose a start date on or before the end date.')
        with self.store.connect() as db:
            db.execute('BEGIN')  # Read the device list and daily snapshots at the same point in time.
            devices = [name for name, in db.execute('SELECT DISTINCT device FROM screen_time ORDER BY device')]
            last_import = db.execute('SELECT MAX(imported_at) FROM screen_time').fetchone()[0]
            days = [{'day': day, 'device': device, 'apps': json.loads(apps)} for day, device, apps in db.execute(
                'SELECT day,device,apps_json FROM screen_time WHERE day BETWEEN ? AND ? ORDER BY day', (start, end))]
        return {'devices': devices, 'last_import': last_import, 'days': days}
