import { readdir, mkdir, copyFile, readFile } from 'node:fs/promises'
import { resolve, join, basename, extname } from 'node:path'
import { pathToFileURL } from 'node:url'
import { parseTag } from './release-metadata.mjs'

export const platforms = [
  { platform: 'win', arch: 'x64' }, { platform: 'linux', arch: 'x64' }, { platform: 'linux', arch: 'arm64' },
]
export function expectedAssets(version, runtime, platform, arch) {
  parseTag(`v${version}`)
  if (!['electron', 'tauri'].includes(runtime) || !platforms.some(item => item.platform === platform && item.arch === arch)) {
    throw new Error('Unsupported runtime/platform/architecture.')
  }
  const prefix = `mitm-desktop-${version}-${runtime}-${platform}-${arch}`
  return platform === 'win'
    ? runtime === 'electron' ? [`${prefix}-nsis.exe`, `${prefix}-portable.exe`] : [`${prefix}-setup.exe`]
    : [`${prefix}.AppImage`, `${prefix}.deb`]
}
export const allExpectedAssets = version => ['electron', 'tauri'].flatMap(runtime =>
  platforms.flatMap(({ platform, arch }) => expectedAssets(version, runtime, platform, arch)))

async function files(directory) {
  const entries = await readdir(directory, { withFileTypes: true })
  const result = []
  for (const entry of entries) {
    const path = join(directory, entry.name)
    if (entry.isFile()) result.push(path)
  }
  return result
}
export async function collectAssets({ root = process.cwd(), version, runtime, platform, arch, rustTarget }) {
  const expected = expectedAssets(version, runtime, platform, arch)
  const targets = { 'win-x64': 'x86_64-pc-windows-msvc', 'linux-x64': 'x86_64-unknown-linux-gnu', 'linux-arm64': 'aarch64-unknown-linux-gnu' }
  if (runtime === 'tauri' && rustTarget !== targets[`${platform}-${arch}`]) {
    throw new Error('Missing or invalid Rust target.')
  }
  const source = runtime === 'electron' ? resolve(root, 'release') : resolve(root, 'src-tauri/target', rustTarget, 'release/bundle')
  let productName
  if (runtime === 'tauri') {
    const config = JSON.parse(await readFile(resolve(root, 'src-tauri/tauri.conf.json'), 'utf8'))
    if (!config.productName || config.version !== version) throw new Error('Tauri product/version does not match the release.')
    productName = config.productName
  }
  const output = resolve(root, 'release-assets')
  await mkdir(output, { recursive: true })
  const copied = []
  for (const name of expected) {
    const extension = extname(name)
    const folder = extension === '.AppImage' ? 'appimage' : extension === '.deb' ? 'deb' : 'nsis'
    // Tauri leaves linuxdeploy AppImages and an unpacked AppDir in bundle/.
    // Inspect only the final bundle directory, then require the current product,
    // version and architecture. Never treat every *.AppImage as a deliverable.
    const candidates = await files(runtime === 'tauri' ? join(source, folder) : source)
    const aliases = arch === 'x64' ? ['x64', 'x86_64', 'amd64'] : ['arm64', 'aarch64']
    const sourceNames = new Set(runtime === 'electron' ? [name] : aliases.map(alias =>
      `${productName}_${version}_${alias}${platform === 'win' ? '-setup.exe' : extension}`))
    const matches = candidates.filter(path => sourceNames.has(basename(path)))
    if (matches.length !== 1) throw new Error(`Expected exactly one package for ${name}; found ${matches.length} in ${source}`)
    await copyFile(matches[0], join(output, name))
    copied.push(name)
  }
  return copied
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const copied = await collectAssets({ version: process.env.RELEASE_VERSION, runtime: process.env.RELEASE_RUNTIME,
    platform: process.env.RELEASE_PLATFORM, arch: process.env.RELEASE_ARCH, rustTarget: process.env.RUST_TARGET })
  console.log(copied.join('\n'))
}
