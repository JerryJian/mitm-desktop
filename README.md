# MITM Desktop

基于 **Electron + React + TypeScript + mitmproxy** 的桌面网络调试工具。布局参考 Charles：左侧域名结构树，中间请求列表，右侧请求与响应检查器。

界面采用深色导航、浅色数据区和绿色交互重点，区分工具栏、会话、列表与详情的视觉层级。最小字号 14 CSS px（10.5pt），包括表格、状态栏、代码、提示和设置对话框；请求单行显示，行高 32px。方法、状态码与代码采用独立语义配色。默认 1:1 分栏，保留拖动比例及左栏最小宽度；较小窗口通过表格横向滚动保持字号。预览见 `artifacts/refined-workspace.png`。

当前 Windows 构建产物：

桌面窗口使用自定义顶部栏，将应用菜单与窗口控制整合到同一行。空白区域可拖动窗口、双击最大化；Windows 保留系统最小化/最大化/关闭和贴靠布局，macOS 保留系统交通灯按钮。

- `release/MITM Desktop Setup 0.1.0.exe`：可选择安装位置的安装版。
- `release/MITM Desktop 0.1.0.exe`：免安装版。

两个构建均使用本机 mitmdump；当前工作环境已安装 mitmproxy 12.2.3。构建未做代码签名。

## 本地启动

需要 Node.js 22+ 和 mitmproxy。Windows 官方安装目录会自动检测；macOS / Linux 可以使用 PATH 中的 `mitmdump`，或在设置中指定可执行文件的绝对路径。

```sh
npm install
npm run dev
```

安装 mitmproxy：从 https://mitmproxy.org/ 下载官方安装包，或运行 `pipx install mitmproxy`。

```sh
npm run build     # TypeScript 检查与前端生产构建
npm start         # 启动生产构建的桌面应用
npm test          # 启动真实 mitmdump，验证端到端抓包与生命周期
npm run test:desktop # 验证生产版 Electron 中的抓包与界面操作
npm run test:https # 可选：访问 example.com，验证受信任 CA 下的 HTTPS CONNECT 解密；需要外网
npm run dist      # 构建当前平台安装包，输出到 release/
npm run dev:web   # 仅浏览器预览，明确显示 DEMO 模拟数据，不具备代理能力
```

打包时默认使用用户已有的 mitmproxy 安装。若需完全内置引擎，可将**当前平台**的官方 `mitmdump` 可执行文件及依赖放进 `vendor/`，打包后会复制到应用资源目录；请遵守引擎与第三方组件许可证。macOS / Linux 包需在对应系统上构建、签名；本项目不包含开发者签名凭据。

## 使用

1. 工具栏提供「代理」和「本地应用程序」两个独立开关。新安装默认启用本地应用程序；旧版本保存的设置保持普通代理模式。停止抓包后可以切换模式。
2. **本地应用程序**：点击「开始抓包」后直接捕获本机应用的出站连接，无需设置代理。设置中可填写进程名 / PID（如 `chrome.exe,12345`），留空捕获全部本机应用；`!chrome.exe` 表示排除该进程。系统可能请求 mitmproxy 官方组件的驱动 / 管理员授权。已有长连接可能需要重新连接，其他本地抓包工具可能与之冲突。
3. **代理**：在 `127.0.0.1:8080` 启动 HTTP/HTTPS 正向代理，需要将客户端 HTTP、HTTPS 代理均设置为该地址。应用不会自动修改系统代理。两种模式可同时启用。
4. HTTP 测试（Windows 终端；macOS/Linux 把 `curl.exe` 改为 `curl`）：

   ```sh
   curl.exe --noproxy "" -x http://127.0.0.1:8080 http://mitm.it
   ```

   上面是普通代理测试；本地应用程序模式使用 `curl.exe --noproxy "*" http://example.com`，无需指定代理。如使用进程筛选，请包含 curl.exe 或相应 PID。

5. HTTPS：两种模式均需要信任 CA。首次启动后打开「证书 → 打开证书目录」，安装并信任 `mitmproxy-ca-cert.cer`（Windows）或 `mitmproxy-ca-cert.pem`（macOS/Linux）。本应用的 CA 与 mitmweb 默认目录分开，之前仅信任 mitmweb 的证书可能需要重新安装此处的证书。证书固定的应用可能无法解密。
6. 点击请求查看 Headers、Body（Pretty/Raw/Hex）、概览和 Timing，支持复制 URL 对应的 cURL 命令（Bash/zsh 格式），收藏请求、按域名/类型/错误过滤和全文 URL 搜索。
7. 保存 `.mitm-session` 或导出 HAR 1.2 时，仅包含当前列表中过滤后的请求，并保留列表顺序，包含域名、收藏、错误、类型和搜索条件的结果（包括滚动区域内的全部匹配项）。无匹配时保存空会话或空 HAR；停止代理后可打开之前保存的会话。
8. 使用结束后恢复客户端原来的代理配置；停止抓包会关闭监听与本地捕获，退出应用会结束其子进程。

### 二级代理

停止抓包后，在「代理设置」中开启「二级代理（上游代理）」，填写如 `http://127.0.0.1:7890` 的地址，保存后重新开始抓包。流量路径为：应用 → MITM Desktop → 上游代理 → 目标站点。支持 HTTP / HTTPS 上游代理；Basic 认证在原生选项 `upstream_auth` 中填写 `username:password`。地址栏中不嵌入账号密码，暂不支持 SOCKS5 上游和自动 PAC。

