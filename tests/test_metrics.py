from concurrent.futures import ThreadPoolExecutor
from datetime import datetime
import http.client
import json
from pathlib import Path
import tempfile
import threading
import time
import unittest
from unittest.mock import patch
from urllib.parse import parse_qs, urlsplit

from app import make_server
from oura import OuraStore
from screen_time import ScreenTimeStore
from withings import MEASURE, TOKEN, WithingsSync, daily_sync_due


class WithingsTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        root = Path(tmp.name)
        self.sync = WithingsSync(OuraStore(root / 'test.sqlite3'), root / 'test.bin', 8765)
        self.credentials = {}
        self.sync.secrets.read = lambda: self.credentials.copy()
        self.sync.secrets.write = lambda data: setattr(self, 'credentials', data.copy())

    def test_daily_sync_respects_local_11am_and_previous_success(self):
        before = datetime.fromisoformat('2026-03-08T10:59:59-04:00')
        at_eleven = datetime.fromisoformat('2026-03-08T11:00:00-04:00')
        self.assertFalse(daily_sync_due({}, at_eleven))
        self.credentials.update(refresh_token='refresh', last_sync='2026-03-07T16:00:00+00:00')
        self.assertFalse(daily_sync_due(self.credentials, before))
        self.assertTrue(daily_sync_due(self.credentials, at_eleven))
        self.credentials['last_sync'] = '2026-03-08T15:00:00+00:00'
        self.assertFalse(daily_sync_due(self.credentials, at_eleven.replace(hour=16)))
        self.assertEqual(self.sync.status()['daily_sync_hour'], 11)

    def test_missed_run_catches_up_once_even_after_restart(self):
        self.credentials.update(refresh_token='refresh')
        afternoon = datetime.fromisoformat('2026-01-02T14:00:00-05:00')
        with patch.object(self.sync, 'import_weights', side_effect=OSError('Offline')) as fetch:
            self.sync.start_sync(scheduled_at=afternoon)
            fetch.assert_called_once()
        restarted = WithingsSync(self.sync.store, self.sync.secrets.path, 8765)
        restarted.secrets = self.sync.secrets
        with patch.object(restarted, 'import_weights') as fetch:
            restarted.start_sync(scheduled_at=afternoon.replace(hour=17))
            fetch.assert_not_called()
            restarted.start_sync(scheduled_at=afternoon.replace(day=3, hour=11))
            fetch.assert_called_once()

    @patch('withings.request_body')
    def test_sign_in_requires_state_and_cookie_and_cannot_switch_accounts(self, request):
        url, cookie = self.sync.begin('example-client', 'example-secret')
        params = parse_qs(urlsplit(url).query)
        self.assertEqual(params['scope'], ['user.metrics'])
        self.assertEqual(params['redirect_uri'], [self.sync.redirect_uri])
        self.assertNotIn('example-secret', url)
        state = params['state'][0]
        with self.assertRaises(ValueError):
            self.sync.callback(state, 'wrong-cookie', 'code')
        request.assert_not_called()
        request.return_value = {'userid': 123, 'access_token': 'access', 'refresh_token': 'refresh',
                                'expires_in': 10800}
        with patch.object(self.sync, 'start_sync') as start:
            self.sync.callback(state, cookie, 'code')
            start.assert_called_once()
            request.assert_called_once_with(TOKEN, {
                'action': 'requesttoken', 'client_id': 'example-client', 'client_secret': 'example-secret',
                'grant_type': 'authorization_code', 'code': 'code', 'redirect_uri': self.sync.redirect_uri})
            with self.assertRaises(ValueError):
                self.sync.callback(state, cookie, 'code')
            self.assertTrue(self.sync.status()['connected'])
            self.assertNotIn('example-secret', json.dumps(self.sync.status()))
            self.sync.disconnect()
            self.assertFalse(self.sync.status()['connected'])
            url, cookie = self.sync.begin()
            request.return_value['userid'] = 456
            self.sync.callback(parse_qs(urlsplit(url).query)['state'][0], cookie, 'code')
            self.assertFalse(self.sync.status()['connected'])
            self.assertEqual(self.credentials['userid'], '123')

    @patch('withings.request_body')
    def test_rotation_pagination_and_repeated_updates(self, request):
        self.credentials.update(client_id='client', client_secret='secret', userid='123',
                                access_token='old', refresh_token='old-refresh', expires_at=0)
        first = {'grpid': 30, 'date': 1700000000, 'modified': 1700000010, 'category': 1,
                 'measures': [{'type': 6, 'unit': -1, 'value': 120}, {'type': 1, 'unit': -3, 'value': 71250}]}
        second = dict(first, grpid=31, date=1700086400, modified=1700086410)
        request.side_effect = [
            {'userid': 123, 'access_token': 'new', 'refresh_token': 'rotated', 'expires_in': 10800},
            {'measuregrps': [first, dict(first, grpid=32, category=2), dict(first, grpid=33, attrib=1)],
             'more': 1, 'offset': 3},
            {'measuregrps': [second], 'more': 0},
            {'measuregrps': [first, dict(second, modified=1700086420,
                                       measures=[{'type': 1, 'unit': -2, 'value': 7101}])]}]
        self.sync.import_weights(self.credentials.copy())
        self.assertEqual(self.credentials['refresh_token'], 'rotated')
        self.assertEqual(request.call_args_list[0].args[1]['grant_type'], 'refresh_token')
        url, fields, token = request.call_args_list[2].args
        self.assertEqual((url, token), (MEASURE, 'new'))
        self.assertEqual((fields['meastype'], fields['category'], fields['offset']), (1, 1, 3))
        self.sync.import_weights(self.credentials.copy())
        self.assertEqual(request.call_args.args[1]['lastupdate'], 1700086409)
        self.assertEqual(self.sync.readings(), [
            {'measured_at': 1700000000, 'kg': 71.25}, {'measured_at': 1700086400, 'kg': 71.01}])
        self.assertEqual(self.sync.store.read_range('2000-01-01', '2099-12-31'), [])

    @patch('withings.request_body')
    def test_incomplete_page_cannot_advance_cursor(self, request):
        self.credentials.update(access_token='access', expires_at=time.time() + 3600)
        request.side_effect = [
            {'more': 1, 'offset': 1, 'measuregrps': [{'grpid': 1, 'date': 1700000000,
                 'modified': 1700000010, 'measures': [{'type': 1, 'value': 71, 'unit': 0}]}]},
            {'more': 1, 'offset': 1, 'measuregrps': []}]
        with self.assertRaises(ValueError):
            self.sync.import_weights(self.credentials.copy())
        self.assertEqual(self.sync.readings(), [])
        self.assertNotIn('last_sync', self.credentials)


class ScreenTimeTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        root = Path(tmp.name)
        self.server = make_server(root / 'vault', root / 'data' / 'test.sqlite3', 0,
                                  {'origin': 'https://journal.example.ts.net', 'login': 'owner@example.com'},
                                  bjj_root=root / 'library')
        self.addCleanup(self.server.server_close)
        threading.Thread(target=self.server.serve_forever, daemon=True).start()
        self.addCleanup(self.server.shutdown)
        self.headers = {'Host': 'journal.example.ts.net', 'Tailscale-User-Login': 'owner@example.com',
                        'Content-Type': 'application/json; charset=utf-8'}

    def request(self, data=None, path='/api/screen-time', **headers):
        conn = http.client.HTTPConnection('127.0.0.1', self.server.server_port)
        try:
            conn.request('GET' if data is None else 'POST', path, json.dumps(data) if data is not None else None,
                         {**self.headers, **headers})
            result = conn.getresponse()
            return result.status, json.loads(result.read())
        finally:
            conn.close()

    def test_private_import_test_and_replace_by_day_and_device(self):
        data = {'date': '2026-01-02', 'device': 'iPhone',
                'apps': [{'name': 'Sample', 'minutes': 62}, {'name': 'Example', 'minutes': 3.5}]}
        for headers in [{'Tailscale-User-Login': 'other@example.com'}, {'Origin': 'https://example.com'}]:
            self.assertEqual(self.request(data, **headers)[0], 403)
        self.assertEqual(self.request({}, '/api/withings/connect', Host=f'localhost:{self.server.server_port}')[0], 403)
        self.assertEqual(self.request(dict(data, test=True))[1]['total_minutes'], 65.5)
        self.assertEqual(self.request()[1]['days'], [])
        for export in [data, data, dict(data, device='Tablet'), dict(data, date='2026-01-03', apps=[])]:
            self.assertEqual(self.request(export)[0], 200)
        self.assertEqual(len(self.request()[1]['days']), 3)
        update = {'date': data['date'], 'device': 'iPhone',
                  'activity': 'Reading (com.example.reader)\n32.5 sec, Music\n3\u202f720 sec\nReading\n17.5 seconds'}
        self.assertEqual(self.request(update)[0], 200)
        self.assertEqual(self.request(dict(update, activity='Reading\nMissing duration'))[0], 400)
        response = self.request(path='/api/screen-time?start=2026-01-02&end=2026-01-02')[1]
        self.assertEqual(len(response['days']), 2)
        by_device = {item['device']: item['apps'] for item in response['days']}
        self.assertEqual(by_device['iPhone'], [{'name': 'Music', 'seconds': 3720},
                                              {'name': 'Reading', 'seconds': 50}])
        self.assertEqual(len(by_device['Tablet']), 2)

    def test_invalid_values_leave_no_partial_snapshots(self):
        data = {'date': '2026-01-02', 'device': 'iPhone', 'apps': [{'name': 'Sample', 'minutes': 1}]}
        for change in [{'date': '2026-02-30'}, {'device': ''}, {'test': 'true'},
                       {'apps': [{'name': 'Bad', 'minutes': -1}]}, {'apps': [{'name': 'Bad', 'seconds': True}]},
                       {'activity': 'Other'}, {'apps': [{'name': 'Bad'}]}]:
            self.assertEqual(self.request({**data, **change})[0], 400)
        self.assertEqual(self.request()[1]['days'], [])

    def test_category_defaults_and_private_overrides_across_dates(self):
        data = {'date': '2026-01-02', 'device': 'iPhone', 'activity': 'Instagram (10m)\nSafari (5m)\nexample.org (1m)'}
        self.request(data)
        self.request(dict(data, date='2026-01-03',
                          activity='instagram (14m)\nwww.reddit.com (6m)\nExample (2m)\nFirefox Focus (3m)'))
        before = self.request()[1]
        self.assertEqual(before['app_categories'], {'Instagram': 'Social media', 'instagram': 'Social media',
                         'www.reddit.com': 'Social media', 'Safari': 'Web & search',
                         'example.org': 'Web & search', 'Example': 'Other', 'Firefox Focus': 'Private browsing'})
        path = '/api/screen-time/category'
        update = {'name': 'Instagram', 'category': 'Work & learning'}
        self.assertEqual(self.request(update, path, Origin='https://example.org')[0], 403)
        self.assertEqual(self.request(dict(update, category='unknown'), path)[0], 400)
        self.assertEqual(self.request(update, path)[0], 200)
        after = self.request()[1]
        self.assertEqual(after['days'], before['days'])
        self.assertEqual(after['last_import'], before['last_import'])
        for name in ('Instagram', 'instagram'):
            self.assertEqual(after['app_categories'][name], 'Work & learning')

    def test_shortcuts_formatted_durations_and_omitted_variable(self):
        data = {'date': 'yesterday', 'device': 'iPhone',
                'activity': 'Reading (com.example.reader)\n1,234.56 sec, Music\n2,000 sec\n'
                            'Notes: 1 hr 2 min 3 sec\nCalendar\n00:09:10\nTest\u00a0App\n1.5 sec.'}
        status, result = self.request(data)
        self.assertEqual(status, 200)
        self.assertEqual(result['app_count'], 5)
        saved = self.request()[1]['days'][0]['apps']
        self.assertEqual({app['name']: app['seconds'] for app in saved},
                         {'Reading': 1234.56, 'Music': 2000, 'Notes': 3723, 'Calendar': 550, 'Test App': 1.5})
        self.assertIn('blue Text', self.request(dict(data, activity='Text'))[1]['error'])
        self.assertIn('entry 2', self.request(dict(data, activity='Reading\n3 sec\nIncomplete'))[1]['error'])
        self.assertEqual(self.request()[1]['days'][0]['apps'], saved)

    def test_shortcuts_display_names_with_parenthesized_durations(self):
        entries = ['Example (3h 44m)', 'Reader (Pro) (11m)', 'example.org (1h 3m)', 'Timer (27s)']
        for activity in ['\n'.join(entries), ', '.join(entries), entries, json.dumps(entries)]:
            with self.subTest(activity=activity):
                status, result = self.request({'date': 'yesterday', 'device': 'iPhone', 'activity': activity})
                self.assertEqual(status, 200)
                self.assertEqual(result['total_minutes'], 298.45)
                days = self.request()[1]['days']
                self.assertEqual(len(days), 1)
                self.assertEqual({app['name']: app['seconds'] for app in days[0]['apps']},
                                 {'Example': 13440, 'Reader (Pro)': 660, 'example.org': 3780, 'Timer': 27})

    def test_ordered_backfill_skips_identical_sends_and_ends_automatically(self):
        first, second, last = '2026-01-02', '2026-01-03', '2026-01-04'
        data = {'device': 'iPhone', 'date': 'yesterday', 'activity': 'Books (20m)\nReader (13m)'}
        self.request(dict(data, date=last))  # An older misdated export must not consume the first day.
        store = ScreenTimeStore(self.server.oura_sync.store)
        store.start_backfill('iPhone', first, last)
        self.assertEqual(self.request()[1]['days'], [])
        self.assertFalse(self.request(dict(data, test=True))[1]['saved'])
        self.assertEqual(self.request()[1]['backfills'][0]['next_date'], first)
        with ThreadPoolExecutor(max_workers=2) as pool:
            results = list(pool.map(self.request, [data, data]))
        self.assertEqual([status for status, _ in results], [200, 200])
        self.assertEqual({item['date'] for _, item in results}, {first})
        self.assertEqual(sum(item['duplicate'] for _, item in results), 1)
        self.assertEqual(self.request(dict(data, activity='Missing time'))[0], 400)
        self.assertEqual(self.request(dict(data, device='Tablet', date=last))[1]['date'], last)
        self.assertEqual(self.request(dict(data, activity='Books (21m)'))[1]['date'], second)
        repeat = self.request(dict(data, activity='Reader (13m), Books (20m)'))[1]
        self.assertTrue(repeat['duplicate'])
        self.assertEqual((repeat['date'], repeat['next_date']), (first, last))
        self.assertEqual(self.request()[1]['backfills'][0]['next_date'], last)
        final = self.request(dict(data, activity='Books (23m)'))[1]
        self.assertEqual(final['date'], last)
        self.assertTrue(final['backfill_complete'])
        self.assertEqual(self.request()[1]['backfills'], [])
        self.assertEqual([row['day'] for row in self.request()[1]['days'] if row['device']=='iPhone'],
                         [first, second, last])
        self.assertEqual(self.request(dict(data, date='2026-01-05'))[1]['date'], '2026-01-05')
