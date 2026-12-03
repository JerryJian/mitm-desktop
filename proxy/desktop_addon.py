"""Flow events and correlated debug commands shared by both desktop backends."""
import base64
import asyncio
import json
import os
import sys
from urllib.parse import urlsplit

from mitmproxy import ctx, http
from mitmproxy.connection import Server
from mitmproxy.net.server_spec import ServerSpec
sys.path.insert(0, os.path.dirname(__file__))
from desktop_tools import DebugTools
from desktop_sse import SSECapture

PREFIX = "@mitm-desktop:"


def emit(event):
    sys.stdout.write(PREFIX + json.dumps(event, ensure_ascii=True) + "\n")
    sys.stdout.flush()


def message_data(message, content=None):
    if message is None:
        return None
    if content is None:
        content = message.get_content(strict=False) or b""
    return {
        "headers": list(message.headers.items(multi=True)),
        "httpVersion": message.http_version,
        "body": base64.b64encode(content).decode("ascii"),
        "bodySize": len(content),
        "truncated": False,
        "streamed": bool(message.stream),
        "contentType": message.headers.get("content-type", ""),
        "timestampStart": message.timestamp_start,
        "timestampEnd": message.timestamp_end,
    }


class DesktopBridge:
    def __init__(self):
        self.tools = DebugTools(emit, self.snapshot)
        self.sse = {}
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
        tools_file = os.path.join(ctx.options.confdir, "desktop-tools.json")
        if os.path.isfile(tools_file):
            with open(tools_file, encoding="utf-8") as tools:
                self.tools.configure(json.load(tools))

    def requestheaders(self, flow: http.HTTPFlow):
        self.tools.prepare_headers(flow)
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
            while True:
                line = await asyncio.to_thread(sys.stdin.readline)
                if not line or line.strip() == "@mitm-desktop:shutdown":
                    self.tools.shutdown()
                    ctx.master.shutdown()
                    return
                command = {}
                try:
                    parsed = json.loads(line)
                    if not isinstance(parsed, dict):
                        raise ValueError("引擎操作必须是对象。")
                    command = parsed
                    result = await self.tools.command(command)
                    emit({"type": "command", "id": command.get("id"), "result": result})
                except Exception as error:
                    emit({"type": "command", "id": command.get("id"), "error": str(error)})
        except (OSError, ValueError):
            pass

    def snapshot(self, flow: http.HTTPFlow):
        try:
            if flow.type != "http":
                from desktop_protocols import snapshot
                emit({"type": "flow", "flow": snapshot(flow)})
                return
            request = message_data(flow.request)
            request.update({
                "method": flow.request.method,
                "url": flow.request.pretty_url,
                "host": flow.request.pretty_host,
                "port": flow.request.port,
                "scheme": flow.request.scheme,
                "path": flow.request.path,
            })
            capture = self.sse.get(flow.id)
            response = message_data(flow.response, bytes(capture.content) if capture and not capture.error else None)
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
                    "breakpoint": flow.metadata.get("desktop_breakpoint"),
                    "replayJobId": flow.metadata.get("desktop_job_id"),
                    "sourceId": flow.metadata.get("desktop_source_id"),
                    "sse": {"closed": capture.closed, "error": capture.error, "buffered": False} if capture else flow.metadata.get("desktop_sse"),
                    "websocket": {
                        "messages": [
                            {"index": index, "fromClient": message.from_client, "isText": message.is_text,
                             "content": base64.b64encode(message.content).decode("ascii"),
                             "timestamp": message.timestamp, "dropped": message.dropped}
                            for index, message in enumerate(flow.websocket.messages)
                        ],
                        "closed": flow.websocket.timestamp_end is not None,
                        "holding": flow.id in self.tools.ws_hold,
                        "pending": flow.metadata.get("desktop_ws_pending", []),
                        "closeCode": flow.websocket.close_code,
                        "closeReason": flow.websocket.close_reason,
                    } if flow.websocket else None,
                },
            })
        except Exception as exc:
            emit({"type": "diagnostic", "message": f"Unable to serialize flow: {exc}"})

    async def request(self, flow: http.HTTPFlow):
        await self.tools.request(flow)
        self.snapshot(flow)

    def responseheaders(self, flow: http.HTTPFlow):
        self.tools.response_headers(flow)
        if flow.response.headers.get("content-type", "").split(";")[0].strip().lower() != "text/event-stream":
            return
        # Response breakpoints intentionally buffer whole messages; preserve that policy.
        buffered = any(rule["enabled"] and rule["stage"] == "response" for rule, _ in self.tools.rules["breakpoints"])
        if buffered:
            flow.metadata["desktop_sse"] = {"closed": False, "buffered": True}
            self.snapshot(flow)
            return
        capture = SSECapture(flow.response.headers.get("content-encoding", ""), lambda: self.snapshot(flow))
        self.sse[flow.id] = capture
        previous = flow.response.stream

        def stream(chunk):
            forwarded = previous(chunk) if callable(previous) else chunk
            if isinstance(forwarded, bytes):
                capture.feed(forwarded)
            else:
                forwarded = list(forwarded)
                for part in forwarded:
                    capture.feed(part)
            return forwarded

        flow.response.stream = stream
        self.snapshot(flow)

    def response(self, flow: http.HTTPFlow):
        self.finish_sse(flow)
        self.tools.response(flow)
        self.snapshot(flow)
        self.sse.pop(flow.id, None)
        if not flow.intercepted:
            self.tools.finish(flow)

    def error(self, flow: http.HTTPFlow):
        self.finish_sse(flow)
        self.snapshot(flow)
        self.sse.pop(flow.id, None)
        self.tools.finish(flow)

    def finish_sse(self, flow):
        capture = self.sse.get(flow.id)
        if capture:
            capture.finish()
            flow.metadata["desktop_sse"] = {"closed": True, "error": capture.error, "buffered": False}
        elif "desktop_sse" in flow.metadata:
            flow.metadata["desktop_sse"]["closed"] = True

    def done(self):
        for capture in self.sse.values():
            capture.finish()
            capture.notify()

    def websocket_start(self, flow: http.HTTPFlow):
        self.snapshot(flow)

    async def websocket_message(self, flow: http.HTTPFlow):
        await self.tools.websocket_message(flow)
        self.snapshot(flow)

    def websocket_end(self, flow: http.HTTPFlow):
        self.tools.websocket_end(flow)
        self.snapshot(flow)
        self.tools.active.pop(flow.id, None)

    def dns_request(self, flow):
        self.snapshot(flow)

    def dns_response(self, flow):
        self.snapshot(flow)

    def dns_error(self, flow):
        self.snapshot(flow)

    def tcp_start(self, flow):
        self.snapshot(flow)

    def tcp_message(self, flow):
        self.snapshot(flow)

    def tcp_end(self, flow):
        self.snapshot(flow)

    def tcp_error(self, flow):
        self.snapshot(flow)

    def udp_start(self, flow):
        self.snapshot(flow)

    def udp_message(self, flow):
        self.snapshot(flow)

    def udp_end(self, flow):
        self.snapshot(flow)

    def udp_error(self, flow):
        self.snapshot(flow)


addons = [DesktopBridge()]
