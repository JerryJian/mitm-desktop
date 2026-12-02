import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, writeFile, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { resolve, join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { validateMetadata, parseTag } from '../scripts/release-metadata.mjs'
import { expectedAssets, allExpectedAssets, collectAssets } from '../scripts/collect-release-assets.mjs'
import { writeChecksums } from '../scripts/release-checksums.mjs'
import { publishDraft } from '../scripts/github-draft-release.mjs'
import { spawnSync } from 'node:child_process'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
async function fixture(t) {
  const directory = await mkdtemp(join(tmpdir(), 'mitm-release-'))
  t.after(() => rm(directory, { recursive: true, force: true }))
  return directory
}
async function createAssets(directory) {
  await mkdir(directory, { recursive: true })
  for (const name of allExpectedAssets('1.0.0')) await writeFile(join(directory, name), `test package ${name}`)
  await writeChecksums(directory, '1.0.0')
}
test('release metadata agrees across both hosts and lockfiles and selects the matching notes', async () => {
  assert.deepEqual(await validateMetadata(root, 'v1.0.0'), {
    tag: 'v1.0.0', version: '1.0.0', notes: 'docs/release-note-v1.0.0.md',
  })
  assert.throws(() => parseTag('v1.0.0/../../secret'), /tag/)
  await assert.rejects(validateMetadata(root, 'v9.0.0'), /disagrees/)
})
test('all six matrix cells have distinct asset names and provide eleven packages', () => {
  const names = allExpectedAssets('1.0.0')
  assert.equal(names.length, 11)
  assert.equal(new Set(names).size, names.length)
  assert.equal(expectedAssets('1.0.0', 'electron', 'win', 'x64').length, 2)
  assert.equal(expectedAssets('1.0.0', 'tauri', 'win', 'x64').length, 1)
  assert.throws(() => expectedAssets('1.0.0', 'tauri', 'linux', 'ia32'), /Unsupported/)
})
test('collectors exclude unpacked Electron binaries and normalize Tauri bundle names', async t => {
  const directory = await fixture(t)
  await mkdir(join(directory, 'release/win-unpacked'), { recursive: true })
  await writeFile(join(directory, 'release/win-unpacked/MITM Desktop.exe'), 'not a package')
  for (const name of expectedAssets('1.0.0', 'electron', 'win', 'x64')) await writeFile(join(directory, 'release', name), name)
  const copied = await collectAssets({ root: directory, version: '1.0.0', runtime: 'electron', platform: 'win', arch: 'x64' })
  assert.equal(copied.length, 2)
  const bundle = join(directory, 'src-tauri/target/aarch64-unknown-linux-gnu/release/bundle')
  await mkdir(join(directory, 'src-tauri'), { recursive: true })
  await writeFile(join(directory, 'src-tauri/tauri.conf.json'), JSON.stringify({ productName: 'MITM Desktop', version: '1.0.0' }))
  for (const [folder, file] of [['deb', 'MITM Desktop_1.0.0_arm64.deb'], ['appimage', 'MITM Desktop_1.0.0_aarch64.AppImage']]) {
    await mkdir(join(bundle, folder), { recursive: true })
    await writeFile(join(bundle, folder, file), `test ${file}`)
  }
  // Reproduce the CI layout: downloaded tools have the same extension as the
  // actual package, and AppDir may itself contain resources named *.AppImage.
  for (const helper of ['linuxdeploy-aarch64.AppImage', 'linuxdeploy-plugin-appimage-aarch64.AppImage',
    'MITM Desktop_0.9.0_aarch64.AppImage', 'MITM Desktop_1.0.0_x86_64.AppImage']) {
    await writeFile(join(bundle, 'appimage', helper), 'helper or unrelated package')
  }
  await mkdir(join(bundle, 'appimage/MITM Desktop.AppDir/resources'), { recursive: true })
  await writeFile(join(bundle, 'appimage/MITM Desktop.AppDir/resources/MITM Desktop_1.0.0_aarch64.AppImage'), 'not the installer')
  const tauri = await collectAssets({ root: directory, version: '1.0.0', runtime: 'tauri', platform: 'linux', arch: 'arm64', rustTarget: 'aarch64-unknown-linux-gnu' })
  assert.deepEqual(tauri, expectedAssets('1.0.0', 'tauri', 'linux', 'arm64'))
  assert.match(await readFile(join(directory, 'release-assets', tauri[0]), 'utf8'), /test /)
  await assert.rejects(collectAssets({ root: directory, version: '1.0.0', runtime: 'tauri',
    platform: 'linux', arch: 'x64', rustTarget: 'aarch64-unknown-linux-gnu' }), /Rust target/)
})
test('Linux diagnostic command consumes all output under pipefail without SIGPIPE', async () => {
  const script = await readFile(join(root, '.github/docker/build-linux.sh'), 'utf8')
  const line = script.split('\n').find(line => line.startsWith('ldd --version'))
  assert.ok(line)
  const bash = process.platform === 'win32' ? 'C:/Program Files/Git/bin/bash.exe' : 'bash'
  const result = spawnSync(bash, ['-c', [
    'set -euo pipefail',
    'ldd() { printf "glibc-test\\n"; for ((i=0; i<2000; i++)); do printf "%0100d\\n" 0; done; }',
    line,
    'printf "\\ndiagnostic-succeeded\\n"',
  ].join('\n')], { encoding: 'utf8', maxBuffer: 2 * 1024 * 1024 })
  assert.equal(result.status, 0, result.stderr || result.error?.message)
  assert.match(result.stdout, /diagnostic-succeeded/)
})
test('checksum generation rejects incomplete matrices and hashes every package', async t => {
  const directory = await fixture(t)
  await assert.rejects(writeChecksums(directory, '1.0.0'), /Incomplete/)
  await createAssets(directory)
  const text = await readFile(join(directory, 'SHA256SUMS.txt'), 'utf8')
  assert.equal(text.trim().split('\n').length, 11)
  assert.match(text, /^[a-f0-9]{64}  mitm-desktop-/)
})
test('draft body comes from notes; retry replaces draft assets; published releases remain untouched', async t => {
  const directory = await fixture(t)
  await createAssets(directory)
  const notes = join(directory, 'notes.md')
  const body = '# v1.0.0\n\n中文发布说明。\n'
  await writeFile(notes, body)
  const calls = []
  const release = { id: 10, tag_name: 'v1.0.0', draft: true, html_url: 'https://github.com/example/repo/releases/tag/v1.0.0',
    upload_url: 'https://uploads.github.com/repos/example/repo/releases/10/assets{?name,label}' }
  let existing = true
  const request = async (input, options) => {
    const url = new URL(input)
    calls.push({ url, options })
    if (url.hostname === 'uploads.github.com') {
      let size = 0
      for await (const chunk of options.body) size += chunk.length
      return Response.json({ state: 'uploaded', size })
    }
    if (options.method === 'GET' && url.pathname.endsWith('/releases')) return Response.json(existing ? [release] : [])
    if (options.method === 'POST' && url.pathname.endsWith('/releases')) {
      assert.equal(JSON.parse(options.body).body, body)
      assert.equal(JSON.parse(options.body).draft, true)
      assert.equal(JSON.parse(options.body).target_commitish, 'a'.repeat(40))
      return Response.json(release)
    }
    if (options.method === 'PATCH') { assert.equal(JSON.parse(options.body).body, body); assert.equal(JSON.parse(options.body).draft, true); return Response.json(release) }
    if (options.method === 'GET' && url.pathname.endsWith('/assets')) return Response.json([{ id: 99, name: 'SHA256SUMS.txt' }])
    if (options.method === 'DELETE') return new Response(null, { status: 204 })
    throw new Error(`Unexpected request ${options.method} ${url}`)
  }
  const options = { token: 'fake-test-token', repository: 'example/repo', tag: 'v1.0.0', sha: 'a'.repeat(40), notesPath: notes, directory, request }
  await publishDraft(options)
  assert.equal(calls.filter(call => call.url.hostname === 'uploads.github.com').length, 12)
  assert.ok(calls.some(call => call.options.method === 'DELETE'))
  existing = false
  calls.length = 0
  await publishDraft(options)
  assert.ok(calls.some(call => call.options.method === 'POST' && call.url.pathname.endsWith('/releases')))
  existing = true
  release.draft = false
  calls.length = 0
  await assert.rejects(publishDraft(options), /already published/)
  assert.equal(calls.length, 1)
})
