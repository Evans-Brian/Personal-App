import http.client
import json
import re
from concurrent.futures import ThreadPoolExecutor
import tempfile
import threading
import unittest
from pathlib import Path
from app import make_server

class RemoteAccessTests(unittest.TestCase):
    def test_dashboard_asset_burst_and_task_endpoints(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            host = 'journal.example.ts.net'
            origin = 'https://' + host
            server = make_server(root/'vault', root/'scratch.db', 0, {'origin': origin, 'login': 'owner@example.com'})
            threading.Thread(target=server.serve_forever, daemon=True).start()
            self.addCleanup(server.server_close)
            self.addCleanup(server.shutdown)
            def send(path, data=None, user='owner@example.com'):
                conn = http.client.HTTPConnection('127.0.0.1',server.server_port,timeout=10)
                try:
                    headers={'Host':host, 'Origin':origin, 'Tailscale-User-Login':user, 'Content-Type':'application/json'}
                    conn.request('GET' if data is None else 'POST', path, json.dumps(data) if data else None, headers)
                    response=conn.getresponse()
                    return response.status, response.read()
                finally:
                    conn.close()

            status, markup=send('/')
            self.assertEqual(status,200)
            paths=re.findall(r'(?:src|href)="(/[^"]+\.(?:js|css)(?:\?[^"]+)?)"',markup.decode())
            self.assertGreaterEqual(server.request_queue_size,len(paths))
            with ThreadPoolExecutor(max_workers=len(paths)) as pool:
                for code,body in pool.map(send, paths):
                    self.assertEqual(code,200)
                    self.assertTrue(body)
            day='2026-09-25'
            entry=json.loads(send('/api/entry?date='+day)[1])
            task={'date':day,'revision':entry['revision'],'append':'A test plan'}
            self.assertEqual(send('/api/task-change',task,user='other@example.com')[0],403)
            status, response=send('/api/task-change',task)
            self.assertEqual(status,200)
            self.assertIn('undo',json.loads(response))
            self.assertEqual(send('/api/task-change',task)[0],409)
            for route in ['/api/upcoming?date=2026-09-24','/api/weekly-review?date='+day,
                          '/api/insights?start=2026-09-01&end='+day]:
                self.assertEqual(send(route,user='other@example.com')[0],403)
                self.assertEqual(send(route)[0],200)

    def test_private_proxy_identity_origin_and_save(self):
        with tempfile.TemporaryDirectory() as tmp:
            root=Path(tmp)
            origin='https://journal.example.ts.net'
            server=make_server(root/'vault',root/'data'/'oura.sqlite3',0,{'origin':origin,'login':'owner@example.com'})
            threading.Thread(target=server.serve_forever,daemon=True).start()
            try:
                def request(method,path,headers,body=None):
                    conn=http.client.HTTPConnection('127.0.0.1',server.server_port)
                    conn.request(method,path,body,headers)
                    response=conn.getresponse();status=response.status;data=response.read();conn.close()
                    return status,json.loads(data)
                headers={'Host':'journal.example.ts.net','Tailscale-User-Login':'owner@example.com','Origin':origin,'Content-Type':'application/json'}
                status,entry=request('GET','/api/entry?date=2026-09-26',headers)
                self.assertEqual(status,200)
                body=json.dumps({'date':entry['date'],'period':'morning','content':'Remote test','revision':entry['revision']})
                self.assertEqual(request('POST','/api/entry',headers,body)[0],200)
                for overrides in [{'Origin':'https://evil.example'},{'Tailscale-User-Login':'other@example.com'},{'Host':'evil.example'}]:
                    self.assertEqual(request('GET','/api/config',{**headers,**overrides})[0],403)
                self.assertEqual(request('GET','/api/config',{'Host':'journal.example.ts.net'})[0],403)
                self.assertEqual(request('GET','/api/config',{})[0],200)
            finally:
                server.shutdown();server.server_close()
