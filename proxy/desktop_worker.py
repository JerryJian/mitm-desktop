"""Offline mitmproxy operations. Never opens a proxy listener."""
import asyncio
import base64
import io
import json
import sys
import os

sys.path.insert(0, os.path.dirname(__file__))
from mitmproxy import ctx, connection, flowfilter, http
from desktop_tools import request_from


def restore(value):
    if value.get("kind") in ("dns", "tcp", "udp"):
        from mitmproxy.io import FlowReader
        return next(FlowReader(io.BytesIO(base64.b64decode(value["nativeFlow"], validate=True))).stream())
    flow = http.HTTPFlow(
        connection.Client(peername=("127.0.0.1", 0), sockname=("127.0.0.1", 0)),
        connection.Server(address=(value["request"]["host"], value["request"].get("port", 80))),
    )
    flow.id = value["id"]
    request = value["request"]
    try:
        flow.request = http.Request.make(request["method"], request["url"], base64.b64decode(request["body"]),
                                         [(name.encode(), content.encode()) for name, content in request["headers"]])
    except ValueError:
        flow.request = http.Request.make("GET", f'http://{request["host"]}:{request.get("port", 80)}/')
        flow.request.method = request["method"]
        flow.request.path = request["path"]
        flow.request.headers = http.Headers([(name.encode(), content.encode()) for name, content in request["headers"]])
        flow.request.content = base64.b64decode(request["body"])
    flow.request.http_version = request["httpVersion"]
    flow.request.scheme = request["scheme"]
    flow.request.timestamp_start = value["request"]["timestampStart"]
    flow.request.timestamp_end = value["request"]["timestampEnd"]
    if value.get("response"):
        response = value["response"]
        flow.response = http.Response.make(response["statusCode"], base64.b64decode(response["body"]),
                                           [(name.encode(), content.encode()) for name, content in response["headers"]])
        flow.response.timestamp_start = response["timestampStart"]
        flow.response.timestamp_end = response["timestampEnd"]
        flow.response.http_version = response["httpVersion"]
        flow.response.reason = response["reason"]
    if value.get("websocket"):
        from mitmproxy.websocket import WebSocketData, WebSocketMessage
        flow.websocket = WebSocketData()
        for item in value["websocket"]["messages"]:
            message = WebSocketMessage(1 if item["isText"] else 2, item["fromClient"], base64.b64decode(item["content"]), item["timestamp"])
            message.dropped = item.get("dropped", False)
            flow.websocket.messages.append(message)
        if value["websocket"].get("closed"):
            flow.websocket.timestamp_end = flow.request.timestamp_end
            flow.websocket.close_code = value["websocket"].get("closeCode")
            flow.websocket.close_reason = value["websocket"].get("closeReason")
    if value.get("error"):
        from mitmproxy.flow import Error
        flow.error = Error(value["error"])
    return flow


def process(task):
    if task["operation"] == "writeNative":
        from mitmproxy.io import FlowWriter
        output = io.BytesIO()
        writer = FlowWriter(output)
        for value in task["flows"]:
            writer.add(restore(value))
        return {"content": base64.b64encode(output.getvalue()).decode("ascii")}
    if task["operation"] == "readNative":
        from mitmproxy.io import FlowReader
        import desktop_addon
        events = []
        desktop_addon.emit = events.append
        bridge = desktop_addon.DesktopBridge()
        for flow in FlowReader(io.BytesIO(base64.b64decode(task["content"], validate=True))).stream():
            bridge.snapshot(flow)
        errors = [event["message"] for event in events if event["type"] == "diagnostic"]
        if errors:
            raise ValueError("; ".join(errors))
        return {"flows": [event["flow"] for event in events if event["type"] == "flow"]}
    if task["operation"] == "filter":
        parsed = flowfilter.parse(task["expression"])
        if parsed is None:
            raise ValueError("无效的 mitmproxy 过滤表达式。")
        return {"ids": [value["id"] for value in task["flows"] if flowfilter.match(parsed, restore(value))]}
    raise ValueError("未知离线操作。")


class Worker:
    async def running(self):
        try:
            task = json.loads(await asyncio.to_thread(sys.stdin.readline))
            result = process(task)
            print("@mitm-worker:" + json.dumps({"result": result}, ensure_ascii=True), flush=True)
        except Exception as error:
            print("@mitm-worker:" + json.dumps({"error": str(error)}, ensure_ascii=True), flush=True)
        finally:
            ctx.master.shutdown()


addons = [Worker()]
