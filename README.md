# MITM Desktop

基于 [mitmproxy](https://mitmproxy.org/) 的桌面网络调试工具，支持 HTTP/HTTPS 抓包、请求编辑、断点拦截、流量映射与会话管理。

使用 Vue 3 + TypeScript 构建共享界面，提供 Electron 和 Tauri v2 两种桌面版本。

[下载发行版](https://github.com/JerryJian/mitm-desktop/releases) · [提交问题](https://github.com/JerryJian/mitm-desktop/issues) · [mitmproxy 文档](https://docs.mitmproxy.org/stable/)

## 功能

### 抓包与转发

- HTTP/HTTPS 正向代理、本机应用程序抓包，支持按进程名或 PID 筛选。
- 上游 HTTP/HTTPS 代理、代理认证与域名允许/忽略规则。
- 反向代理、SOCKS5、DNS、WireGuard、原始 TCP/UDP 等模式的配置入口。
- Windows、macOS 和 GNOME 桌面的系统代理设置与恢复。
- HTTPS CA 证书指引、自定义证书、客户端证书及 TLS 密钥日志。

### 检查与调试

- 查看请求与响应的 URL、报文头、正文、连接信息及耗时。
- JSON、XML、HTML、JavaScript、CSS 等常见网络格式的语法高亮、折叠和搜索。
- 图片、表单、JWT、Protobuf/gRPC 预览，以及原始文本和十六进制视图。
- WebSocket 双向消息查看、注入、拦截、修改和丢弃。
- SSE 实时消息序列，支持单条消息查看、JSON 高亮、跟随最新和复制。
- DNS 记录及 TCP/UDP 双向消息检查。
- HTTP 请求编辑重发、请求/响应断点、请求对比和批量重放。
- Map Local/Remote、请求阻断、报文头修改与正文替换规则。
- 使用录制响应进行服务端重放，模拟目标服务。

### 工作区与文件

- 多标签会话，导入文件在新标签中打开，实时抓包与导入数据分别显示。
- 按协议、域名、关键词、收藏、异常和内容分类筛选，支持 mitmproxy 过滤表达式。
- 可调整分栏和表格列宽，请求列表支持虚拟滚动。
- 保存和打开 `.mitm-session`，导入/导出 HAR 和原生 `.mitm` 文件。
- 导入 cURL、复制请求为 cURL、正文另存为文件、调试规则导入/导出。
- 保存与导出使用**当前标签页筛选后的完整列表及顺序**，不限于屏幕可见行。

## 下载与安装

从 [Releases](https://github.com/JerryJian/mitm-desktop/releases) 选择对应平台及桌面版本。

| 平台 | Electron | Tauri v2 |
|---|---|---|
| Windows x64 | NSIS、Portable | NSIS |
| Linux x64 | AppImage、deb | AppImage、deb |
| Linux ARM64 | AppImage、deb | AppImage、deb |

应用默认不内置抓包引擎。请安装 [mitmproxy](https://mitmproxy.org/)，确保 `mitmdump` 可以从系统路径找到；也可以在「设置 → 抓包 / 转发 → 引擎路径」中指定其绝对路径。

macOS 可从源码运行，当前发布工作流未提供 macOS 安装包。

## 快速开始

1. 打开「设置」，选择抓包方式。
2. 普通代理默认监听 `127.0.0.1:8080`。在目标客户端配置 HTTP/HTTPS 代理，或启用自动系统代理。
3. 使用「本地应用程序」模式时，无需配置客户端代理；可按进程名或 PID 筛选，例如 `chrome.exe,12345`，使用 `!` 前缀排除进程。
4. 点击「开始抓包」，在目标应用中重新发送请求。
5. 选择请求查看详情，按需要筛选、编辑、重放或导出。

本机应用抓包可能需要管理员权限或系统授权。协议筛选默认仅勾选 HTTP/HTTPS（包含 WebSocket），查看 DNS、TCP/UDP 或 CONNECT 时请在左侧「工作区」的筛选菜单中启用相应类型。

### HTTPS 证书

1. 首次启动引擎以生成应用专用 CA。
2. 在「证书」菜单中打开证书目录。
3. 在目标客户端安装并信任 `mitmproxy-ca-cert.cer` 或 `mitmproxy-ca-cert.pem`。
4. 重新建立连接。

Electron 与 Tauri 的证书目录可能不同。请勿分享包含 CA 私钥的文件；使用证书固定的客户端可能无法解密。详见 [mitmproxy 证书文档](https://docs.mitmproxy.org/stable/concepts/certificates/)。

### 系统代理与上游代理

自动系统代理默认关闭，可在「设置 → 抓包 / 转发 → 基础抓包」启用。应用在引擎就绪后设置系统代理，停止或退出时恢复原配置；若其他软件已修改代理，则保留其新配置。此功能仅对遵守系统代理的客户端生效。

Linux 自动系统代理支持 GNOME/GSettings；KDE 和无桌面环境需要手动配置。macOS 使用 `networksetup`，可能需要系统授权；已有认证代理时需要手动配置。

目标应用已有代理时，可在「二级代理」中填写原代理地址，并将客户端代理改为本工具的监听地址：

```text
目标应用 → MITM Desktop → 上游代理 → 目标服务
```

### 本机服务

Windows 本机抓包组件会跳过回环连接。抓取 `localhost`、`127.0.0.1` 或 `::1` 的服务时，请使用显式代理并取消客户端的回环绕过规则，或使用反向代理。

例如，将本地服务 `http://127.0.0.1:3000` 配置为反向代理目标，监听端口设为 `8082`，再让客户端访问 `http://127.0.0.1:8082/api/example`。

Chromium 系浏览器可使用独立测试用户目录，并设置 `--proxy-server="http://127.0.0.1:8080" --proxy-bypass-list="<-loopback>"`。这些参数需要作用于发起请求的浏览器。

## 调试与会话

### 编辑、重放与断点

选择 HTTP/HTTPS 请求并点击「编辑重发」，可修改方法、地址、报文头和正文。抓包运行时复用当前引擎；未抓包时使用独立引擎发送，完成后退出，不开启抓包监听或系统代理。导入 cURL 使用相同的发送方式。

「调试规则」提供请求/响应断点和本地文件、远程地址映射。匹配条件使用 [mitmproxy 过滤表达式](https://docs.mitmproxy.org/stable/concepts/filters/)，例如：

| 表达式 | 含义 |
|---|---|
| `~d example.com` | 匹配域名 |
| `~u /api/` | 匹配 URL |
| `~m POST` | 匹配请求方法 |
| `~c 500` | 匹配响应状态码 |

表达式支持 `&`、`|`、`!` 组合。运行中保存调试规则会立即应用；「设置 → 自动规则」中的原生规则在保存并重新启动引擎后生效。响应断点会缓冲正文，不适合无限事件流。

「重放任务」支持批量客户端重放和服务端响应模拟。单条请求与批量任务都不会触发桌面断点。WebSocket 握手和 CONNECT 隧道不能作为普通 HTTP 请求重放。

### 导入与导出

- `.mitm-session`：保存桌面会话，包括已捕获的消息数据。
- HAR：用于与其他 HTTP 调试工具交换请求记录；未包含在文件中的正文无法恢复。
- `.mitm`：与 mitmproxy 原生流文件互通，适合保留非 HTTP 会话。
- cURL：解析 Bash/zsh 常用请求参数，编辑确认后发送；不执行 shell 命令。

从文件菜单、工具栏或标签栏「＋」导入时会创建新标签。保存、导出和清空仅作用于当前标签页；导出时包含其完整筛选结果。

## 开发

### 环境要求

- Node.js 24 LTS、npm。
- mitmproxy：实际抓包和引擎测试需要。
- Tauri：Rust stable 及对应平台的 [系统依赖](https://v2.tauri.app/start/prerequisites/)。
- Windows Tauri：C++ Build Tools、Windows SDK、WebView2。

### 获取代码与运行

```sh
git clone https://github.com/JerryJian/mitm-desktop.git
cd mitm-desktop
npm ci

npm run dev:electron  # Electron 开发窗口
npm run dev:tauri     # Tauri 开发窗口
npm run dev:web       # 浏览器界面预览
```

浏览器预览默认地址为 `http://127.0.0.1:5173/`，不提供桌面抓包能力。

### 检查与测试

```sh
npm run check          # Vue / TypeScript 类型检查
npm test               # 基础分类与引擎测试
npm run test:features  # 扩展功能测试
npm run test:desktop   # Electron 集成测试
npm run test:debug     # 调试操作与界面测试
npm run test:https     # HTTPS 测试，需要外网
npm run check:tauri    # Rust 检查
npm run test:tauri     # Tauri 集成测试
npm run test:release   # 发布脚本测试

cargo test --manifest-path src-tauri/Cargo.toml --lib
```

实际引擎测试需要本机可用的 `mitmdump`。桌面集成测试需要图形环境；Tauri 集成测试脚本针对 Windows。

### 构建

```sh
npm run build          # 共享前端资源
npm run dist:electron  # Electron 安装包
npm run dist:tauri     # Tauri 安装包
```

Electron 输出到 `release/`，Tauri 默认输出到 `src-tauri/target/release/bundle/`。请在目标平台安装所需工具链后构建。

### 项目结构

```text
src/                 Vue 界面、查看器和 DesktopAPI 适配
src-electron/        Electron 窗口、IPC 和引擎管理
src-tauri/           Tauri 窗口、Rust 命令和引擎管理
proxy/               共享 mitmproxy 插件
tests/               单元与集成测试
scripts/             构建和发布脚本
docs/                补充文档与发布说明
.github/workflows/   CI 与发布工作流
```

两套桌面后端通过共享 `DesktopAPI` 提供本地能力。查看器的依赖与扩展方式见 [查看器组件说明](docs/viewer-components.md)。

## 已知限制

- 会话保存在内存中，容量受可用内存影响，尚不支持磁盘分页和崩溃恢复。
- Protobuf 无 schema 预览仅展示 wire 字段，不能推断完整业务语义；gRPC 预览支持未压缩的完整消息帧。
- JWT 预览只解码内容，不验证签名。
- 高级表达式筛选针对当前快照，新流量到达后需重新应用。
- HTTP 原生流导出从桌面模型重建报文，部分底层连接元数据无法恢复。
- 十六进制预览显示正文前 16 KiB，不影响原始正文保存。
- 本机抓包、TUN 和透明代理的支持范围取决于操作系统与 mitmproxy；自动系统代理在 macOS/GNOME 上仍需更多实际环境验证。
- 安装包尚未进行代码签名；Linux 安装包的兼容性取决于发行版运行库。

## 参与贡献

欢迎通过 [Issues](https://github.com/JerryJian/mitm-desktop/issues) 报告问题或提出建议，也欢迎提交 Pull Request。

报告问题时请附上操作系统、Electron/Tauri 版本、mitmproxy 版本、复现步骤和相关日志。提交前请移除令牌、Cookie、私钥及其他敏感数据。

## 许可证

本项目采用 [MIT 许可证](LICENSE)。mitmproxy 和其他依赖遵循各自许可证，分发时请保留相应声明。
