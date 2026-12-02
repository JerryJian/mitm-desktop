const { test } = require('node:test')
const assert = require('node:assert/strict')
const { mkdtemp, writeFile, rm } = require('node:fs/promises')
const { spawn } = require('node:child_process')
const path = require('node:path')
const os = require('node:os')
const { findExecutable } = require('../src-electron/engine.cjs')

test('Unix system proxy manager restores owned changes, preserves external edits and recovers backups', { timeout: 30000 }, async t => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'mitm-unix-proxy-'))
  t.after(() => rm(directory, { recursive: true, force: true }))
  const fixture = path.join(directory, 'verify.py')
  const source = `
import sys, types, json
from pathlib import Path
from mitmproxy import ctx
sys.path.insert(0, ${JSON.stringify(path.resolve(__dirname, '../proxy'))})
if sys.platform == "win32":
    sys.modules["fcntl"] = types.SimpleNamespace()
from system_proxy import Manager, Gnome
class Backend:
    value = {"mode": "auto", "pac": "https://example.test/proxy.pac"}
    def read(self): return self.value.copy()
    def write(self, value): self.value = value.copy()
    def applied(self, original, host, port): return {"mode": "manual", "host": host, "port": port}
class Test:
    def running(self):
        try:
            backup = Path(ctx.options.confdir) / "backup.json"
            backend = Backend()
            manager = Manager(backend, backup)
            original = backend.read()
            manager.start("127.0.0.1", 8080)
            assert backend.value["port"] == 8080
            manager.restore()
            assert backend.value == original and not backup.exists()
            manager.start("127.0.0.1", 8080)
            backend.value = {"mode": "external"}
            manager.restore()
            assert backend.value == {"mode": "external"}
            backend.value = original.copy()
            manager.start("127.0.0.1", 8080)
            Manager(backend, backup).restore()
            assert backend.value == original
            gnome = Gnome().applied({}, "127.0.0.1", 8080)
            assert gnome["/mode"] == "'manual'" and gnome[".http/use-authentication"] == "false"
            assert gnome["/ignore-hosts"] == "['<-loopback>']"
            print("UNIX_PROXY_TEST_OK", flush=True)
        finally:
            ctx.master.shutdown()
addons = [Test()]
`
  await writeFile(fixture, source)
  const child = spawn(findExecutable('', path.resolve(__dirname, '../vendor')), ['-n', '-q', '--set', `confdir=${directory}`, '-s', fixture], { windowsHide: true })
  let stdout = '', stderr = ''
  child.stdout.on('data', chunk => { stdout += chunk })
  child.stderr.on('data', chunk => { stderr += chunk })
  const code = await new Promise((resolve, reject) => { child.once('error', reject); child.once('close', resolve) })
  assert.equal(code, 0, stderr)
  assert.match(stdout, /UNIX_PROXY_TEST_OK/, stderr)
})
