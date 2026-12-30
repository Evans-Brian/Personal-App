"""Daily app activity exported by iPhone Shortcuts."""
from datetime import date, datetime, timedelta, timezone
import json
import math
import re


# General defaults. Individual choices, including private site names, stay in the local database.
APP_GROUPS = {
    'Social media': ('X', 'Twitter', 'Instagram', 'Facebook', 'Reddit', 'Snapchat', 'Threads', 'TikTok',
                     'LinkedIn', 'Bluesky', 'Pinterest', 'Tumblr', 'Mastodon', 'x.com', 'twitter.com',
                     'instagram.com', 'facebook.com', 'reddit.com', 'tiktok.com', 'linkedin.com',
                     'threads.net', 'bsky.app', 'pinterest.com', 'snapchat.com'),
    'Communication': ('Messages', 'Phone', 'Mail', 'Gmail', 'FaceTime', 'InCallService', 'WhatsApp',
                      'Messenger', 'Telegram', 'Signal', 'Discord', 'Slack', 'Zoom', 'Teams', 'Outlook',
                      'WhatsApp Messenger', 'mail.google.com', 't.me', 'discord.com', 'web.whatsapp.com'),
    'Work & learning': ('ChatGPT', 'Claude', 'Gemini', 'Calendar', 'Notes', 'Reminders', 'Todoist',
                        'Google Drive', 'Google Docs', 'Notion', 'Duolingo', 'Khan Academy', 'Microsoft Word',
                        'chatgpt.com', 'claude.ai', 'gemini.google.com', 'github.com', 'docs.google.com',
                        'drive.google.com', 'notion.so', 'wikipedia.org', 'Wikipedia'),
    'Web & search': ('Safari', 'Chrome', 'Firefox', 'Web', 'Google', 'Google Chrome', 'Edge', 'Brave',
                     'DuckDuckGo', 'Opera', 'Arc', 'google.com', 'bing.com', 'duckduckgo.com'),
    'Private browsing': ('Firefox Focus', 'Firefox Klar'),
    'Entertainment': ('YouTube', 'YouTube Music', 'Spotify', 'Music', 'Podcasts', 'Netflix', 'Prime Video',
                      'Hulu', 'Disney+', 'Apple TV', 'TV', 'Books', 'Kindle', 'Twitch', 'youtube.com',
                      'youtu.be', 'netflix.com', 'twitch.tv', 'spotify.com', 'disneyplus.com'),
    'Games': ('Chess', 'Chess.com', 'Wordle', 'Roblox', 'Minecraft', 'Pokémon GO', 'Candy Crush Saga',
              'lichess.org', 'roblox.com', 'geoguessr.com', 'gamecenter'),
    'News & sports': ('News', 'ESPN', 'CNN', 'NBC News', 'WSJ', 'FOX News', 'NPR', 'CNBC', 'Apple News',
                      'The New York Times', 'BBC News', 'espn.com', 'npr.org', 'nytimes.com', 'wsj.com',
                      'bbc.com', 'cnn.com', 'news.google.com', 'substack.com'),
    'Health & fitness': ('Health', 'Fitness', 'Workout', 'Oura', 'Withings', 'Fitbit', 'Strava', 'Garmin Connect',
                         'MyFitnessPal', 'Apple Health', 'Headspace', 'Calm', 'Peloton', 'strava.com'),
    'Shopping & food': ('Amazon', 'Instacart', 'DoorDash', 'Uber Eats', 'Grubhub', 'Yelp', 'Target',
                        'Walmart', 'Shop', 'Etsy', 'eBay', 'amazon.com', 'doordash.com', 'etsy.com', 'ebay.com'),
    'Travel & maps': ('Maps', 'Google Maps', 'Waze', 'Uber', 'Lyft', 'ParkMobile', 'Airbnb', 'Transit',
                      'maps.google.com', 'airbnb.com', 'booking.com', 'expedia.com'),
    'Finance': ('Wallet', 'Venmo', 'PayPal', 'Capital One', 'Chase', 'Cash App', 'Coinbase', 'Bank of America',
                'Yahoo Finance', 'Fidelity', 'crypto.com', 'paypal.com', 'venmo.com', 'finance.yahoo.com'),
    'Utilities': ('Settings', 'Camera', 'Photos', 'Clock', 'Calculator', 'Files', 'Weather', 'App Store', 'Home',
                  'Find My', 'Remote', 'Shortcuts', 'Authenticator', 'Tailscale', 'NordVPN', 'System Settings',
                  'User Authentication', 'SoftwareUpdateUIService', 'AuthenticationServicesUI', 'ScreenTimeUnlock'),
    'Other': (),
}
APP_CATEGORIES = {name.casefold(): category for category, names in APP_GROUPS.items() for name in names}


