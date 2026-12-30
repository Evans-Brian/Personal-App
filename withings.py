"""Private Withings OAuth and incremental weight imports."""
from datetime import datetime, timezone
import json
import math
import secrets
import sqlite3
import threading
import time
from urllib.error import HTTPError, URLError
from urllib.parse import urlencode
from urllib.request import Request, urlopen

from secrets_store import SecretStore


AUTHORIZE = 'https://account.withings.com/oauth2_user/authorize2'
TOKEN = 'https://wbsapi.withings.net/v2/oauth2'
MEASURE = 'https://wbsapi.withings.net/measure'
DAILY_SYNC_HOUR = 11


def daily_sync_due(saved, now):
    """Use the host's local calendar and the previous successful UTC timestamp."""
    if not saved.get('refresh_token') or now.hour < DAILY_SYNC_HOUR:
        return False
    if saved.get('last_scheduled_day') == now.date().isoformat():
        return False
    scheduled = now.replace(hour=DAILY_SYNC_HOUR, minute=0, second=0, microsecond=0)
    last_sync = saved.get('last_sync')
    return not last_sync or datetime.fromisoformat(last_sync) < scheduled


class WithingsError(ValueError):
    def __init__(self, status):
        self.status = status
        messages = {
            401: 'Withings authorization expired. Reconnect on this PC.',
            403: 'Withings denied access. Check the app permissions and reconnect.',
            429: 'Withings rate limit reached. Try again later.',
        }
        super().__init__(messages.get(status, f'Withings returned status {status}. Check the connection.'))


def request_body(url, fields, token=None):
    headers = {'Content-Type': 'application/x-www-form-urlencoded'}
    if token:
        headers['Authorization'] = 'Bearer ' + token
    request = Request(url, data=urlencode(fields).encode(), headers=headers)
    try:
        with urlopen(request, timeout=25) as response:
            result = json.load(response)
    except HTTPError as exc:
        raise WithingsError(exc.code) from None
    except (URLError, OSError, ValueError):
        raise ValueError('Could not read the Withings response. Try syncing again.') from None
    if not isinstance(result, dict) or not isinstance(result.get('status'), int):
        raise ValueError('Invalid Withings response.')
    if result['status'] != 0:
        raise WithingsError(result['status'])
    if not isinstance(result.get('body'), dict):
        raise ValueError('Missing Withings response data.')
    return result['body']


def weight_row(group):
    # A shared scale can return unassigned measurements. Only use confirmed readings.
    if int(group.get('category', 1)) != 1 or int(group.get('attrib', 0)) in (1, 3):
        return None
    weight = next((m for m in group['measures'] if int(m['type']) == 1), None)
    if weight is None:
        return None
    kg = int(weight['value']) * 10 ** int(weight['unit'])
    measured_at = int(group['date'])
    modified = int(group.get('modified', 0))
    group_id = str(group['grpid'])
    if not group_id.isdigit() or not math.isfinite(kg) or kg <= 0 or measured_at <= 0 or modified < 0:
        raise ValueError('Invalid Withings weight measurement.')
    return group_id, measured_at, modified, kg


