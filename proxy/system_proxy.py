"""macOS networksetup / GNOME gsettings proxy ownership and restoration."""
import asyncio
import fcntl
import json
import os
import subprocess
import sys
from pathlib import Path

from mitmproxy import ctx


def run(*arguments):
    result = subprocess.run(arguments, capture_output=True, text=True, check=True)
    return result.stdout.strip()


class Gnome:
    schema = "org.gnome.system.proxy"
    keys = [("", "mode"), ("", "autoconfig-url"), ("", "ignore-hosts"), ("", "use-same-proxy"),
            (".http", "host"), (".http", "port"), (".http", "enabled"), (".http", "use-authentication"),
            (".https", "host"), (".https", "port"), (".socks", "host"), (".socks", "port")]

    def read(self):
        return {suffix + "/" + key: run("gsettings", "get", self.schema + suffix, key) for suffix, key in self.keys}

    def write(self, value):
        # Disable first; enable the requested mode only after endpoints are ready.
        run("gsettings", "set", self.schema, "mode", "'none'")
        for suffix, key in self.keys:
            if key != "mode":
                run("gsettings", "set", self.schema + suffix, key, value[suffix + "/" + key])
        run("gsettings", "set", self.schema, "mode", value["/mode"])

    def applied(self, original, host, port):
        value = dict(original)
        value.update({"/mode": "'manual'", "/autoconfig-url": "''", "/ignore-hosts": "['<-loopback>']",
                      "/use-same-proxy": "false", ".http/host": repr(host), ".http/port": str(port),
                      ".http/enabled": "true", ".http/use-authentication": "false",
                      ".https/host": repr(host), ".https/port": str(port), ".socks/host": "''", ".socks/port": "0"})
        return value


class Mac:
    def __init__(self):
        self.services = [line for line in run("/usr/sbin/networksetup", "-listallnetworkservices").splitlines()[1:]
                         if line and not line.startswith("*")]
        if not self.services:
            raise ValueError("No enabled macOS network service found.")

    def read(self):
        values = {}
        for service in self.services:
            values[service] = {
                "web": self.proxy("-getwebproxy", service),
                "secure": self.proxy("-getsecurewebproxy", service),
                "auto": self.pairs(run("/usr/sbin/networksetup", "-getautoproxyurl", service)),
                "discover": "on" if "On" in run("/usr/sbin/networksetup", "-getproxyautodiscovery", service) else "off",
                "bypass": run("/usr/sbin/networksetup", "-getproxybypassdomains", service).splitlines(),
            }
            if values[service]["bypass"] and values[service]["bypass"][0].startswith("There aren't"):
                values[service]["bypass"] = []
            if values[service]["web"].get("Authenticated Proxy Enabled") == "1" or values[service]["secure"].get("Authenticated Proxy Enabled") == "1":
                raise ValueError("Authenticated macOS system proxies cannot be restored without their Keychain credentials. Use manual configuration.")
        return values

    @staticmethod
    def pairs(text):
        return dict(line.split(": ", 1) for line in text.splitlines() if ": " in line)

    def proxy(self, option, service):
        return self.pairs(run("/usr/sbin/networksetup", option, service))

    def write(self, values):
        for service, value in values.items():
            for name, option in [("web", "webproxy"), ("secure", "securewebproxy")]:
                proxy = value[name]
                if proxy.get("Server"):
                    run("/usr/sbin/networksetup", "-set" + option, service, proxy["Server"], proxy["Port"])
                run("/usr/sbin/networksetup", "-set" + option + "state", service, "on" if proxy["Enabled"] == "Yes" else "off")
            if value["auto"].get("URL") and value["auto"]["URL"] != "(null)":
                run("/usr/sbin/networksetup", "-setautoproxyurl", service, value["auto"]["URL"])
            run("/usr/sbin/networksetup", "-setautoproxystate", service, "on" if value["auto"].get("Enabled") == "Yes" else "off")
            run("/usr/sbin/networksetup", "-setproxyautodiscovery", service, value["discover"])
            run("/usr/sbin/networksetup", "-setproxybypassdomains", service, *(value["bypass"] or ["Empty"]))

    def applied(self, original, host, port):
        value = json.loads(json.dumps(original))
        for settings in value.values():
            for name in ["web", "secure"]:
                settings[name].update({"Enabled": "Yes", "Server": host, "Port": str(port)})
            settings["auto"]["Enabled"] = "No"
            settings["discover"] = "off"
            settings["bypass"] = ["<-loopback>"]
        return value


class Manager:
    def __init__(self, backend, backup):
        self.backend, self.backup = backend, Path(backup)

    def restore(self):
        if not self.backup.exists():
            return
        saved = json.loads(self.backup.read_text())
        if self.backend.read() == saved["applied"]:
            self.backend.write(saved["original"])
        self.backup.unlink()

    def start(self, host, port):
        self.restore()
        original = self.backend.read()
        applied = self.backend.applied(original, host, port)
        self.backup.parent.mkdir(parents=True, exist_ok=True)
        self.backup.write_text(json.dumps({"original": original, "applied": applied}))
        self.backup.chmod(0o600)
        try:
            self.backend.write(applied)
            # Capture OS-normalized values for exact ownership comparisons.
            current = self.backend.read()
            self.backup.write_text(json.dumps({"original": original, "applied": current}))
        except Exception:
            self.backend.write(original)
            self.backup.unlink()
            raise


class Helper:
    async def running(self):
        lock = None
        manager = None
        try:
            confdir = Path(ctx.options.confdir)
            confdir.mkdir(parents=True, exist_ok=True)
            lock = (Path.home() / ".mitm-desktop-proxy.lock").open("a")
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
            backend = Mac() if sys.platform == "darwin" else Gnome()
            manager = Manager(backend, confdir / "system-proxy-unix-backup.json")
            host = os.environ["MITM_DESKTOP_PROXY_HOST"]
            port = int(os.environ["MITM_DESKTOP_PROXY_PORT"])
            if host not in ("127.0.0.1", "localhost", "0.0.0.0", "::1", "::", "[::1]", "[::]") or not 1024 <= port <= 65535:
                raise ValueError("System proxy requires a local listener.")
            manager.start("::1" if ":" in host else "127.0.0.1", port)
            print("READY", flush=True)
            await asyncio.to_thread(sys.stdin.readline)
        except Exception as error:
            print(str(error), file=sys.stderr, flush=True)
        finally:
            if manager:
                try:
                    manager.restore()
                except Exception as error:
                    print("Failed to restore system proxy: " + str(error), file=sys.stderr, flush=True)
            if lock:
                lock.close()
            ctx.master.shutdown()


addons = [Helper()]
