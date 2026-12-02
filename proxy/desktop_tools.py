"""Interactive debugging operations on mitmproxy's own asyncio event loop."""
import asyncio
import base64
import copy
import mimetypes
import time
import uuid
from pathlib import Path
from urllib.parse import urlsplit

from mitmproxy import connection, ctx, flowfilter, http


def default_tools():
    return {"breakpoints": [], "mapLocal": [], "mapRemote": []}


def validate_tools(value):
    if not isinstance(value, dict):
        raise ValueError("调试规则必须是对象。")
    result = default_tools()
    compiled = {}
    for group in result:
        rules = value.get(group, [])
        if not isinstance(rules, list) or len(rules) > 200:
            raise ValueError("每类规则最多支持 200 项。")
        compiled[group] = []
        ids = set()
        for rule in rules:
            if not isinstance(rule, dict) or not isinstance(rule.get("id"), str) or rule["id"] in ids:
                raise ValueError("规则 ID 无效或重复。")
            ids.add(rule["id"])
            if not isinstance(rule.get("enabled"), bool) or not isinstance(rule.get("filter"), str):
                raise ValueError("规则启用状态或过滤表达式无效。")
            expression = rule["filter"].strip()
            if not expression:
                raise ValueError("请输入匹配条件，例如 ~u example.com。")
            parsed = flowfilter.parse(expression)
            if parsed is None:
                raise ValueError(f"无效的 mitmproxy 过滤表达式：{expression}")
            item = {"id": rule["id"], "enabled": rule["enabled"], "filter": expression}
            if group == "breakpoints":
                if rule.get("stage") not in ("request", "response"):
                    raise ValueError("断点阶段必须为请求或响应。")
                item["stage"] = rule["stage"]
            elif group == "mapLocal":
                if not isinstance(rule.get("file"), str) or not Path(rule["file"]).is_absolute():
                    raise ValueError("本地映射需要选择绝对路径文件。")
                if not isinstance(rule.get("statusCode"), int) or not 200 <= rule["statusCode"] <= 599:
                    raise ValueError("本地映射状态码必须在 200–599 之间。")
                content_type = rule.get("contentType", "")
                if not isinstance(content_type, str) or "\r" in content_type or "\n" in content_type:
                    raise ValueError("映射内容类型无效。")
                item.update(file=rule["file"], statusCode=rule["statusCode"], contentType=content_type)
            else:
                target = urlsplit(rule.get("url", ""))
                if target.scheme not in ("http", "https") or not target.hostname or target.username or target.password:
                    raise ValueError("远程映射必须填写不带账号密码的 HTTP/HTTPS 完整地址。")
                item["url"] = rule["url"]
            result[group].append(item)
            compiled[group].append((item, parsed))
    return result, compiled


def body_bytes(value):
    if not isinstance(value, str):
        raise ValueError("正文必须是 Base64 字符串。")
    try:
        return base64.b64decode(value, validate=True)
    except ValueError as error:
        raise ValueError("正文 Base64 无效。") from error


def edited_headers(value):
    if not isinstance(value, list):
        raise ValueError("报文头必须为名称/值列表。")
    result = []
    for pair in value:
        if not isinstance(pair, list) or len(pair) != 2 or not all(isinstance(v, str) for v in pair):
            raise ValueError("报文头格式无效。")
        name, content = pair
        if not name or any(char in name for char in "\r\n\0:") or any(char in content for char in "\r\n\0"):
            raise ValueError("报文头含非法字符。")
        if name.lower() not in ("content-length", "transfer-encoding", "connection", "proxy-connection"):
            result.append((name.encode("utf-8"), content.encode("utf-8")))
    return http.Headers(result)


