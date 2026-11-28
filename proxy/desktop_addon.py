"""Bounded, one-way IPC from mitmproxy to the Electron parent process."""
import base64
import asyncio
import json
import os
import sys
from urllib.parse import urlsplit

from mitmproxy import ctx, http
from mitmproxy.connection import Server
from mitmproxy.net.server_spec import ServerSpec

PREFIX = "@mitm-desktop:"
BODY_LIMIT = 256 * 1024


def emit(event):
    sys.stdout.write(PREFIX + json.dumps(event, ensure_ascii=True) + "\n")
    sys.stdout.flush()


def message_data(message):
    if message is None:
        return None
    content = message.get_content(strict=False) or b""
    return {
        "headers": list(message.headers.items(multi=True)),
        "httpVersion": message.http_version,
        "body": base64.b64encode(content[:BODY_LIMIT]).decode("ascii"),
        "bodySize": len(content),
        "truncated": len(content) > BODY_LIMIT,
        "streamed": bool(message.stream),
        "contentType": message.headers.get("content-type", ""),
        "timestampStart": message.timestamp_start,
        "timestampEnd": message.timestamp_end,
    }


class DesktopBridge:
    def __init__(self):
        address = os.environ.get("MITM_DESKTOP_UPSTREAM_PROXY", "")
        self.upstream = None
        if address:
            url = urlsplit(address)
            self.upstream = ServerSpec((url.scheme, (url.hostname, url.port or (443 if url.scheme == "https" else 80))))

    def load(self, loader):
        options_file = os.environ.get("MITM_DESKTOP_NATIVE_OPTIONS_FILE", "")
        if options_file:
            with open(options_file, encoding="utf-8") as options:
                ctx.options.update(**json.load(options))

    def requestheaders(self, flow: http.HTTPFlow):
        # Native upstream mode sets .via itself. Local capture has no upstream
        # mode, so route it here before the lazy server connection is opened.
        if self.upstream is not None and flow.server_conn.via != self.upstream:
            if flow.server_conn.timestamp_start is not None:
                flow.server_conn = Server(address=flow.server_conn.address)
            flow.server_conn.via = self.upstream

    def running(self):
        self.shutdown_task = asyncio.create_task(self.wait_for_shutdown())
        emit({"type": "ready"})

    async def wait_for_shutdown(self):
        # A dedicated stdin message lets mitmproxy run addon.done() and flush
        # native save/replay/HAR state before exiting. No control port is opened.
        try:
            line = await asyncio.to_thread(sys.stdin.readline)
            if line.strip() == "@mitm-desktop:shutdown":
                ctx.master.shutdown()
        except (OSError, ValueError):
            pass

    def snapshot(self, flow: http.HTTPFlow):
        try:
            request = message_data(flow.request)
            request.update({
                "method": flow.request.method,
                "url": flow.request.pretty_url,
                "host": flow.request.pretty_host,
                "port": flow.request.port,
                "scheme": flow.request.scheme,
                "path": flow.request.path,
            })
            response = message_data(flow.response)
            if response is not None:
                response.update({
                    "statusCode": flow.response.status_code,
                    "reason": flow.response.reason,
                })
            emit({
                "type": "flow",
                "flow": {
                    "id": flow.id,
                    "request": request,
                    "response": response,
                    "error": flow.error.msg if flow.error else None,
                    "client": str(flow.client_conn.peername),
                    "server": str(flow.server_conn.peername),
                },
            })
        except Exception as exc:
            emit({"type": "diagnostic", "message": f"Unable to serialize flow: {exc}"})

    def request(self, flow: http.HTTPFlow):
        self.snapshot(flow)

    def response(self, flow: http.HTTPFlow):
        self.snapshot(flow)

    def error(self, flow: http.HTTPFlow):
        self.snapshot(flow)


addons = [DesktopBridge()]
