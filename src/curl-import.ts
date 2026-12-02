import type { ReplayRequest } from './types'

export function parseCurl(input: string): ReplayRequest {
  const tokens: string[] = []
  let word = '', quote = '', started = false
  for (let i = 0; i < input.length; i++) {
    const c = input[i]!
    if (c === '\\' && quote !== "'") {
      const next = input[++i]
      if (next === undefined) throw new Error('cURL 转义不完整。')
      if (next === '\r' && input[i + 1] === '\n') { i++; continue }
      if (next === '\n') continue
      word += next; started = true; continue
    }
    if (quote) { if (c === quote) quote = ''; else word += c; started = true; continue }
    if (c === "'" || c === '"') { quote = c; started = true; continue }
    if (/\s/.test(c)) { if (started) { tokens.push(word); word = ''; started = false }; continue }
    if (';|&<>`'.includes(c) || (c === '$' && input[i + 1] === '(')) throw new Error('仅接受单条 cURL 请求，不支持 shell 运算符或命令替换。')
    word += c; started = true
  }
  if (quote) throw new Error('cURL 引号未闭合。')
  if (started) tokens.push(word)
  if (!['curl', 'curl.exe'].includes(tokens.shift()?.toLowerCase() || '')) throw new Error('命令必须以 curl 或 curl.exe 开头。')
  let method = '', url = '', body = ''
  const headers: [string, string][] = [], data: string[] = []
  const argument = (index: number) => { if (tokens[index] === undefined) throw new Error('cURL 选项缺少参数。'); return tokens[index]! }
  for (let i = 0; i < tokens.length; i++) {
    let token = tokens[i]!
    let inline: string | undefined
    const equal = token.indexOf('=')
    if (token.startsWith('--') && equal > 0) { inline = token.slice(equal + 1); token = token.slice(0, equal) }
    const take = () => inline ?? argument(++i)
    if (token === '-X' || token === '--request') method = take()
    else if (token === '-H' || token === '--header') {
      const header = take(), separator = header.indexOf(':')
      if (separator <= 0) throw new Error('cURL 报文头缺少名称或冒号。')
      headers.push([header.slice(0, separator), header.slice(separator + 1).trimStart()])
    } else if (['-d', '--data', '--data-raw', '--data-binary', '--json'].includes(token)) {
      const value = take()
      if (token !== '--data-raw' && value.startsWith('@')) throw new Error('暂不支持从本地文件读取正文，请在编辑器中填写正文。')
      data.push(value)
      if (token === '--json') headers.push(['Content-Type', 'application/json'], ['Accept', 'application/json'])
    } else if (token === '--url') url = take()
    else if (token === '-I' || token === '--head') method = 'HEAD'
    else if (token === '-A' || token === '--user-agent') headers.push(['User-Agent', take()])
    else if (token === '-b' || token === '--cookie') headers.push(['Cookie', take()])
    else if (['--compressed', '-s', '--silent', '-S', '--show-error', '-L', '--location'].includes(token)) { /* transfer flags are not request data */ }
    else if (token.startsWith('-')) throw new Error(`暂不支持 cURL 选项 ${token}，请移除后导入。`)
    else {
      if (url) throw new Error('一次只能导入一个请求地址。')
      url = token
    }
  }
  const parsed = new URL(url)
  if (!['http:', 'https:'].includes(parsed.protocol) || parsed.username || parsed.password) throw new Error('需要不含账号密码的 HTTP/HTTPS URL。')
  body = data.join('&')
  if (data.length && !headers.some(([name]) => name.toLowerCase() === 'content-type')) headers.push(['Content-Type', 'application/x-www-form-urlencoded'])
  return { method: method || (data.length ? 'POST' : 'GET'), url: parsed.href, headers,
    body: btoa(Array.from(new TextEncoder().encode(body), byte => String.fromCharCode(byte)).join('')) }
}