class WithingsSync:
    def __init__(self, store, secret_path, port):
        self.store = store
        self.secrets = SecretStore(secret_path)
        self.redirect_uri = f'http://localhost:{port}/api/withings/callback'
        self.lock = threading.Lock()
        self.stop = threading.Event()
        self.pending = None
        self.syncing = False
        self.error = None
        with store.connect() as db:
            db.execute('''CREATE TABLE IF NOT EXISTS withings_weights (
                group_id TEXT PRIMARY KEY, measured_at INTEGER NOT NULL,
                modified INTEGER NOT NULL, kg REAL NOT NULL)''')

    def status(self):
        saved = self.secrets.read()
        return {'configured': bool(saved.get('client_id')), 'connected': bool(saved.get('refresh_token')),
                'last_sync': saved.get('last_sync'), 'syncing': self.syncing, 'error': self.error,
                'redirect_uri': self.redirect_uri, 'daily_sync_hour': DAILY_SYNC_HOUR}

    def readings(self):
        with self.store.connect() as db:
            return [{'measured_at': timestamp, 'kg': kg} for timestamp, kg in db.execute(
                'SELECT measured_at,kg FROM withings_weights ORDER BY measured_at,group_id')]

    def begin(self, client_id=None, client_secret=None):
        with self.lock:
            saved = self.secrets.read()
            if client_id is None and client_secret is None:
                client_id, client_secret = saved.get('client_id'), saved.get('client_secret')
            if not all(isinstance(v, str) and 0 < len(v.strip()) < 2000 for v in (client_id, client_secret)):
                raise ValueError('Enter your Withings client ID and client secret.')
            state, cookie = secrets.token_urlsafe(32), secrets.token_urlsafe(32)
            self.pending = (state, cookie, time.monotonic() + 600, client_id.strip(), client_secret.strip())
            url = AUTHORIZE + '?' + urlencode({
                'response_type': 'code', 'client_id': client_id.strip(), 'scope': 'user.metrics',
                'redirect_uri': self.redirect_uri, 'state': state})
            return url, cookie

    def exchange(self, saved, **fields):
        body = request_body(TOKEN, {'action': 'requesttoken', 'client_id': saved['client_id'],
                                   'client_secret': saved['client_secret'], **fields})
        user = str(body.get('userid', ''))
        if not user.isdigit() or not all(isinstance(body.get(k), str) and body[k]
                                         for k in ('access_token', 'refresh_token')):
            raise ValueError('Withings returned incomplete authorization. Reconnect on this PC.')
        if saved.get('userid') and saved['userid'] != user:
            raise ValueError('Use the same Withings account as your saved readings.')
        try:
            expires_in = int(body['expires_in'])
        except (KeyError, TypeError, ValueError, OverflowError):
            raise ValueError('Missing Withings token expiry. Reconnect on this PC.') from None
        saved.update(userid=user, access_token=body['access_token'], refresh_token=body['refresh_token'],
                     expires_at=time.time() + expires_in)
        self.secrets.write(saved)  # Save the rotated refresh token before requesting any data.

    def callback(self, state, cookie, code):
        with self.lock:
            pending = self.pending
            if (not pending or pending[2] < time.monotonic() or not state.isascii() or not cookie.isascii()
                    or not secrets.compare_digest(pending[0], state)
                    or not secrets.compare_digest(pending[1], cookie)):
                raise ValueError('Invalid or expired Withings sign-in. Start again on the Weight tab.')
            self.pending = None
            if not code:
                self.error = 'Withings authorization was canceled.'
                return
            saved = self.secrets.read()
            saved.update(client_id=pending[3], client_secret=pending[4])
            try:
                self.exchange(saved, grant_type='authorization_code', code=code, redirect_uri=self.redirect_uri)
            except (ValueError, OSError) as exc:
                self.error = str(exc)
                return
            self.error = None
        self.start_sync()

    def disconnect(self):
        with self.lock:
            saved = self.secrets.read()
            self.secrets.write({k: saved[k] for k in ('client_id', 'client_secret', 'userid', 'last_sync')
                                if k in saved})
            self.pending = None
            self.error = None

    def measures(self, saved, fields):
        def refresh():
            self.exchange(saved, grant_type='refresh_token', refresh_token=saved['refresh_token'])

        if saved['expires_at'] <= time.time() + 120:
            refresh()
        try:
            return request_body(MEASURE, fields, saved['access_token'])
        except WithingsError as exc:
            if exc.status != 401:
                raise
            refresh()
            return request_body(MEASURE, fields, saved['access_token'])

    def import_weights(self, saved):
        with self.store.connect() as db:
            cursor = db.execute('SELECT MAX(modified) FROM withings_weights').fetchone()[0]
        fields = {'action': 'getmeas', 'meastype': 1, 'category': 1}
        if cursor:
            fields['lastupdate'] = cursor - 1  # Include any other updates in the same second.
        else:
            fields.update(startdate=0, enddate=int(time.time()))
        rows = []
        while True:
            page = self.measures(saved, fields)
            if not isinstance(page.get('measuregrps'), list):
                raise ValueError('Incomplete Withings measurements. Try syncing again.')
            for group in page['measuregrps']:
                row = weight_row(group)
                if row:
                    rows.append(row)
            if not int(page.get('more', 0)):
                break
            offset = int(page['offset'])
            if offset <= fields.get('offset', 0):
                raise ValueError('Withings pagination stopped. Try syncing again.')
            fields['offset'] = offset
        # Commit only after the last page so a failed import never advances the cursor.
        with self.store.connect() as db:
            db.executemany('''INSERT INTO withings_weights(group_id,measured_at,modified,kg) VALUES(?,?,?,?)
                ON CONFLICT(group_id) DO UPDATE SET measured_at=excluded.measured_at,
                modified=excluded.modified,kg=excluded.kg WHERE excluded.modified >= withings_weights.modified''', rows)
        saved['last_sync'] = datetime.now(timezone.utc).isoformat()
        self.secrets.write(saved)

    def start_sync(self, *, scheduled_at=None):
        if not self.lock.acquire(blocking=False):
            return False

        def run():
            try:
                saved = self.secrets.read()
                if scheduled_at is not None:
                    if not daily_sync_due(saved, scheduled_at):
                        return
                    # Claim the day before the network request, including across restarts after a failure.
                    saved['last_scheduled_day'] = scheduled_at.date().isoformat()
                    self.secrets.write(saved)
                if not saved.get('refresh_token'):
                    raise ValueError('Connect Withings on this PC first.')
                self.syncing = True
                self.import_weights(saved)
                self.error = None
            except (WithingsError, OSError) as exc:
                self.error = str(exc)
            except (ValueError, TypeError, KeyError, OverflowError, sqlite3.Error):
                self.error = 'Could not import Withings readings. Check the connection and try again.'
            finally:
                self.syncing = False
                self.lock.release()

        if scheduled_at is None:
            self.syncing = True
            threading.Thread(target=run, daemon=True).start()
        else:
            run()  # The daily worker is already a background thread.
        return True

    def start_worker(self):
        def run():
            checked_day = None
            while not self.stop.wait(30):
                now = datetime.now().astimezone()
                if now.hour >= DAILY_SYNC_HOUR and checked_day != now.date() and self.start_sync(scheduled_at=now):
                    checked_day = now.date()
        threading.Thread(target=run, daemon=True).start()
