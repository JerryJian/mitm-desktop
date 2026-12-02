import { readdir, mkdir, copyFile } from 'node:fs/promises'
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

async function files(directory, recursive) {
  const entries = await readdir(directory, { withFileTypes: true })
  const result = []
  for (const entry of entries) {
    const path = join(directory, entry.name)
    if (entry.isFile()) result.push(path)
    else if (recursive && entry.isDirectory()) result.push(...await files(path, true))
  }
  return result
}
export async function collectAssets({ root = process.cwd(), version, runtime, platform, arch, rustTarget }) {
  const expected = expectedAssets(version, runtime, platform, arch)
  if (runtime === 'tauri' && !/^(x86_64-pc-windows-msvc|x86_64-unknown-linux-gnu|aarch64-unknown-linux-gnu)$/.test(rustTarget || '')) {
    throw new Error('Missing or invalid Rust target.')
  }
  const source = runtime === 'electron' ? resolve(root, 'release') : resolve(root, 'src-tauri/target', rustTarget, 'release/bundle')
  const candidates = (await files(source, runtime === 'tauri')).filter(path => /\.(exe|deb|AppImage)$/i.test(path) && !basename(path).includes('__uninstaller'))
  const output = resolve(root, 'release-assets')
  await mkdir(output, { recursive: true })
  const copied = []
  for (const name of expected) {
    const matches = candidates.filter(path => runtime === 'electron' ? basename(path) === name : extname(path).toLowerCase() === extname(name).toLowerCase())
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
