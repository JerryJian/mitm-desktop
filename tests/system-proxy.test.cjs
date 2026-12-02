const { test } = require('node:test')
const assert = require('node:assert/strict')
const { mkdtemp, readFile, writeFile, rm } = require('node:fs/promises')
const { existsSync } = require('node:fs')
const { spawn } = require('node:child_process')
const path = require('node:path')
const os = require('node:os')
const { SystemProxy } = require('../src-electron/system-proxy.cjs')
const { captureSettings } = require('../src-electron/capture-config.cjs')
const { ProxyEngine } = require('../src-electron/engine.cjs')
const http = require('node:http')
const { once } = require('node:events')

test('system proxy is opt-in and requires a local proxy listener', async () => {
  assert.equal(captureSettings({}).systemProxy, false)
  assert.throws(() => captureSettings({ systemProxy: 'yes' }), /系统代理/)
  assert.throws(() => captureSettings({ systemProxy: true, listenHost: '192.0.2.1' }), /本机地址/)
  const helper = new SystemProxy({ platform: 'linux', spawnProcess: () => assert.fail('must not spawn') })
  await helper.start({ systemProxy: false })
  await helper.stop()
  await assert.rejects(helper.start({ systemProxy: true }), /仅支持 Windows/)
})

test('engine switches system proxy only after ready and restores on shutdown or engine failure', { timeout: 30000 }, async t => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'mitm-proxy-lifecycle-'))
  const reservation = http.createServer().listen(0, '127.0.0.1')
  await once(reservation, 'listening')
  const port = reservation.address().port
  await new Promise(resolve => reservation.close(resolve))
  const engine = new ProxyEngine({ addonPath: path.resolve(__dirname, '../proxy/desktop_addon.py'),
    vendorDir: path.resolve(__dirname, '../vendor'), confdir: directory })
  t.after(async () => { await engine.stop(); await rm(directory, { recursive: true, force: true }) })
  const calls = []
  engine.systemProxy = {
    async start(settings) {
      assert.equal(engine.state.status, 'starting')
      assert.ok(engine.child?.pid)
      assert.equal(settings.systemProxy, true)
      calls.push('apply')
    },
    async stop() { calls.push('restore') },
  }
  const settings = { port, captureProxy: true, captureLocal: false, systemProxy: true }
  await engine.start(settings)
  assert.deepEqual(calls, ['apply'])
  await engine.stop()
  assert.deepEqual(calls, ['apply', 'restore'])
  await engine.start(settings)
  const exited = once(engine.child, 'close')
  engine.child.kill()
  await exited
  await engine.closed
  assert.deepEqual(calls, ['apply', 'restore', 'apply', 'restore'])

  // An occupied port must never change the system proxy.
  const occupied = http.createServer().listen(port, '127.0.0.1')
  await once(occupied, 'listening')
  try { await assert.rejects(engine.start(settings)) } finally {
    await engine.closed
    await new Promise(resolve => occupied.close(resolve))
  }
  assert.equal(calls.filter(call => call === 'apply').length, 2)

  engine.systemProxy.start = async () => { throw new Error('mock system proxy denied') }
  await assert.rejects(engine.start(settings), /mock system proxy denied/)
  await engine.stop()
  assert.equal(engine.child, null)
})

