"""Observe streamed SSE bytes without delaying or changing client traffic."""
import asyncio
import zlib


class SSECapture:
    def __init__(self, encoding, notify):
        self.notify = notify
        self.content = bytearray()
        self.closed = False
        self.error = None
        self.timer = None
        self.decoders = []
        try:
            for name in reversed([part.strip().lower() for part in encoding.split(",") if part.strip()]):
                if name in ("gzip", "x-gzip"):
                    self.decoders.append(zlib.decompressobj(16 + zlib.MAX_WBITS))
                elif name == "deflate":
                    self.decoders.append(zlib.decompressobj())
                elif name == "br":
                    import brotli
                    self.decoders.append(brotli.Decompressor())
                elif name == "zstd":
                    import zstandard
                    self.decoders.append(zstandard.ZstdDecompressor().decompressobj())
                elif name != "identity":
                    raise ValueError(f"不支持的 SSE 压缩编码：{name}")
        except Exception as error:
            self.error = str(error)

    def feed(self, chunk):
        if self.closed or self.error:
            return
        try:
            data = chunk
            for decoder in self.decoders:
                data = decoder.process(data) if hasattr(decoder, "process") else decoder.decompress(data)
            self.content.extend(data)
            if data and self.timer is None:
                self.timer = asyncio.get_running_loop().call_later(0.05, self.publish)
        except Exception as error:
            self.error = f"SSE 流式解码失败：{error}"

    def publish(self):
        self.timer = None
        self.notify()

    def finish(self):
        self.closed = True
        if self.timer:
            self.timer.cancel()
            self.timer = None
