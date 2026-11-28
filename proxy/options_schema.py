"""Export the installed engine's public option metadata without starting capture."""
import json
from mitmproxy import ctx, optmanager, version


def load(loader):
    print("@mitm-options:" + json.dumps({
        "version": version.VERSION,
        "options": optmanager.dump_dicts(ctx.options),
    }, ensure_ascii=True), flush=True)
