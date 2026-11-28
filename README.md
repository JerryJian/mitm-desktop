# MITM Desktop

基于 **Electron + React + TypeScript + mitmproxy** 的桌面网络调试工具。布局参考 Charles：左侧域名结构树，中间请求列表，右侧请求与响应检查器。

界面采用技术工具的紧凑布局：最小字号 14 CSS px（10.5pt），包括表格、状态栏、代码、提示和设置对话框；请求单行显示，行高 30px。移除了统计卡片与装饰性文案，较小窗口允许表格横向滚动，保持字号和列宽。预览见 `artifacts/dense-workspace.png`。

当前 Windows 构建产物：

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
7. 保存 `.mitm-session` 会话或导出 HAR 1.2；停止代理后可打开之前保存的会话。HAR 包含当前保留的全部请求，过滤只影响显示。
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
- `electron/engine.cjs`：独立 mitmdump 子进程生命周期、就绪检测、诊断和最多 2,000 条请求缓存。
- `electron/preload.cjs`：白名单桌面 API；渲染进程开启 sandbox 与 context isolation，禁用 Node.js。
- `proxy/desktop_addon.py`：mitmproxy 官方 addon API，通过带前缀的 JSON 行向父进程发送流量快照，无额外控制端口。
- `src/`：React 三栏工作区；请求列表与详情默认 1:1。拖动分隔线修改并保存比例，窗口缩放时保持该比例；双击分隔线或按 Home 恢复 1:1，方向键微调。左侧域名栏最小宽度 200px。
- `tests/engine.test.cjs`：实际启动本机引擎，验证中文 JSON POST 抓取、响应合并、HAR、停止清理和端口冲突。

证书和设置保存在 Electron 的应用专用 `userData` 目录，CA 与用户已有的 `~/.mitmproxy` 分离。抓包数据只缓存在内存，直到手动保存/导出；不会上传。

## 当前边界

- 首版聚焦 HTTP/HTTPS 查看，不含 Charles 的断点、Map Local、请求编辑重发、WebSocket 消息查看及系统代理自动接管。
- 正文预览最多 256 KiB。超过 2 MiB 的报文流式转发，不保留完整正文；非流式报文设置 32 MiB 上限。HAR 会标注预览截断，不能作为完整报文备份。
- 正文大小为已保留的解压应用数据大小，不等于线上传输量，流式报文不计入正文总量；Timing 为发送、等待及接收阶段，不独立测量 DNS/TLS。
- HAR 响应正文使用 Base64，二进制可保留在预览上限内；请求正文按 UTF-8 写入 HAR `postData.text`，二进制请求请使用原生会话文件。
- 导入限制为 64 MiB / 2,000 条；较大抓包请分段保存。收藏状态、界面过滤条件不保存在会话中。
- 示例会话明确标记 DEMO，不会混入真实抓包，也不支持保存为真实会话。

上游项目：https://github.com/mitmproxy/mitmproxy （MIT）
