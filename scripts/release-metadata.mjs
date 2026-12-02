import { readFile, appendFile } from 'node:fs/promises'
import { execFileSync } from 'node:child_process'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

export function parseTag(tag) {
  if (typeof tag !== 'string' || !/^v(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-[0-9A-Za-z]+(?:[.-][0-9A-Za-z]+)*)?$/.test(tag)) {
    throw new Error('Release tag must use vMAJOR.MINOR.PATCH, optionally with a prerelease suffix.')
  }
  return tag.slice(1)
}

export async function validateMetadata(root, tag) {
  const version = parseTag(tag)
  const json = async path => JSON.parse(await readFile(resolve(root, path), 'utf8'))
  const [pkg, lock, tauri, cargo, cargoLock] = await Promise.all([
    json('package.json'), json('package-lock.json'), json('src-tauri/tauri.conf.json'),
    readFile(resolve(root, 'src-tauri/Cargo.toml'), 'utf8'),
    readFile(resolve(root, 'src-tauri/Cargo.lock'), 'utf8'),
  ])
  const cargoVersion = cargo.match(/\[package\][\s\S]*?^version\s*=\s*"([^"]+)"/m)?.[1]
  const lockedCargoVersion = cargoLock.match(/\[\[package\]\]\s*\nname = "mitm-desktop"\s*\nversion = "([^"]+)"/)?.[1]
  const versions = [pkg.version, lock.version, lock.packages?.['']?.version, tauri.version, cargoVersion, lockedCargoVersion]
  if (versions.some(value => value !== version)) throw new Error(`Tag ${tag} disagrees with package, npm lock, Tauri or Cargo versions: ${versions.join(', ')}`)
  const notes = `docs/release-note-${tag}.md`
  const body = await readFile(resolve(root, notes), 'utf8')
  if (!body.trim()) throw new Error(`Release notes are empty: ${notes}`)
  return { tag, version, notes }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const result = await validateMetadata(process.cwd(), process.env.RELEASE_TAG)
  // workflow_dispatch may create a new tag, but must never attach packages from
  // a different commit to an existing tag.
  let taggedCommit
  try { taggedCommit = execFileSync('git', ['rev-parse', '--verify', `refs/tags/${result.tag}^{commit}`], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim() } catch { /* new manual tag */ }
  const head = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim()
  if (taggedCommit && taggedCommit !== head) throw new Error('Existing tag points at a different commit. Select that tag/ref or use a new version.')
  if (process.env.GITHUB_OUTPUT) await appendFile(process.env.GITHUB_OUTPUT, Object.entries(result).map(([key, value]) => `${key}=${value}\n`).join(''))
  console.log(`Validated ${result.tag}; draft body: ${result.notes}`)
}
