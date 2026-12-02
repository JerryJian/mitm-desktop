const fs = require('node:fs/promises')
const path = require('node:path')
const defaults = () => ({ breakpoints: [], mapLocal: [], mapRemote: [] })
function validateTools(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('调试规则必须是对象。')
  const result = defaults()
  for (const group of Object.keys(result)) {
    const rules = value[group] || []
    if (!Array.isArray(rules) || rules.length > 200) throw new Error('每类规则最多 200 项。')
    const seen = new Set()
    result[group] = rules.map(rule => {
      if (!rule || typeof rule.id !== 'string' || seen.has(rule.id) ||
          typeof rule.enabled !== 'boolean' || typeof rule.filter !== 'string' || !rule.filter.trim()) throw new Error('规则格式无效。')
      seen.add(rule.id)
      if (group === 'breakpoints' && !['request', 'response'].includes(rule.stage)) throw new Error('断点阶段无效。')
      if (group === 'mapLocal' && (typeof rule.file !== 'string' || !path.isAbsolute(rule.file) ||
          !Number.isInteger(rule.statusCode) || rule.statusCode < 200 || rule.statusCode > 599 ||
          typeof rule.contentType !== 'string' || /[\r\n]/.test(rule.contentType))) throw new Error('本地映射配置无效。')
      if (group === 'mapRemote') {
        const url = new URL(rule.url)
        if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) throw new Error('远程映射需要 HTTP/HTTPS 完整地址。')
      }
      return { ...rule, filter: rule.filter.trim() }
    })
  }
  return result
}
async function loadTools(confdir) {
  try { return validateTools(JSON.parse(await fs.readFile(path.join(confdir, 'desktop-tools.json'), 'utf8'))) }
  catch (error) { if (error.code === 'ENOENT') return defaults(); throw error }
}
async function saveTools(engine, value) {
  const tools = validateTools(value)
  if (engine.state.status === 'starting' || engine.state.status === 'stopping') throw new Error('引擎正在切换状态，请稍后保存规则。')
  if (engine.state.status === 'running') await engine.control({ action: 'configure', tools })
  await fs.mkdir(engine.confdir, { recursive: true })
  await fs.writeFile(path.join(engine.confdir, 'desktop-tools.json'), JSON.stringify(tools), { encoding: 'utf8', mode: 0o600 })
  return tools
}
module.exports = { validateTools, loadTools, saveTools }
