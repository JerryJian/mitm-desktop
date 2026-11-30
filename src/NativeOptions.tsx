import { useEffect, useMemo, useState } from 'react'
import type { EngineOptions, NativeOption, NativeValue, Settings } from './types'
import { ModeSwitch } from './CaptureOptions'

const labels: Record<string, string> = {
  ssl_insecure: '不验证目标服务器证书', ssl_verify_upstream_trusted_ca: '上游服务器信任 CA',
  ssl_verify_upstream_trusted_confdir: '上游信任证书目录', tls_version_client_min: '客户端最低 TLS 版本',
  tls_version_client_max: '客户端最高 TLS 版本', tls_version_server_min: '服务端最低 TLS 版本',
  tls_version_server_max: '服务端最高 TLS 版本', client_certs: '客户端证书',
  certs: '自定义服务端证书', cert_passphrase: '证书私钥密码',
  ciphers_client: '客户端 TLS 加密套件', ciphers_server: '服务端 TLS 加密套件',
  http2: 'HTTP/2', http3: 'HTTP/3', websocket: 'WebSocket', rawtcp: '原始 TCP',
  anticache: '禁用客户端缓存', anticomp: '请求不压缩响应', normalize_outbound_headers: '规范化出站 Headers',
  ignore_hosts: '忽略的域名', allow_hosts: '仅捕获指定域名', tcp_hosts: '按原始 TCP 处理的域名',
  udp_hosts: '按原始 UDP 处理的域名', block_list: '请求阻断规则', block_global: '阻止公网客户端',
  block_private: '阻止内网客户端', connection_strategy: '连接建立策略', upstream_cert: '获取上游证书',
  upstream_auth: '上游代理 Basic 认证（username:password）', proxyauth: '客户端代理认证',
  body_size_limit: '报文正文大小上限', stream_large_bodies: '大报文流式转发阈值',
  store_streamed_bodies: '保留流式正文', stream_websockets: 'WebSocket 流式转发',
  map_local: 'Map Local 本地映射规则', map_remote: 'Map Remote 远程映射规则',
  modify_headers: 'Header 修改规则', modify_body: '正文替换规则',
  client_replay: '客户端重放文件', server_replay: '服务端重放文件',
  save_stream_file: '原生流量保存文件', save_stream_filter: '原生保存过滤表达式',
  rfile: '启动时读取流量文件', scripts: '附加 addon 脚本路径（保留桌面桥接）',
  dns_name_servers: 'DNS 服务器', dns_use_hosts_file: 'DNS 使用 hosts 文件',
  keep_host_header: '保留 Host Header', http2_ping_keepalive: 'HTTP/2 保活间隔',
}
const common = new Set(['ssl_insecure', 'http2', 'http3', 'websocket', 'anticache', 'anticomp', 'ignore_hosts', 'allow_hosts', 'body_size_limit', 'stream_large_bodies', 'connection_strategy', 'upstream_auth', 'proxyauth', 'save_stream_file'])
const groups = ['常用', 'TLS / 证书', 'HTTP / 连接', '过滤 / DNS', '映射 / 修改', '重放 / 存储', '全部']
const desktopDefaults: Record<string, NativeValue> = { stream_large_bodies: '2m', store_streamed_bodies: true }
function category(name: string) {
  if (/ssl|tls|cert|cipher/.test(name)) return 'TLS / 证书'
  if (/map_|modify_/.test(name)) return '映射 / 修改'
  if (/replay|save_|stream_|rfile|readfile/.test(name)) return '重放 / 存储'
  if (/hosts|block_|dns_/.test(name)) return '过滤 / DNS'
  return 'HTTP / 连接'
}
function display(value: NativeValue) { return value === null ? '未设置' : JSON.stringify(value) }

function OptionInput({ name, option, value, disabled, onChange }: {
  name: string; option: NativeOption; value: NativeValue; disabled: boolean; onChange: (value: NativeValue) => void
}) {
  const label = labels[name] || name
  const optional = option.type.startsWith('optional ')
  if (option.type === 'bool') return <ModeSwitch label={label} checked={Boolean(value)} disabled={disabled} onChange={() => onChange(!value)} />
  if (option.choices?.length) return <select aria-label={label} disabled={disabled} value={value === null ? '__unset__' : String(value)} onChange={event => onChange(event.target.value === '__unset__' ? null : event.target.value)}>
    {optional && <option value="__unset__">未设置</option>}{option.choices.map(choice => <option key={choice} value={choice}>{choice}</option>)}
  </select>
  if (option.type === 'sequence of str') return <textarea aria-label={label} disabled={disabled} rows={3} placeholder="每行一项；表达式语法参见下方引擎说明" value={Array.isArray(value) ? value.join('\n') : ''} onChange={event => onChange(event.target.value.split('\n').filter(line => line.length > 0))} />
  if (option.type.includes('int')) return <input aria-label={label} type="number" disabled={disabled} value={value === null ? '' : String(value)} placeholder={optional ? '未设置' : '整数'} onChange={event => onChange(event.target.value === '' ? null : Number(event.target.value))} />
  return <div className="native-string"><input aria-label={label} type={/auth|password|passphrase/.test(name) ? 'password' : 'text'} autoComplete="off" disabled={disabled} placeholder={optional ? '未设置' : '字符串'} value={value === null ? '' : String(value)} onChange={event => onChange(event.target.value)} />{optional && <button className="text-button" disabled={disabled} onClick={() => onChange(null)}>置空</button>}</div>
}

