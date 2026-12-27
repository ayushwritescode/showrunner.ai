"""Plays the outside world for the app. Nothing leaves this machine.

Every name in HOSTS leads here (network aliases in compose.yaml), with a certificate that is made at the start and that only this
stack trusts. Calls to AWS go on to the simulator. Everybody else gets a plain "done", and what was asked is kept for the tests:
GET http://world:8090/sent. Sign-in exchanges and headers are never kept.
"""
import http.client
import json
import os
import ssl
import subprocess
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

TRUST, OWN, SENT, LOCK = "/trust", "/tmp/own", [], threading.Lock()
HOSTS = os.environ["HOSTS"].split()


def openssl(*args):
    subprocess.run(["openssl", *args], cwd=OWN, check=True, capture_output=True)


def certificates():
    os.makedirs(OWN, exist_ok=True)
    openssl("req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "30", "-subj", "/CN=stand-ins", "-keyout", "ca.key", "-out", "ca.crt",
            "-addext", "keyUsage=critical,keyCertSign,cRLSign")
    openssl("req", "-newkey", "rsa:2048", "-nodes", "-subj", "/CN=world", "-keyout", "server.key", "-out", "server.csr")
    with open(f"{OWN}/ext", "w") as f:
        f.write("basicConstraints=CA:FALSE\nextendedKeyUsage=serverAuth\nsubjectAltName=" + ",".join(f"DNS:{h}" for h in HOSTS) + "\n")
    openssl("x509", "-req", "-in", "server.csr", "-CA", "ca.crt", "-CAkey", "ca.key", "-set_serial", "1", "-days", "30", "-extfile", "ext", "-out", "server.crt")
    with open(f"{OWN}/ca.crt") as f:
        ours = f.read()
    with open(f"{OWN}/server.key") as f:  # any key will do: the exchange ends here
        account = {"type": "service_account", "project_id": "stand-in", "private_key_id": "1", "private_key": f.read(), "client_email": "stand-in@example.com",
                   "client_id": "1", "token_uri": "https://oauth2.googleapis.com/token"}
    for name, text in (("push.json", json.dumps(account)), ("bundle.crt", ours)):
        with open(f"{TRUST}/{name}", "w") as f:
            f.write(text)


class World(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def body(self):
        if "chunked" not in (self.headers.get("Transfer-Encoding") or "").lower():
            return self.rfile.read(int(self.headers.get("Content-Length") or 0))
        data = b""
        while size := int(self.rfile.readline().split(b";")[0].strip() or b"0", 16):
            data += self.rfile.read(size)
            self.rfile.readline()
        while self.rfile.readline() not in (b"\r\n", b"\n", b""):
            pass
        return data

    def answer(self, status, body, headers):
        self.send_response(status)
        for k, v in headers:
            if k.lower() not in ("transfer-encoding", "connection", "content-length", "server", "date"):
                self.send_header(k, v)
        length = next((v for k, v in headers if k.lower() == "content-length"), None) if self.command == "HEAD" else None
        self.send_header("Content-Length", length or str(len(body)))
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(body)

    def serve(self):
        host, body = (self.headers.get("Host") or "").split(":")[0].lower(), self.body()
        if host.endswith(".amazonaws.com") and ".execute-api." not in host:
            c = http.client.HTTPConnection("aws", 4566, timeout=60)
            c.request(self.command, self.path, body, {k: v for k, v in self.headers.items() if k.lower() not in ("transfer-encoding", "content-length", "connection", "expect")})
            r = c.getresponse()
            return self.answer(r.status, r.read(), r.getheaders())
        if self.path == "/sent":
            with LOCK:
                return self.answer(200, json.dumps(SENT).encode(), [("Content-Type", "application/json")])
        exchange = "oauth" in host or "assertion=" in body.decode("utf-8", "replace")
        if self.path != "/health":
            with LOCK:
                SENT.append({"method": self.command, "host": host, "path": self.path, "body": "" if exchange else body.decode("utf-8", "replace")[:8000]})
        done = {"access_token": "stand-in", "expires_in": 3600, "token_type": "Bearer"} if exchange else {"ok": True, "name": "stand-in", "id": "stand-in", "sid": "SM" + "0" * 32, "status": "queued"}
        self.answer(201 if "twilio" in host else 200, json.dumps(done).encode(), [("Content-Type", "application/json")])

    do_GET = do_POST = do_PUT = do_PATCH = do_DELETE = do_HEAD = serve

    def log_message(self, *args):
        pass


certificates()
tls = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
tls.load_cert_chain(f"{OWN}/server.crt", f"{OWN}/server.key")
secure = ThreadingHTTPServer(("0.0.0.0", 443), World)
secure.socket = tls.wrap_socket(secure.socket, server_side=True, do_handshake_on_connect=False)
threading.Thread(target=secure.serve_forever, daemon=True).start()
ThreadingHTTPServer(("0.0.0.0", 8090), World).serve_forever()
