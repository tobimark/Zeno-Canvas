"""Run the README browser journey through the authenticated hosted entrypoint."""
import base64
import hashlib
import os
from pathlib import Path
import socket
import subprocess
import time
import unittest
from tempfile import TemporaryDirectory

from playwright.sync_api import sync_playwright
import browser_release_gate as suite


class HostedGate(suite.ReleaseGate):
    @classmethod
    def setUpClass(cls):
        suite.OUT = Path('test-results/vercel-hosted')
        suite.OUT.mkdir(parents=True, exist_ok=True)
        directory = Path(cls.enterClassContext(TemporaryDirectory(dir=suite.OUT))).resolve()
        cls.directory = directory
        cls.cert, cls.key = directory / 'cert.pem', directory / 'key.pem'
        openssl_config = directory / 'openssl.cnf'
        openssl_config.write_text('[req]\ndistinguished_name = dn\n[dn]\nCN = Zeno test\n', encoding='ascii')
        subprocess.run(['openssl', 'req', '-config', str(openssl_config), '-x509', '-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:prime256v1',
                        '-nodes', '-days', '1', '-subj', '/CN=Zeno test', '-addext', 'subjectAltName=IP:127.0.0.1',
                        '-keyout', str(cls.key), '-out', str(cls.cert)], check=True, capture_output=True)
        public = subprocess.check_output(['openssl', 'x509', '-in', str(cls.cert), '-pubkey', '-noout'])
        der = subprocess.check_output(['openssl', 'pkey', '-pubin', '-outform', 'der'], input=public)
        pin = base64.b64encode(hashlib.sha256(der).digest()).decode('ascii')
        runtime = sync_playwright().start()
        cls.addClassCleanup(runtime.stop)
        cls.browser = runtime.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH'),
                                             args=[f'--ignore-certificate-errors-spki-list={pin}'])
        cls.addClassCleanup(cls.browser.close)

    def setUp(self):
        with socket.socket() as sock:
            sock.bind(('127.0.0.1', 0))
            port = sock.getsockname()[1]
        self.url = f'https://127.0.0.1:{port}'
        env = {key:value for key,value in os.environ.items() if not key.startswith(('ZENO_', 'ARK_', 'OPENAI_'))}
        server = subprocess.Popen(['node', 'tests/hosted-fixture-server.mjs', str(port),
                                   str(self.directory / 'workspace'), str(self.cert), str(self.key)], env=env)
        self.addCleanup(server.wait, 10)
        self.addCleanup(server.terminate)
        for _ in range(80):
            try:
                with socket.create_connection(('127.0.0.1',port), timeout=1):
                    break
            except OSError:
                if server.poll() is not None:
                    raise
                time.sleep(.1)
        else:
            self.fail('Hosted browser harness did not start')
        self.page = self.browser.new_page(viewport={'width':1280,'height':720}, accept_downloads=True,
                                          http_credentials={'username':'zeno','password':'fixture-workspace-password-2026',
                                                            'origin':self.url})
        self.addCleanup(self.page.context.close)
        self.errors, self.outside = [], []
        self.page.on('pageerror', lambda error: self.errors.append(str(error)))
        self.page.on('request', lambda request: self.outside.append(request.url)
                     if not request.url.startswith((self.url+'/', 'blob:', 'data:')) else None)
        self.page.set_default_timeout(10000)


if __name__ == '__main__':
    unittest.main(argv=[__file__, 'HostedGate.test_readme'], verbosity=2)
