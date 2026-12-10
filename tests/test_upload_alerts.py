import http.server
import importlib.util
import json
import pathlib
import socketserver
import subprocess
import os
import threading
import unittest


ROOT = pathlib.Path(__file__).resolve().parents[1]
SPEC = importlib.util.spec_from_file_location("upload", ROOT / "upload.py")
upload = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(upload)


class AlertHandler(http.server.BaseHTTPRequestHandler):
    request_body = None

    def do_POST(self):
        content_length = int(self.headers["Content-Length"])
        type(self).request_body = json.loads(self.rfile.read(content_length))
        self.send_response(200)
        self.end_headers()
        self.wfile.write(b'{"success":true}')

    def log_message(self, format, *args):
        pass


class UploadAlertTests(unittest.TestCase):
    def test_direct_alert_constants_override_environment_configuration(self):
        """Fails if a scheduler using in-file credentials cannot configure alerts in upload.py."""
        original_url = upload.GOOGLE_APPS_SCRIPT_URL
        original_token = upload.UPLOAD_ALERT_TOKEN
        try:
            upload.GOOGLE_APPS_SCRIPT_URL = "https://script.google.com/macros/s/direct/exec"
            upload.UPLOAD_ALERT_TOKEN = "direct-token"
            self.assertEqual(
                upload.get_upload_alert_config(),
                ("https://script.google.com/macros/s/direct/exec", "direct-token"),
            )
        finally:
            upload.GOOGLE_APPS_SCRIPT_URL = original_url
            upload.UPLOAD_ALERT_TOKEN = original_token

    def test_sends_alert_message_and_private_token_to_configured_endpoint(self):
        """Fails if the scheduler cannot deliver a useful alert to Apps Script."""
        with socketserver.TCPServer(("127.0.0.1", 0), AlertHandler) as server:
            thread = threading.Thread(target=server.serve_forever, daemon=True)
            thread.start()
            try:
                endpoint = f"http://127.0.0.1:{server.server_address[1]}/exec"
                sent = upload.send_upload_alert(
                    "Easy Gold Upload FAILED — 2026-12-10",
                    "File: transaction_histories.csv\nDates: 2026-12-10\nError: Missing gold weight",
                    alert_url=endpoint,
                    alert_token="private-test-token",
                )
            finally:
                server.shutdown()
                thread.join()

        self.assertTrue(sent)
        self.assertEqual(AlertHandler.request_body["token"], "private-test-token")
        self.assertEqual(AlertHandler.request_body["subject"], "Easy Gold Upload FAILED — 2026-12-10")
        self.assertIn("Missing gold weight", AlertHandler.request_body["message"])

    def test_test_alert_command_sends_without_reading_or_uploading_files(self):
        """Fails if the operator cannot test notifications safely on the scheduler device."""
        with socketserver.TCPServer(("127.0.0.1", 0), AlertHandler) as server:
            thread = threading.Thread(target=server.serve_forever, daemon=True)
            thread.start()
            try:
                environment = os.environ.copy()
                environment["GOOGLE_APPS_SCRIPT_URL"] = f"http://127.0.0.1:{server.server_address[1]}/exec"
                environment["UPLOAD_ALERT_TOKEN"] = "private-test-token"
                result = subprocess.run(
                    [os.sys.executable, "-B", str(ROOT / "upload.py"), "--test-alert"],
                    cwd=ROOT,
                    env=environment,
                    capture_output=True,
                    text=True,
                    timeout=15,
                )
            finally:
                server.shutdown()
                thread.join()

        self.assertEqual(result.returncode, 0, result.stderr + result.stdout)
        self.assertEqual(AlertHandler.request_body["token"], "private-test-token")
        self.assertIn("test", AlertHandler.request_body["subject"].lower())


if __name__ == "__main__":
    unittest.main()
