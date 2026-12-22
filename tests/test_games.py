import http.client
import json
import tempfile
import threading
import unittest
from pathlib import Path
from uuid import uuid4

from app import make_server
from games import Games


class GamesTests(unittest.TestCase):
    def setUp(self):
        self.folder = tempfile.TemporaryDirectory()
        self.addCleanup(self.folder.cleanup)
        self.root = Path(self.folder.name)
        self.store = Games(self.root / 'vault')
        self.game = {'action': 'add', 'id': str(uuid4()), 'name': 'Example game', 'url': 'https://example.com/play'}

    def test_add_retry_and_remove(self):
        self.assertEqual(self.store.read(), {'games': []})
        saved = self.store.update(self.game)
        self.assertEqual(Games(self.store.vault).read(), saved)
        self.assertEqual(self.store.update(self.game), saved)
        self.assertEqual(self.store.update({**self.game, 'id': str(uuid4())}), saved)
        remove = {'action': 'remove', 'id': self.game['id']}
        self.assertEqual(self.store.update(remove), {'games': []})
        self.assertEqual(self.store.update(remove), {'games': []})

    def test_reject_unsafe_links_and_conflicting_id(self):
        saved = self.store.update(self.game)
        for url in ('javascript:alert(1)', 'data:text/html,test', '//example.com', 'https://user:pass@example.com', 'https://'):
            with self.subTest(url=url), self.assertRaises(ValueError):
                self.store.update({**self.game, 'id': str(uuid4()), 'url': url})
        with self.assertRaises(ValueError):
            self.store.update({**self.game, 'name': 'Different game'})
        self.assertEqual(self.store.read(), saved)
        self.assertEqual(len(self.store.update({**self.game, 'id': str(uuid4()), 'name': 'Offline game', 'url': ''})['games']), 2)

    def test_http_routes(self):
        server = make_server(self.store.vault, self.root / 'oura.sqlite3', port=0)
        threading.Thread(target=server.serve_forever, daemon=True).start()
        try:
            def request(method, route, data=None, origin=None):
                headers = {'Content-Type': 'application/json'}
                if origin:
                    headers['Origin'] = origin
                conn = http.client.HTTPConnection('127.0.0.1', server.server_port)
                try:
                    conn.request(method, route, json.dumps(data) if data else None, headers)
                    response = conn.getresponse()
                    return response.status, response.read()
                finally:
                    conn.close()

            self.assertEqual(request('GET', '/games.js')[0], 200)
            self.assertEqual(request('GET', '/api/games')[0], 200)
            self.assertEqual(request('POST', '/api/games', self.game, 'https://example.com')[0], 403)
            self.assertEqual(request('POST', '/api/games', self.game)[0], 200)
            self.assertEqual(json.loads(request('GET', '/api/games')[1]), self.store.read())
            self.assertEqual(self.store.read()['games'][0]['name'], 'Example game')
        finally:
            server.shutdown()
            server.server_close()
