import type { Settings } from './types'
import { Copy, ShieldCheck } from 'lucide-react'

export function ModeSwitch({ label, checked, disabled, onChange }: {
  label: string; checked: boolean; disabled?: boolean; onChange: () => void
}) {
  return <button className="capture-mode-switch" role="switch" aria-label={label}
    aria-checked={checked} disabled={disabled} onClick={onChange}>
    <span className={`switch-track ${checked ? 'checked' : ''}`}><i /></span>{label}
  </button>
}

export function CaptureOptions({ value, onChange }: { value: Settings; onChange: (value: Settings) => void }) {
  return <div className="capture-options">
    <div className="mode-option"><ModeSwitch label="代理" checked={value.captureProxy} onChange={() => onChange({ ...value, captureProxy: !value.captureProxy })} /><p>HTTP / HTTPS 正向代理，需要客户端配置代理地址。</p></div>
    <div className="mode-option"><ModeSwitch label="本地应用程序" checked={value.captureLocal} onChange={() => onChange({ ...value, captureLocal: !value.captureLocal })} /><p>直接捕获本机应用发出的连接，无需修改系统或应用的代理设置。</p></div>
    {value.captureLocal && <label className="field-label">应用筛选（进程名或 PID）<input placeholder="留空捕获全部；例如 chrome.exe,12345" value={value.localTargets} onChange={event => onChange({ ...value, localTargets: event.target.value })} /><small>逗号分隔多个进程；!chrome.exe 表示排除。操作系统可能请求驱动或管理员授权。</small></label>}
    <div className="mode-option"><ModeSwitch label="二级代理（上游代理）" checked={value.upstreamEnabled} onChange={() => onChange({ ...value, upstreamEnabled: !value.upstreamEnabled })} /><p>将抓到的 HTTP/HTTPS 请求转发至指定代理服务器，适用于代理和本地应用程序模式。</p></div>
    {value.upstreamEnabled && <label className="field-label">上游代理地址<input type="url" placeholder="http://127.0.0.1:7890" value={value.upstreamUrl} onChange={event => onChange({ ...value, upstreamUrl: event.target.value })} /><small>支持 HTTP / HTTPS 代理。Basic 认证请在原生选项中配置 upstream_auth；暂不支持 SOCKS5 上游。本地流量使用 CONNECT 隧道，需上游允许目标端口。</small></label>}
  </div>
}

export function LocalGuide({ settings, onCertificate, copy }: {
  settings: Settings; onCertificate: () => void; copy: (text: string) => void
}) {
  return <>
    <p>本地应用程序模式会直接捕获本机出站连接，无需设置 HTTP 代理。</p>
    <div className="connection-address"><span>LOCAL APPLICATION CAPTURE</span><div><code>{settings.localTargets || '全部本机应用'}</code></div></div>
    <ol className="guide-steps">
      <li><b>选择要抓取的应用</b><span>在抓包设置中填写进程名或 PID；留空时捕获全部本机应用。</span></li>
      <li><b>开始抓包</b><span>点击「开始抓包」。如系统请求权限，请完成 mitmproxy 官方组件的授权。</span></li>
      <li><b>在应用中发出请求</b><span>无需配置代理。已有长连接可能需要重新连接；HTTPS 解密仍需信任本桌面应用的 CA 证书。</span></li>
    </ol>
    <button className="command-block" title="复制无代理测试命令" onClick={() => copy('curl.exe --noproxy "*" http://example.com')}><code>curl.exe --noproxy "*" http://example.com</code><Copy size={14} /></button>
    <p className="small">macOS / Linux 使用 curl。若填写了应用筛选，请确保测试进程也在筛选范围内。已运行的其他本地抓包工具可能与本模式冲突。</p>
    <div className="modal-actions"><button className="primary" onClick={onCertificate}><ShieldCheck size={15} /> 设置 HTTPS 证书</button></div>
  </>
}
