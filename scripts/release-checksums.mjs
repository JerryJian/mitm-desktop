import { createHash } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { readdir, writeFile, stat } from 'node:fs/promises'
import { resolve, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { allExpectedAssets } from './collect-release-assets.mjs'

export async function writeChecksums(directory, version) {
  const expected = allExpectedAssets(version).sort()
  const entries = (await readdir(directory)).filter(name => name !== 'SHA256SUMS.txt').sort()
  if (JSON.stringify(entries) !== JSON.stringify(expected)) throw new Error(`Incomplete/unexpected release assets.\nExpected: ${expected.join(', ')}\nFound: ${entries.join(', ')}`)
  const lines = []
  for (const name of expected) {
    const path = join(directory, name)
    if (!(await stat(path)).size) throw new Error(`Empty package: ${name}`)
    const hash = createHash('sha256')
    for await (const chunk of createReadStream(path)) hash.update(chunk)
    lines.push(`${hash.digest('hex')}  ${name}`)
  }
  await writeFile(join(directory, 'SHA256SUMS.txt'), lines.join('\n') + '\n')
  return lines
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const lines = await writeChecksums(resolve('release-assets'), process.env.RELEASE_VERSION)
  console.log(`Verified ${lines.length} packages; generated SHA256SUMS.txt`)
}
