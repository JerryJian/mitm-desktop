"""Normalize non-HTTP flows for the shared workspace without losing wire data."""
import base64
import json
import time
import io


def packet(body, protocol, timestamp, content_type="application/octet-stream"):
    return {"headers": [], "httpVersion": protocol.upper(), "body": base64.b64encode(body).decode(),
            "bodySize": len(body), "truncated": False, "contentType": content_type,
            "timestampStart": timestamp, "timestampEnd": timestamp}


def snapshot(flow):
    protocol = flow.type
    address = flow.server_conn.address or ("unknown", 0)
    host, port = address[:2]
    start = flow.client_conn.timestamp_start or time.time()
    if protocol == "dns":
        request_json = flow.request.to_json()
        response_json = flow.response.to_json() if flow.response else None
        question = flow.request.question
        name = question.name if question else host
        request = packet(json.dumps(request_json, ensure_ascii=False).encode(), protocol, flow.request.timestamp or start, "application/json")
        response = packet(json.dumps(response_json, ensure_ascii=False).encode(), protocol, flow.response.timestamp or start, "application/json") if flow.response else None
        details = {"request": request_json, "response": response_json}
        method = request_json["questions"][0]["type"] if request_json["questions"] else "DNS"
        host = name
    else:
        name = host
        client = b"".join(message.content for message in flow.messages if message.from_client)
        server = b"".join(message.content for message in flow.messages if not message.from_client)
        request = packet(client, protocol, start)
        response = packet(server, protocol, flow.messages[-1].timestamp) if flow.messages else None
        details = {"messages": [{"index": index, "fromClient": message.from_client, "isText": False,
                                "content": base64.b64encode(message.content).decode(), "timestamp": message.timestamp}
                               for index, message in enumerate(flow.messages)],
                   "closed": flow.server_conn.timestamp_end is not None or flow.client_conn.timestamp_end is not None}
        method = protocol.upper()
    request.update(method=method, url=f"{protocol}://{name}:{port}/", host=str(host), port=port, scheme=protocol, path="/")
    if response is not None:
        response.update(statusCode=response_json["status_code"] if protocol == "dns" else 200,
                        reason=response_json["response_code"] if protocol == "dns" else protocol.upper())
    from mitmproxy.io import FlowWriter
    archive = io.BytesIO()
    FlowWriter(archive).add(flow)
    return {"id": flow.id, "kind": protocol, "request": request, "response": response,
            "error": flow.error.msg if flow.error else None, "client": str(flow.client_conn.peername),
            "server": str(flow.server_conn.peername), "breakpoint": None, "protocolData": details,
            "nativeFlow": base64.b64encode(archive.getvalue()).decode()}