export default function NativeOptions({ settings, onChange }: { settings: Settings; onChange: (settings: Settings) => void }) {
  const [schema, setSchema] = useState<EngineOptions | null>(null)
  const [error, setError] = useState('')
  const [query, setQuery] = useState('')
  const [group, setGroup] = useState('常用')
  const [changedOnly, setChangedOnly] = useState(false)
  const [reload, setReload] = useState(0)
  useEffect(() => {
    let active = true
    setError(''); setSchema(null)
    if (!window.desktop) { setError('原生选项需要桌面应用中安装的 mitmdump。'); return }
    window.desktop.engineOptions(settings.executable).then(result => { if (active) setSchema(result) })
      .catch(reason => { if (active) setError(String(reason)) })
    return () => { active = false }
  }, [settings.executable, reload])
  const items = useMemo(() => Object.entries(schema?.options || {}).filter(([name, option]) =>
    (group === '全部' || (group === '常用' ? common.has(name) : category(name) === group)) &&
    (!changedOnly || Object.hasOwn(settings.nativeOptions, name)) &&
    `${name} ${labels[name] || ''} ${option.help}`.toLowerCase().includes(query.toLowerCase()),
  ), [schema, settings.nativeOptions, group, changedOnly, query])
  const update = (name: string, value: NativeValue) => onChange({ ...settings, nativeOptions: { ...settings.nativeOptions, [name]: value } })
  const reset = (name: string) => { const next = { ...settings.nativeOptions }; delete next[name]; onChange({ ...settings, nativeOptions: next }) }
  return <section className="native-options">
    <div className="native-summary"><span>{schema ? `mitmdump ${schema.version} · ${Object.keys(schema.options).length} 项原生配置` : error ? '读取失败' : '正在读取当前引擎配置…'}</span><button className="text-button" disabled={!Object.keys(settings.nativeOptions).length} onClick={() => onChange({ ...settings, nativeOptions: {} })}>清除全部自定义</button><button className="text-button" onClick={() => setReload(value => value + 1)}>重新读取</button></div>
    <div className="native-search"><input aria-label="搜索原生选项" placeholder="搜索选项名、中文名称或引擎说明" value={query} onChange={event => setQuery(event.target.value)} /><label><input type="checkbox" checked={changedOnly} onChange={event => setChangedOnly(event.target.checked)} />仅已修改</label></div>
    <div className="native-groups">{groups.map(value => <button key={value} className={value === group ? 'active' : ''} onClick={() => setGroup(value)}>{value}</button>)}</div>
    {error && <div className="notice error-notice">{error}</div>}
    <p className="native-hint">勾选“自定义”覆盖引擎默认值，取消勾选则恢复默认。保存后重新开始抓包生效。列表选项每行一项，原生表达式保留 mitmproxy 的完整语法。</p>
    {schema && items.length === 0 && <p>没有匹配的选项。</p>}
    <div className="native-option-list">{items.map(([name, option]) => {
      const forced = settings.upstreamEnabled && (name === 'connection_strategy' || name === 'upstream_cert')
      const managed = forced ? '二级代理启用时由桌面强制使用 lazy 连接策略，并关闭上游证书预取。' : option.managed
      const overridden = Object.hasOwn(settings.nativeOptions, name)
      const value = overridden ? settings.nativeOptions[name] : desktopDefaults[name] ?? option.default
      return <div className="native-option" key={name}>
        <div className="native-option-title"><strong>{labels[name] || name}</strong><label><input type="checkbox" aria-label={`自定义 ${name}`} disabled={Boolean(managed)} checked={overridden} onChange={event => event.target.checked ? update(name, value) : reset(name)} />自定义</label></div>
        <div className="native-option-meta"><code>{name}</code><span>{option.type}</span><button className="text-button" disabled={!overridden} onClick={() => reset(name)}>恢复默认</button></div>
        {managed ? <p className="native-managed">{managed}</p> : <OptionInput name={name} option={option} value={value} disabled={!overridden} onChange={next => update(name, next)} />}
        <details><summary>说明 / 默认值</summary><p className="native-help">{option.help}</p>
        <p className="native-default">引擎默认：{/auth|password|passphrase/.test(name) && option.default ? '••••••' : display(option.default)}{Object.hasOwn(desktopDefaults, name) && `；桌面默认：${display(desktopDefaults[name])}`}</p></details>
      </div>
    })}</div>
  </section>
}