def request_from(value):
    if not isinstance(value, dict):
        raise ValueError("请求格式无效。")
    method = value.get("method", "").strip().upper()
    if not method or not method.isascii() or not all(char.isalnum() or char in "!#$%&'*+-.^_`|~" for char in method) or method == "CONNECT":
        raise ValueError("请求方法无效，不能重发 CONNECT 隧道。")
    url = value.get("url", "")
    target = urlsplit(url)
    if target.scheme not in ("http", "https") or not target.hostname or target.username or target.password or any(c in url for c in "\r\n\0"):
        raise ValueError("请输入不含账号密码的 HTTP/HTTPS 完整请求地址。")
    headers = edited_headers(value.get("headers", []))
    if headers.get("upgrade", "").lower() == "websocket":
        raise ValueError("WebSocket 握手不能作为普通 HTTP 请求重放。")
    # Recompute Host for an edited destination; pseudo-headers are not editable.
    headers.pop("host", None)
    request = http.Request.make(method, url, body_bytes(value.get("body", "")), headers)
    request.host_header = target.netloc
    return request


class DebugTools:
    def __init__(self, emit, snapshot):
        self.emit = emit
        self.snapshot = snapshot
        self.config, self.rules = validate_tools(default_tools())
        self.active = {}
        self.paused = {}
        self.jobs = {}
        self.job_tasks = {}
        self.waiters = {}
        self.closed = False
        self.ws_hold = set()
        self.ws_waiters = {}

    async def websocket_message(self, flow):
        message = flow.websocket.messages[-1]
        if flow.id not in self.ws_hold or message.injected:
            return
        index = len(flow.websocket.messages) - 1
        future = asyncio.get_running_loop().create_future()
        self.ws_waiters[(flow.id, index)] = (future, message)
        flow.metadata["desktop_ws_pending"] = [i for fid, i in self.ws_waiters if fid == flow.id]
        self.snapshot(flow)
        try:
            await future
        finally:
            self.ws_waiters.pop((flow.id, index), None)
            flow.metadata["desktop_ws_pending"] = [i for fid, i in self.ws_waiters if fid == flow.id]

    def websocket_end(self, flow):
        self.ws_hold.discard(flow.id)
        for (fid, _), (future, message) in list(self.ws_waiters.items()):
            if fid == flow.id and not future.done():
                message.drop()
                future.set_result(None)

    def configure(self, config):
        value, rules = validate_tools(config)
        self.config, self.rules = value, rules
        return value

    def matches(self, group, flow, stage=None):
        for rule, parsed in self.rules[group]:
            if rule["enabled"] and (stage is None or rule.get("stage") == stage) and flowfilter.match(parsed, flow):
                yield rule

    def prepare_headers(self, flow):
        if any(rule["enabled"] and rule["stage"] == "request" for rule, _ in self.rules["breakpoints"]):
            flow.request.stream = False

    def response_headers(self, flow):
        if any(rule["enabled"] and rule["stage"] == "response" for rule, _ in self.rules["breakpoints"]):
            flow.response.stream = False

    def pause(self, flow, stage):
        # Replay jobs bypass breakpoints so a batch cannot silently wait for UI.
        if flow.metadata.get("desktop_job_id") or not any(self.matches("breakpoints", flow, stage)):
            return
        flow.intercept()
        flow.metadata["desktop_breakpoint"] = stage
        self.paused[flow.id] = flow

    async def request(self, flow):
        self.active[flow.id] = flow
        for rule in self.matches("mapRemote", flow):
            flow.request.url = rule["url"]
            flow.request.host_header = urlsplit(rule["url"]).netloc
            if flow.server_conn.timestamp_start is not None:
                flow.server_conn = connection.Server(address=(flow.request.host, flow.request.port), via=flow.server_conn.via)
            else:
                flow.server_conn.address = (flow.request.host, flow.request.port)
            break
        for rule in self.matches("mapLocal", flow):
            try:
                content = await asyncio.to_thread(Path(rule["file"]).read_bytes)
                content_type = rule["contentType"] or mimetypes.guess_type(rule["file"])[0] or "application/octet-stream"
                flow.response = http.Response.make(rule["statusCode"], content, {"content-type": content_type})
            except OSError as error:
                flow.response = http.Response.make(502, f"本地映射读取失败：{error}".encode(), {"content-type": "text/plain; charset=utf-8"})
            break
        self.pause(flow, "request")

    def response(self, flow):
        self.pause(flow, "response")

    def finish(self, flow):
        future = self.waiters.pop(flow.id, None)
        if future and not future.done():
            future.set_result(flow)
        if not flow.websocket and flow.id not in self.paused:
            self.active.pop(flow.id, None)

    def job_event(self, job):
        self.emit({"type": "job", "job": copy.deepcopy(job)})

    async def replay(self, requests, repeat=1, interval=0):
        if self.closed:
            raise ValueError("引擎正在退出。")
        if any(job["status"] in ("running", "stopping") for job in self.jobs.values()):
            raise ValueError("已有重放任务正在运行，请先等待或停止。")
        if not isinstance(requests, list) or not requests:
            raise ValueError("请至少选择一条请求。")
        if not isinstance(repeat, int) or isinstance(repeat, bool) or not 1 <= repeat <= 100 or len(requests) * repeat > 10000:
            raise ValueError("重复次数为 1–100，单次任务最多 10,000 条请求。")
        if not isinstance(interval, int) or isinstance(interval, bool) or not 0 <= interval <= 60000:
            raise ValueError("请求间隔为 0–60,000 毫秒。")
        prepared = [(request_from(item), item.get("sourceId")) for item in requests]
        job = {"id": str(uuid.uuid4()), "status": "running", "total": len(prepared) * repeat,
               "completed": 0, "failed": 0, "flowIds": [], "startedAt": time.time(), "finishedAt": None}
        self.jobs[job["id"]] = job
        self.job_event(job)
        task = asyncio.create_task(self.run_job(job, prepared, repeat, interval))
        self.job_tasks[job["id"]] = task
        return {"job": copy.deepcopy(job)}

    async def run_job(self, job, requests, repeat, interval):
        try:
            for _ in range(repeat):
                for template, source_id in requests:
                    if self.closed or job["status"] == "stopping":
                        job["status"] = "cancelled"
                        return
                    flow = http.HTTPFlow(
                        connection.Client(peername=("127.0.0.1", 0), sockname=("127.0.0.1", 0)),
                        connection.Server(address=(template.host, template.port)),
                    )
                    flow.request = template.copy()
                    flow.metadata["desktop_job_id"] = job["id"]
                    flow.metadata["desktop_source_id"] = source_id
                    future = asyncio.get_running_loop().create_future()
                    self.waiters[flow.id] = future
                    self.active[flow.id] = flow
                    job["flowIds"].append(flow.id)
                    # Use mitmproxy's public replay command: TLS, upstream auth,
                    # map rules and normal addon hooks stay on the engine path.
                    ctx.master.commands.call("replay.client", [flow])
                    self.job_event(job)
                    try:
                        await asyncio.wait_for(asyncio.shield(future), 120)
                        job["completed"] += 1
                        if flow.error or (flow.response and flow.response.status_code >= 400):
                            job["failed"] += 1
                    except asyncio.TimeoutError:
                        job["completed"] += 1
                        job["failed"] += 1
                        job["error"] = "当前请求超过 120 秒，已停止后续重放。"
                        job["status"] = "failed"
                        return
                    finally:
                        self.waiters.pop(flow.id, None)
                    self.job_event(job)
                    if interval:
                        await asyncio.sleep(interval / 1000)
            job["status"] = "cancelled" if job["status"] == "stopping" else "completed"
        except asyncio.CancelledError:
            job["status"] = "cancelled"
        except Exception as error:
            job["status"] = "failed"
            job["error"] = str(error)
        finally:
            job["finishedAt"] = time.time()
            self.job_event(job)
            self.job_tasks.pop(job["id"], None)

    async def command(self, command):
        action = command.get("action")
        if action == "websocket":
            flow = self.active.get(command.get("flowId"))
            if flow is None or not flow.websocket or flow.websocket.timestamp_end is not None:
                raise ValueError("WebSocket 连接已关闭或不属于当前引擎。")
            operation = command.get("operation")
            if operation == "hold":
                if command.get("enabled"):
                    self.ws_hold.add(flow.id)
                else:
                    self.ws_hold.discard(flow.id)
                    for (fid, _), (future, _) in list(self.ws_waiters.items()):
                        if fid == flow.id and not future.done():
                            future.set_result(None)
            elif operation == "inject":
                content = body_bytes(command.get("content", ""))
                if command.get("isText", True):
                    content.decode("utf-8")
                ctx.master.commands.call("inject.websocket", flow, bool(command.get("toClient")), content, bool(command.get("isText", True)))
            elif operation == "resolve":
                pending = self.ws_waiters.get((flow.id, command.get("index")))
                if not pending or pending[0].done():
                    raise ValueError("消息已放行或不存在。")
                future, message = pending
                if command.get("drop"):
                    message.drop()
                elif "content" in command:
                    content = body_bytes(command["content"])
                    if message.is_text:
                        content.decode("utf-8")
                    message.content = content
                future.set_result(None)
            else:
                raise ValueError("无效 WebSocket 操作。")
            self.snapshot(flow)
            return {}
        if action == "serverReplay":
            if command.get("stop"):
                ctx.master.commands.call("replay.server.stop")
            else:
                from desktop_worker import restore
                values = command.get("flows", [])
                if not isinstance(values, list) or not values:
                    raise ValueError("请至少选择一条有响应的 HTTP 请求。")
                flows = [restore(value) for value in values if value.get("response") and not value.get("websocket") and value.get("kind", "http") == "http"]
                if not flows:
                    raise ValueError("没有可用于服务端重放的 HTTP 响应。")
                ctx.options.update(server_replay_reuse=bool(command.get("reuse", True)),
                                   server_replay_extra=command.get("extra", "forward"))
                ctx.master.commands.call("replay.server", flows)
            return {"serverReplayCount": ctx.master.commands.call("replay.server.count")}
        if action == "configure":
            return {"tools": self.configure(command.get("tools"))}
        if action == "status":
            proxyserver = ctx.master.addons.get("proxyserver")
            return {"tools": self.config, "jobs": list(self.jobs.values()),
                    "servers": [server.to_json() for server in proxyserver.servers] if proxyserver else []}
        if action == "replay":
            return await self.replay(command.get("requests"), command.get("repeat", 1), command.get("interval", 0))
        if action == "cancelReplay":
            job = self.jobs.get(command.get("jobId"))
            if not job or job["status"] not in ("running", "stopping"):
                raise ValueError("重放任务已结束或不存在。")
            # Public replay API cannot safely cancel just one in-flight
            # request; finish it, then stop scheduling subsequent requests.
            job["status"] = "stopping"
            self.job_event(job)
            return {"job": copy.deepcopy(job)}
        if action == "resolve":
            flow = self.paused.get(command.get("flowId"))
            if flow is None:
                raise ValueError("该请求已放行、已结束或不属于当前引擎。")
            stage = flow.metadata.get("desktop_breakpoint")
            if command.get("stage") != stage:
                raise ValueError("断点阶段已变化，请重新打开编辑器。")
            edit = command.get("edit")
            if edit is not None:
                if stage == "request":
                    flow.request = request_from(edit)
                else:
                    status = edit.get("statusCode")
                    if not isinstance(status, int) or not 100 <= status <= 599:
                        raise ValueError("响应状态码必须在 100–599 之间。")
                    flow.response = http.Response.make(status, body_bytes(edit.get("body", "")), edited_headers(edit.get("headers", [])))
            self.paused.pop(flow.id)
            flow.metadata.pop("desktop_breakpoint", None)
            flow.resume()
            if command.get("drop"):
                flow.kill()
            self.snapshot(flow)
            if stage == "response" or command.get("drop"):
                self.finish(flow)
            return {}
        raise ValueError("不支持的引擎操作。")

    def shutdown(self):
        self.closed = True
        for future, message in self.ws_waiters.values():
            message.drop()
            if not future.done():
                future.set_result(None)
        for flow in list(self.paused.values()):
            flow.metadata.pop("desktop_breakpoint", None)
            flow.resume()
            if flow.killable:
                flow.kill()
        self.paused.clear()
        for task in list(self.job_tasks.values()):
            task.cancel()
