import { readFile, stat } from 'node:fs/promises'
import { createReadStream } from 'node:fs'
import { resolve, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { allExpectedAssets } from './collect-release-assets.mjs'
import { parseTag } from './release-metadata.mjs'

export async function publishDraft({ token, repository, tag, sha, notesPath, directory, request = fetch }) {
  const version = parseTag(tag)
  if (!token || !/^[\w.-]+\/[\w.-]+$/.test(repository || '') || !/^[a-f0-9]{40}$/.test(sha || '')) {
    throw new Error('Missing GitHub token, repository or checked-out commit.')
  }
  const body = await readFile(notesPath, 'utf8')
  if (!body.trim()) throw new Error('Release notes must not be empty.')
  const names = [...allExpectedAssets(version), 'SHA256SUMS.txt']
  for (const name of names) if (!(await stat(join(directory, name))).size) throw new Error(`Empty asset: ${name}`)
  const base = `https://api.github.com/repos/${repository}`
  const headers = { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28', 'User-Agent': 'mitm-desktop-release' }
  async function api(path, method = 'GET', data) {
    const response = await request(`${base}${path}`, {
      method, headers: { ...headers, ...(data ? { 'Content-Type': 'application/json' } : {}) },
      ...(data ? { body: JSON.stringify(data) } : {}),
    })
    if (!response.ok) throw new Error(`GitHub ${method} ${path} failed: ${response.status} ${await response.text()}`)
    return response.status === 204 ? null : response.json()
  }
  let release
  // Include drafts and paginate rather than assuming a release is in the first page.
  for (let page = 1; ; page++) {
    const releases = await api(`/releases?per_page=100&page=${page}`)
    release = releases.find(item => item.tag_name === tag)
    if (release || releases.length < 100) break
  }
  if (release && !release.draft) throw new Error(`${tag} is already published; refusing to modify a published release.`)
  const payload = {
    tag_name: tag, target_commitish: sha, name: `MITM Desktop ${tag}`,
    body, draft: true, prerelease: version.includes('-'),
  }
  release = release ? await api(`/releases/${release.id}`, 'PATCH', payload) : await api('/releases', 'POST', payload)
  if (!release.draft) throw new Error('GitHub did not return a draft release.')
  const assets = []
  for (let page = 1; ; page++) {
    const batch = await api(`/releases/${release.id}/assets?per_page=100&page=${page}`)
    assets.push(...batch)
    if (batch.length < 100) break
  }
  for (const name of names) {
    const old = assets.find(asset => asset.name === name)
    if (old) await api(`/releases/assets/${old.id}`, 'DELETE')
    const file = join(directory, name)
    const size = (await stat(file)).size
    const url = new URL(release.upload_url.split('{')[0])
    url.searchParams.set('name', name)
    const response = await request(url, {
      method: 'POST', headers: { ...headers, 'Content-Type': 'application/octet-stream', 'Content-Length': String(size) },
      body: createReadStream(file), duplex: 'half',
    })
    if (!response.ok) throw new Error(`Upload ${name} failed: ${response.status} ${await response.text()}`)
    const asset = await response.json()
    if (asset.state !== 'uploaded' || asset.size !== size) throw new Error(`GitHub returned an incomplete upload for ${name}`)
    console.log(`Uploaded ${name}`)
  }
  return release.html_url
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const url = await publishDraft({
    token: process.env.GH_TOKEN, repository: process.env.GITHUB_REPOSITORY,
    tag: process.env.RELEASE_TAG, sha: process.env.GITHUB_SHA,
    notesPath: resolve(process.env.RELEASE_NOTES || ''),
    directory: resolve('release-assets'),
  })
  console.log(`Draft release ready: ${url}`)
}