// Exercise the real helper script and IPC lifecycle with a fake Windows API.
// No wininet function is loaded or called by these tests.
test('Windows helper restores settings, respects external edits and recovers after parent exit', {
  skip: process.platform !== 'win32', timeout: 60000,
}, async t => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'mitm-system-proxy-test-'))
  t.after(() => rm(directory, { recursive: true, force: true }))
  const source = await readFile(path.resolve(__dirname, '../proxy/system_proxy.ps1'), 'utf8')
  const fakeApi = `
public static class DesktopProxy {
    public class Settings {
        public int Flags;
        public string Server;
        public string Bypass;
        public string AutoConfig;
    }
    static Settings value = new Settings { Flags=13, Server="original:7890", Bypass="<local>", AutoConfig="http://example.test/proxy.pac" };
    public static Settings Read() {
        if (System.IO.File.Exists(System.Environment.GetEnvironmentVariable("MITM_PROXY_EXTERNAL")))
            return new Settings { Flags=3, Server="external:9000", Bypass="external" };
        return value;
    }
    public static void Write(Settings settings) {
        value = settings;
        System.IO.File.AppendAllText(System.Environment.GetEnvironmentVariable("MITM_PROXY_WRITES"),
            settings.Flags+"|"+settings.Server+"|"+settings.Bypass+"|"+settings.AutoConfig+"\\n");
    }
}`
  const script = path.join(directory, 'mock-proxy.ps1')
  await writeFile(script, source.replace(/Add-Type -TypeDefinition @'[\s\S]*?\r?\n'@/, `Add-Type -TypeDefinition @'\n${fakeApi}\n'@`))
  let scenario = 0
  const writes = () => path.join(directory, `writes-${scenario}.txt`)
  const external = () => path.join(directory, `external-${scenario}`)
  const helper = new SystemProxy({
    script, confdir: directory,
    spawnProcess: (command, args, options) => spawn(command, args, {
      ...options, env: { ...process.env, MITM_PROXY_WRITES: writes(), MITM_PROXY_EXTERNAL: external() },
    }),
  })
  t.after(() => helper.stop())
  const settings = { systemProxy: true, captureProxy: true, port: 8080, listenHost: '0.0.0.0' }
  await helper.start(settings)
  const backup = path.join(directory, 'system-proxy-backup.json')
  assert.equal(existsSync(backup), true)
  const saved = JSON.parse(await readFile(backup, 'utf8'))
  assert.equal(saved.Original.AutoConfig, 'http://example.test/proxy.pac')
  await helper.stop()
  assert.deepEqual((await readFile(writes(), 'utf8')).trim().split('\n'), [
    '3|http=127.0.0.1:8080;https=127.0.0.1:8080|<-loopback>|',
    '13|original:7890|<local>|http://example.test/proxy.pac',
  ])
  assert.equal(existsSync(backup), false)

  scenario++
  await helper.start(settings)
  await writeFile(external(), 'changed by another program')
  await helper.stop()
  assert.equal((await readFile(writes(), 'utf8')).trim().split('\n').length, 1)
  assert.equal(existsSync(backup), false)

  // Starting a second manager must fail without disturbing the first manager.
  scenario++
  await helper.start(settings)
  const other = new SystemProxy({ script, confdir: directory,
    spawnProcess: (command, args, options) => spawn(command, args, {
      ...options, env: { ...process.env, MITM_PROXY_WRITES: writes(), MITM_PROXY_EXTERNAL: external() },
    }),
  })
  await assert.rejects(other.start(settings), /Another MITM Desktop instance/)
  await assert.rejects(other.stop(), /Another MITM Desktop instance/)
  await helper.stop()
  assert.equal(existsSync(backup), false)

  // Keep the pipe open while the recorded parent dies, to exercise the watchdog.
  scenario++
  const owner = spawn(process.execPath, ['-e', 'process.stdin.resume()'], { stdio: ['pipe', 'ignore', 'ignore'] })
  const watcher = new SystemProxy({ script, confdir: directory,
    spawnProcess: (command, args, options) => {
      const actual = [...args]
      actual[actual.indexOf('-OwnerPid') + 1] = String(owner.pid)
      return spawn(command, actual, {
        ...options, env: { ...process.env, MITM_PROXY_WRITES: writes(), MITM_PROXY_EXTERNAL: external() },
      })
    },
  })
  try {
    await watcher.start(settings)
    owner.kill()
    await watcher.completed
    await watcher.stop()
    assert.equal((await readFile(writes(), 'utf8')).trim().split('\n').length, 2)
    assert.equal(existsSync(backup), false)
  } finally {
    owner.kill()
    await watcher.stop()
  }
})