普通代理模式直接使用 mitmproxy 的 upstream 模式；本地应用程序模式在建立连接前为 HTTP/HTTPS 请求设置上游 CONNECT 隧道，因此上游必须允许目标端口（包括 HTTP 的 80 端口）。上游故障时请求失败，不会自动直连。二级代理不能填写本应用自己的监听端口。HTTPS 到目标站点的解密仍使用本应用的 CA；上游代理的 TLS 证书按 mitmproxy 默认规则校验。

默认监听回环地址。需要手机或局域网设备接入时，可将监听地址配置为本机网卡地址或 `0.0.0.0`；客户端填写桌面电脑的实际局域网 IP，并按需使用原生 `proxyauth` 配置客户端认证。

本地模式使用 mitmproxy 官方 `--mode local[:进程筛选]`，不自行实现注入驱动。支持 Windows / macOS / Linux；Linux 需要较新内核及加载 eBPF 的权限，部分场景需在终端授权。官方说明：https://docs.mitmproxy.org/stable/concepts/modes/#local-capture

### mitmproxy 原生选项

「代理设置 → mitmproxy 原生选项」动态读取当前 mitmdump 的完整原生配置：提供实际类型、默认值、可选值与上游说明，不使用硬编码的选项清单。按常用、TLS/证书、HTTP/连接、过滤/DNS、映射/修改、重放/存储分类，也可搜索全部配置或仅显示已修改项。

- TLS：服务端验证、受信任 CA、TLS 版本、加密套件、客户端及自定义证书。
- 协议：HTTP/2、HTTP/3、WebSocket、原始 TCP/UDP、连接策略。
- 行为：禁用缓存和压缩、域名过滤、连接阻断、DNS、代理认证。
- 修改与映射：`map_local`、`map_remote`、`modify_headers`、`modify_body`。
- 重放与存储：客户端/服务端重放、原生文件读取与保存、正文上限、流式转发与保留。
- 扩展：`scripts` 为额外 addon 路径，每行一项，始终保留桌面的抓包桥接脚本。

抓包设置中的「附加抓包模式」接受原生模式（每行一项），如 `reverse:https://example.com@8082`、`socks5@1080`、`wireguard@51820`、`dns@5353`、`tun`；具体可用性与权限由当前平台的引擎决定。`mode`、监听地址/端口、配置目录、引擎启停和桥接日志选项由桌面管理，在原生列表中明确标记。开启二级代理时，连接策略与上游证书预取由转发逻辑固定管理。

勾选「自定义」后修改值，取消勾选恢复默认。列表项每行一条，保留原生规则语法；保存时检查当前引擎是否支持以及类型、枚举是否正确，复杂表达式由启动时的 mitmproxy 进一步验证。设置统一在重新开始抓包后应用。敏感选项以密码输入显示，设置保存在应用数据目录，不会作为命令行参数传递；这不等同于加密保险库。

原生设置影响实际引擎，但不意味着桌面已实现对应的全部专用操作界面；例如 TCP/UDP 或 WebSocket 转发可配置，专用消息查看器仍未提供。

## 实现

- `electron/main.cjs`：桌面窗口、受限 IPC、设置、文件对话框、会话与 HAR 导出。
- `electron/engine.cjs`：独立 mitmdump 子进程生命周期、就绪检测、诊断和完整会话缓存，不按请求数量淘汰。
- `electron/preload.cjs`：白名单桌面 API；渲染进程开启 sandbox 与 context isolation，禁用 Node.js。
- `proxy/desktop_addon.py`：mitmproxy 官方 addon API，通过带前缀的 JSON 行向父进程发送流量快照，无额外控制端口。
- `src/`：React 三栏工作区；请求列表与详情默认 1:1。拖动分隔线修改并保存比例，窗口缩放时保持该比例；双击分隔线或按 Home 恢复 1:1，方向键微调。左侧域名栏最小宽度 200px。
- `tests/engine.test.cjs`：实际启动本机引擎，验证中文 JSON POST 抓取、响应合并、HAR、停止清理和端口冲突。

证书和设置保存在 Electron 的应用专用 `userData` 目录，CA 与用户已有的 `~/.mitmproxy` 分离。抓包数据只缓存在内存，直到手动保存/导出；不会上传。

## 当前边界

- 首版聚焦 HTTP/HTTPS 查看，不含 Charles 的断点、Map Local、请求编辑重发、WebSocket 消息查看及系统代理自动接管。
- 默认完整保留 HTTP 请求、响应和正文，不设 2,000 条淘汰、256 KiB 截断或 32 MiB 正文上限。大报文可流式转发，默认 `store_streamed_bodies=true`。如果自行配置正文限制或关闭流式正文保留，以原生设置为准。旧会话中已截断的内容无法恢复。
- 会话当前保存在内存中，直到手动保存或清空；没有人为条数限制，但实际容量受可用内存、单条数据和运行时限制。尚不支持崩溃恢复或磁盘分页。
- 正文大小为解压应用数据大小，不等于线上传输量；Timing 为发送、等待及接收阶段，不独立测量 DNS/TLS。
- HAR 响应正文使用 Base64 保留二进制内容；请求正文按 UTF-8 写入 HAR `postData.text`，二进制请求请使用原生会话文件。
- 导入不再限制 64 MiB / 2,000 条，仍会验证会话结构。CONNECT、WebSocket、失败请求及非标准请求地址可重新打开；HAR 对非标准地址生成兼容 URL 并在 `_originalUrl` 保留原始值。收藏状态、界面过滤条件不保存在会话中。
- 示例会话明确标记 DEMO，不会混入真实抓包，也不支持保存为真实会话。

上游项目：https://github.com/mitmproxy/mitmproxy （MIT）
