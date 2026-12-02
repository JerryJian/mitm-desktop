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
    flow = http.HTTPFlow(
        connection.Client(peername=("127.0.0.1", 0), sockname=("127.0.0.1", 0)),
        connection.Server(address=(value["request"]["host"], value["request"].get("port", 80))),
    )
    flow.id = value["id"]
    flow.request = request_from(value["request"])
    flow.request.timestamp_start = value["request"]["timestampStart"]
    flow.request.timestamp_end = value["request"]["timestampEnd"]
    if value.get("response"):
        response = value["response"]
        flow.response = http.Response.make(response["statusCode"], base64.b64decode(response["body"]), response["headers"])
        flow.response.timestamp_start = response["timestampStart"]
        flow.response.timestamp_end = response["timestampEnd"]
    if value.get("error"):
        from mitmproxy.flow import Error
        flow.error = Error(value["error"])
    return flow


def process(task):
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