def default_category(name):
    # App Store subtitles follow a colon. A site can arrive as a subdomain.
    key = name.partition(':')[0].strip().casefold()
    while key:
        if key in APP_CATEGORIES:
            return APP_CATEGORIES[key]
        key = key.partition('.')[2]
    return 'Web & search' if re.fullmatch(r'(?:[\w-]+\.)+[a-z]{2,}', name, re.I) else 'Other'


def calendar_day(value):
    if isinstance(value, str):
        try:
            day = date.fromisoformat(value)
            if day.isoformat() == value:
                return value
        except ValueError:
            pass
    raise ValueError('Use a date in YYYY-MM-DD format.')


# Shortcuts can use grouped seconds (1,234.56 sec) as well as ungrouped or space-separated numbers.
NUMBER = r'(?:[1-9]\d{0,2}(?:,\d{3})+(?:\.\d+)?|\d+(?:[ \u00a0\u202f]\d{3})*(?:[.,]\d+)?)'
PART = rf'({NUMBER})\s*(hours?|hrs?|h|minutes?|mins?|m|seconds?|secs?|s)\b\.?'
DURATION = rf'(?:{PART}(?:(?:[ \t]*,[ \t]*|[ \t]+){PART}){{0,2}}|\d{{1,2}}:[0-5]\d:[0-5]\d)'
ENTRY = re.compile(
    r'(?P<name>[^\r\n]{1,512}?)(?:[ \t]*[:–—-]\s*|\s+)'
    rf'(?P<duration>\([ \t]*{DURATION}[ \t]*\)|{DURATION})'
    r'[ \t]*(?:[,;\r\n]\s*|$)', re.IGNORECASE)
UNITS = {'h': 3600, 'm': 60, 's': 1}


def duration_seconds(duration):
    duration = duration.strip('() \t')
    if ':' in duration:
        hours, minutes, seconds = map(int, duration.split(':'))
        return hours * 3600 + minutes * 60 + seconds
    total = 0
    for value, unit in re.findall(PART, duration, re.IGNORECASE):
        value = ''.join(value.split())
        if '.' in value or re.fullmatch(r'[1-9]\d{0,2}(?:,\d{3})+', value):
            value = value.replace(',', '')
        total += float(value.replace(',', '.')) * UNITS[unit[0].lower()]
    return total


