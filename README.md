# MITM Desktop

Vue 3 + TypeScript 网络调试工作区，共用一套界面，支持 **Electron** 与 **Tauri v2** 两种桌面后端。使用本机 mitmproxy / mitmdump 进行 HTTP、HTTPS 和本地应用抓包。

保留三栏布局：可拖动域名侧栏（最小 200px）、支持列宽拖动的虚拟请求表、可滚动的请求与响应检查器。列表与详情默认 1:1，拖动后按比例缩放并保存偏好。界面最小字号 14 CSS px（10.5pt），包含中文标签、Headers 表格、JSON 格式化、原始/十六进制正文与耗时。

## 运行

需要 Node.js **22.12+**（推荐当前 LTS）、npm，以及系统安装的 `mitmdump`。使用官方安装包 https://mitmproxy.org/ 或 `pipx install mitmproxy` 安装引擎。Windows 自动检测 Program Files；其他系统检测 PATH 和 `~/.local/bin`，也可在设置中选择绝对路径。

```sh
npm ci

npm run dev:web       # 浏览器预览，明确标记为示例，不执行本地抓包
npm run dev:electron  # Electron 开发版（npm run dev 的默认入口）
npm run dev:tauri     # Tauri v2 开发版
```

Tauri 还需要 Rust 稳定工具链和 [Tauri 平台开发依赖](https://v2.tauri.app/start/prerequisites/)：

- Windows：Visual Studio C++ Build Tools、Windows SDK、WebView2。
- macOS：Xcode Command Line Tools。
- Linux：WebKitGTK、GTK 等系统开发库，参照官方说明。

两种桌面后端都会启动并管理独立 mitmdump，不依赖对方的运行时。Tauri 包不包含 Electron 或 Node.js。

## 打包

```sh
npm run dist:electron # 类型检查、Vue 生产构建、Electron 安装包与免安装版
npm run dist:tauri    # 类型检查、相同 Vue 生产构建、Tauri v2 安装包
```

- Electron 输出 `release/`；Windows 包含 NSIS 安装版与 portable。
- Tauri 输出 `src-tauri/target/release/bundle/`；默认 Windows NSIS。其他平台可使用 `npx tauri build --bundles dmg`、`--bundles appimage` 等对应平台目标。
- 两种打包方式均复用 `dist/`，并带上 `proxy/` 插件、图标。不同平台安装包请在对应平台构建。
- 默认使用系统的 mitmdump。如需内置，可将对应平台的 `mitmdump` 与依赖放进 `vendor/`；两套打包配置都会复制该目录。请保留 mitmproxy 和第三方组件的许可证。
- 当前不包含代码签名证书，本地打包命令不会上传至 GitHub 或外部服务。日常修改执行检查与开发版测试即可，无需反复生成安装包。

## GitHub Actions 草稿发布

[发布工作流](.github/workflows/release.yml) 支持：

- 推送 `v*` tag 自动构建；也可在 Actions 中手动运行，填写如 `v1.0.0` 的 tag。
- Windows x64：`windows-2025`，构建 Electron NSIS/Portable 和 Tauri NSIS。
- Linux x64 / ARM64：Ubuntu 24.04 原生 runner，各自在 **Ubuntu 22.04 Docker 环境**中构建 Electron AppImage/deb、Tauri AppImage/deb，避免直接使用新 runner 的系统库作为构建基线；不通过 QEMU 交叉打包。
- 6 个构建任务全部通过后，统一创建或更新一个 **Draft Release**，上传 11 个程序包和 `SHA256SUMS.txt`。单个构建的包也会保留为 Actions artifact（14 天）。
- 草稿正文自动读取 `docs/release-note-<tag>.md`；例如 `v1.0.0` 使用 [v1.0.0 发布说明](docs/release-note-v1.0.0.md)。
- 同版本重复运行会更新草稿及同名附件；若该版本已正式发布，则拒绝覆盖。工作流不会自动点击发布。

发布前需同步 `package.json`、npm lockfile 根版本、`src-tauri/Cargo.toml`、Cargo.lock 中的本应用版本、`src-tauri/tauri.conf.json`，并准备相应发布说明；工作流会校验全部版本与 tag 一致。手动运行时，如果 tag 已存在，应选择对应 tag/ref，否则会因提交不一致而停止。

工作流使用仓库自带 `GITHUB_TOKEN`，仅草稿汇总任务拥有 `contents: write`，不需要另配 PAT。将工作流推送到 GitHub 后触发即可；本地修改不会自动触发远程构建。Linux Docker 构建环境定义在 `.github/docker/`；22.04 的 glibc 基线为 2.35，AppImage 仍受 Electron / WebKitGTK 等运行库要求约束。

## 代码结构与本地接口

```text
src/
  App.vue                  共享三栏工作区
  components/              Vue 3 单文件组件
  workspace.ts             共享抓包、过滤、导出、批量事件状态
  platform/
    contract.ts            DesktopAPI：所有本地操作的接口约定
    electron.ts            Electron 适配器 → preload 白名单 IPC
    tauri.ts               Tauri 适配器 → Rust commands / events
  desktop.ts               仅负责选择平台实现
src-electron/
  main.cjs                 窗口、IPC、设置、文件对话框
  engine.cjs               Node.js 子进程、事件、完整会话缓存
  session.cjs               会话校验、HAR URL 兼容
  capture-config.cjs        抓包模式、上游参数验证
  options.cjs               原生配置读取与类型检查
  preload.cjs               沙盒中的最小桌面 API
src-tauri/
  src/lib.rs               Rust commands、对话框、应用生命周期
  src/engine.rs            Tokio 子进程、流量事件、完整会话缓存
  src/config.rs            设置、模式与原生选项验证
  src/session.rs           原生会话和 HAR 流式文件写入
  capabilities/            仅窗口控制与事件所需的权限
proxy/                     两个后端共享的 mitmproxy Python 插件
```

**Vue 业务组件只依赖 `DesktopAPI`**，不直接导入 Electron、Tauri、Node.js 或文件系统 API。接口覆盖：

- 引擎快照、开始、停止、清空、流量与状态/日志事件；
- 设置读写、动态读取 mitmdump 原生配置；
- 按筛选结果保存会话/导出 HAR、打开会话；
- 本地文件选择、证书目录、固定官方文档链接；
- 窗口最小化、最大化、关闭与拖动，以及原生剪贴板写入。

Electron 使用 `contextIsolation` + sandbox + 来源检查；Tauri 使用 Rust commands、受限窗口 capabilities。外部请求内容作为文本展示，不作为 HTML 执行。自定义窗口栏在 Electron 使用系统 Window Controls Overlay，在 Tauri 使用窗口命令。macOS 的原生窗口行为需在对应平台验证。

## 抓包与证书

1. **本地应用程序**：无需设置代理，默认捕获全部本机应用；在设置中填写 `chrome.exe,12345` 可按进程名/PID 选择，`!chrome.exe` 表示排除。系统可能请求 mitmproxy 官方组件授权，已有长连接需重新建立。
2. **代理**：默认监听 `127.0.0.1:8080`，客户端 HTTP/HTTPS 代理均填写该地址。应用不自动修改系统代理；使用结束后自行恢复客户端配置。
3. **HTTPS**：首次启动后打开「证书目录」，安装并信任 `mitmproxy-ca-cert.cer` 或 `.pem`。Electron 与 Tauri 使用各自的应用数据目录，CA 与 mitmweb 默认目录也分开；切换桌面后端时可能需要重新信任 CA。证书固定的客户端可能无法解密。
4. **二级代理**：填写 `http://127.0.0.1:7890` 等 HTTP/HTTPS 上游代理地址。认证用原生选项 `upstream_auth`。上游失败时不回退直连；本地捕获通过 CONNECT 隧道转发，上游需允许目标端口。暂不支持 SOCKS5 上游。
5. **附加模式**：每行一个原生模式，例如 `reverse:https://example.com@8082`、`socks5@1080`、`wireguard@51820`、`dns@5353`。平台和权限要求由引擎检查。

```sh
# 普通代理测试（macOS / Linux 使用 curl）
curl.exe --noproxy "" -x http://127.0.0.1:8080 http://mitm.it
# 本地应用程序抓包测试
curl.exe --noproxy "*" http://example.com
```

监听地址可改为本机网卡 IP 或 `0.0.0.0` 以支持其他设备。CA 私钥文件 `mitmproxy-ca.pem` 请勿分享。

## 保存、过滤与原生配置

- 虚拟滚动只限制渲染数量，不丢弃流量。请求和完整正文没有人为条数上限；默认保留流式正文。实际容量受内存限制，尚无磁盘分页或崩溃恢复。
- 域名、收藏、异常、类型和关键词过滤均作用于请求列表；会话保存和 HAR 导出使用**当前完整筛选结果及顺序**，不局限于屏幕可视行。
- 类型分类为「全部、接口、文档、静态资源、媒体、文件、长连接、其他」。各类型互斥；WebSocket 握手/SSE 优先归长连接，附件下载归文件，其他优先按响应 Content-Type，缺失或通用二进制类型时按路径扩展名辅助判断。图片、脚本、样式与字体归静态资源；音视频及 HLS/DASH 归媒体。各标签数量包含当前域名、搜索、收藏/异常条件，类型数量之和等于“全部”。长连接标签仅用于分类，不新增消息或实时事件查看器。
- `.mitm-session` 可停止抓包后重新打开，兼容之前的会话格式。旧会话中已截断的正文不能恢复。非标准 URL、CONNECT、失败请求不再阻止导入；HAR 使用兼容 URL 并保留 `_originalUrl`。
- HAR 响应正文用 Base64；请求 `postData.text` 按 UTF-8 写入，二进制请求请使用原生会话文件。
- 原生选项从当前 mitmdump 动态读取（本环境 12.2.3 提供 93 项），支持分类、搜索、类型/枚举校验、默认值与引擎说明。可设置 TLS、HTTP/2/3、WebSocket、过滤/DNS、映射修改、重放、保存、额外插件脚本等。
- 模式、监听地址、目录、引擎生命周期等选项由专门控件管理；二级代理会强制 lazy 连接和关闭上游证书预取。其他配置停止后保存，下次启动生效。
- 配置中的凭据仅密码输入遮挡并保存在本地，不通过命令行传递；这不等于加密凭据库。
- 原生配置不代表已提供所有专用交互界面：尚无断点编辑、请求重发、WebSocket/TCP 消息检查器。

## 检查与测试

```sh
npm run check          # Vue + TypeScript 检查，不生成前端产物
npm test               # Electron 引擎、完整正文、会话、HAR、上游转发测试
npm run test:desktop   # 当前 Vue 源码 + Electron 的真实抓包与文件操作，不执行生产构建
npm run test:virtual   # 10,000 条请求的虚拟滚动与筛选
npm run test:https     # 外网 HTTPS 解密及二级代理；需要网络
npm run check:tauri    # Rust 编译检查
npm run test:release   # 版本、产物收集、校验文件、模拟 GitHub 草稿发布测试（不访问 GitHub）
cargo test --manifest-path src-tauri/Cargo.toml --lib
npm run test:tauri     # Windows WebView2 + Rust 后端实际 HTTP 抓包测试，生成开发测试程序，不生成安装包
```

Tauri 集成测试为 Windows WebView2 的 CDP 测试，使用临时配置和临时应用数据目录，不修改日常设置；其他平台需要相应 WebView 自动化工具。

## 依赖版本

2026-12-02 已核对并锁定最新稳定的 Vue 3.5.46、Vite 8.4.0、Vue 插件 6.1.0、`@lucide/vue` 1.85.0、Electron 45.5.0、electron-builder 26.18.0、Tauri v2 2.13.0 等。npm 使用 `package-lock.json`，Rust 使用 `src-tauri/Cargo.lock` 固定解析结果；不使用 Tauri 3 预览版。

**兼容性例外**：TypeScript 最新版 7.0.2 与当前最新 `vue-tsc` 3.3.14 的类型检查接口不兼容，实测报 `ERR_PACKAGE_PATH_NOT_EXPORTED`；使用最新兼容的 TypeScript **6.0.3**。待 Vue 类型工具支持 TS 7 后可一起升级。`cross-spawn` / `tar` 通过兼容覆盖更新到已修复版本，`npm audit` 当前无已知漏洞。

上游：https://github.com/mitmproxy/mitmproxy （MIT）。