def parse_activity(text):
    """Read the Shortcuts display list or its detailed seconds export."""
    if isinstance(text, list) and all(isinstance(item, str) for item in text):
        text = '\n'.join(text)
    if not isinstance(text, str) or not text.strip():
        raise ValueError('Activity is empty. Check Screen Time access and select Apps on your iPhone.')
    text = text.strip()
    if text.casefold() in ('activity', 'text'):
        raise ValueError('Select the blue Text variable from Get text from Activity for the activity field.')
    if text.startswith('[') and text.endswith(']'):
        items = json.loads(text)
        if not all(isinstance(item, str) for item in items):
            return items
        text = '\n'.join(items)
    apps = []
    position = 0
    while position < len(text):
        entry = ENTRY.match(text, position)
        if not entry:
            raise ValueError(f'Could not read the name and duration for entry {len(apps) + 1}. '
                             'Preview the Text from Get text from Activity in Shortcuts.')
        name = ' '.join(entry['name'].split())
        name = re.sub(r'\s+\([\w-]+(?:\.[\w-]+)+\)$', '', name)
        apps.append({'name': name, 'seconds': duration_seconds(entry['duration'])})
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
            db.execute('''CREATE TABLE IF NOT EXISTS screen_time_backfill (
                device TEXT PRIMARY KEY COLLATE NOCASE, first_day TEXT NOT NULL,
                last_day TEXT NOT NULL, next_day TEXT NOT NULL)''')
            db.execute('''CREATE TABLE IF NOT EXISTS screen_time_categories (
                name TEXT PRIMARY KEY, category TEXT NOT NULL)''')

    def set_category(self, name, category):
        name = label(name, 'app')
        if not isinstance(category, str) or category not in APP_GROUPS:
            raise ValueError('Choose one of the available categories.')
        with self.store.connect() as db:
            db.execute('''INSERT INTO screen_time_categories(name,category) VALUES(?,?)
                ON CONFLICT(name) DO UPDATE SET category=excluded.category''', (name.casefold(), category))
        return {'name': name, 'category': category}

    def start_backfill(self, device, first_day, last_day):
        """Activate an ordered, finite import for one device from the local host."""
        device = label(device, 'device')
        first_day, last_day = calendar_day(first_day), calendar_day(last_day)
        if first_day > last_day or last_day >= date.today().isoformat():
            raise ValueError('Choose a range of completed days in ascending order.')
        with self.store.connect() as db:
            db.execute('''INSERT INTO screen_time_backfill(device,first_day,last_day,next_day)
                VALUES(?,?,?,?)''', (device, first_day, last_day, first_day))

    def save(self, data):
        device = label(data.get('device'), 'device')
        if ('apps' in data) == ('activity' in data):
            raise ValueError('Provide either an apps array or Activity text.')
        apps = normalize_apps(data['apps'] if 'apps' in data else parse_activity(data['activity']))
        test = data.get('test', False)
        if not isinstance(test, bool):
            raise ValueError('Use a Boolean for test.')
        total = sum(app['seconds'] for app in apps)
        result = {'ok': True, 'saved': not test, 'device': device,
                  'app_count': len(apps), 'total_minutes': round(total / 60, 3)}
        with self.store.connect() as db:
            # Serialize date assignment, duplicate detection and the write across concurrent requests.
            db.execute('BEGIN' if test else 'BEGIN IMMEDIATE')
            backfill = db.execute('''SELECT first_day,last_day,next_day FROM screen_time_backfill
                WHERE device=?''', (device,)).fetchone()
            if backfill:
                first, last, day = backfill
                # Only compare confirmed days in this batch. A previous export may have used the wrong date.
                for previous, payload in db.execute('''SELECT day,apps_json FROM screen_time
                        WHERE device=? AND day>=? AND day<?''', (device, first, day)):
                    if json.loads(payload) == apps:
                        return {**result, 'date': previous, 'duplicate': True, 'next_date': day}
                result.update(duplicate=False, next_date=day)
            else:
                day = data.get('date')
                if day == 'yesterday':
                    day = (date.today() - timedelta(days=1)).isoformat()
                day = calendar_day(day)
            result['date'] = day
            if not test:
                db.execute('''INSERT INTO screen_time(day,device,apps_json,imported_at) VALUES(?,?,?,?)
                    ON CONFLICT(day,device) DO UPDATE SET apps_json=excluded.apps_json,
                    imported_at=excluded.imported_at WHERE screen_time.apps_json<>excluded.apps_json''',
                    (day, device, json.dumps(apps), datetime.now(timezone.utc).isoformat()))
                if backfill:
                    if day == last:
                        db.execute('DELETE FROM screen_time_backfill WHERE device=?', (device,))
                        result.update(next_date=None, backfill_complete=True)
                    else:
                        next_day = (date.fromisoformat(day) + timedelta(days=1)).isoformat()
                        db.execute('UPDATE screen_time_backfill SET next_day=? WHERE device=?', (next_day, device))
                        result['next_date'] = next_day
        return result

    def read(self, start=None, end=None):
        start = calendar_day(start) if start else '0001-01-01'
        end = calendar_day(end) if end else '9999-12-31'
        if start > end:
            raise ValueError('Choose a start date on or before the end date.')
        with self.store.connect() as db:
            db.execute('BEGIN')  # Read the device list and daily snapshots at the same point in time.
            devices = [name for name, in db.execute('SELECT DISTINCT device FROM screen_time ORDER BY device')]
            last_import = db.execute('SELECT MAX(imported_at) FROM screen_time').fetchone()[0]
            backfills = [{'device': device, 'start': first, 'end': last, 'next_date': next_day}
                         for device, first, last, next_day in db.execute(
                             'SELECT device, first_day, last_day, next_day FROM screen_time_backfill')]
            days = [{'day': day, 'device': device, 'apps': json.loads(apps)} for day, device, apps in db.execute(
                '''SELECT day,device,apps_json FROM screen_time AS s WHERE day BETWEEN ? AND ?
                AND NOT EXISTS (SELECT 1 FROM screen_time_backfill AS b
                    WHERE b.device=s.device AND s.day BETWEEN b.next_day AND b.last_day)
                ORDER BY day''', (start, end))]
            overrides = dict(db.execute('SELECT name,category FROM screen_time_categories'))
        names = {app['name'] for day in days for app in day['apps']}
        categories = {name: overrides.get(name.casefold(), default_category(name)) for name in names}
        return {'devices': devices, 'last_import': last_import, 'days': days, 'backfills': backfills,
                'categories': list(APP_GROUPS), 'app_categories': categories}
