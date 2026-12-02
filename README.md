# MITM Desktop

MITM Desktop 是基于 mitmproxy 的桌面网络调试工具，支持 HTTP / HTTPS 抓包、本地应用程序流量捕获、请求与响应检查、过滤、会话保存及 HAR 导出。

项目采用 Vue 3 + TypeScript 开发界面，通过统一的本地操作接口，分别提供 Electron 和 Tauri v2 两种桌面实现。

## 项目功能

### 流量捕获与转发

- **普通代理**：默认监听 `127.0.0.1:8080`，支持配置监听地址和端口。
- **本地应用程序抓包**：无需手动设置客户端代理，可按进程名或 PID 捕获、排除流量。
- **HTTPS 解密**：使用应用专用 CA，提供证书目录入口和安装指引。
- **二级代理**：将捕获的 HTTP / HTTPS 请求转发到指定的 HTTP / HTTPS 上游代理。
- **附加抓包模式**：可填写 mitmproxy 原生模式，例如反向代理、SOCKS5、WireGuard 和 DNS 代理。
- **引擎状态与日志**：查看启动、运行、停止状态和诊断信息，停止时等待引擎完成文件写入。

### 请求工作区

- 三栏布局：左侧域名列表、中间请求列表、右侧请求详情。
- 侧栏支持域名结构、时间序列两种视图，提供全部展开、全部折叠操作。
- 侧栏宽度可拖动，最小 200px；请求列表与详情默认按 1:1 分隔。
- 分栏比例和表格列宽自动记忆；窗口缩放后保持列表与详情的分隔比例。
- 请求列表支持虚拟滚动，仅渲染可见区域和缓冲行。
- 支持关键词、域名、收藏、异常和内容类型过滤。
- 支持按耗时排序、收藏请求、查看状态码、正文大小和请求耗时。
- 提供长路径和大 JSON 示例会话，可在浏览器预览中查看界面。

### 内容分类

筛选标签提供以下分类，并显示当前域名、关键词和收藏 / 异常条件下的匹配数量：

| 分类 | 内容 |
|---|---|
| 全部 | 当前条件下的全部请求 |
| 接口 | JSON、XML、gRPC 等接口数据 |
| 文档 | HTML 页面 |
| 静态资源 | 脚本、样式、图片和字体 |
| 媒体 | 音频、视频、HLS 和 DASH |
| 文件 | 附件下载、PDF、压缩包及其他文件 |
| 长连接 | WebSocket 握手和 SSE 请求 |
| 其他 | 未匹配上述类型的请求 |

分类采用互斥规则：长连接优先，其次识别附件下载，再根据响应 `Content-Type` 判断；类型缺失或为通用二进制类型时，使用 URL 路径扩展名辅助识别。

### 请求与响应检查

- 查看完整 URL、请求方法、协议、状态、连接地址和时间信息。
- 报文头使用名称 / 值两列表格，名称列自动宽度，值列填满剩余空间。
- 保留报文头原始大小写和重复项。
- 正文支持 JSON 格式化、原始文本和十六进制视图。
- 长 URL、报文头及正文支持滚动查看。
- 查看请求发送、等待响应和接收响应的耗时。
- 复制报文头、正文及 cURL 命令。

### 会话、导出与原生配置

- 保存 `.mitm-session` 会话，停止抓包后可重新打开。
- 导出 HAR 1.2，支持非标准请求地址和 CONNECT 请求的兼容处理。
- 会话保存和 HAR 导出均包含**当前完整筛选结果及列表顺序**，不限于屏幕可见行。
- 不按固定请求条数淘汰数据，默认保留完整正文及流式正文。
- 从当前 mitmdump 动态读取原生配置，支持搜索、分类、类型校验和恢复默认。
- 可配置 TLS、协议支持、缓存、压缩、域名过滤、DNS、映射、内容修改、重放及附加插件脚本。

## 安装与使用

### 安装抓包引擎

应用默认不内置 mitmproxy。请从 [mitmproxy 官网](https://mitmproxy.org/) 安装，确保系统能够找到 `mitmdump`。

应用会检测系统安装位置、`PATH` 和用户目录下的常用安装位置。自动检测失败时，在「代理设置」中选择 mitmdump 可执行文件的绝对路径。

### 开始抓包

1. 打开「代理设置」，选择抓包方式。
2. 使用普通代理时，将目标应用的 HTTP 和 HTTPS 代理设置为 `127.0.0.1:8080`，或填写自己配置的监听地址。
3. 使用本地应用程序模式时，可留空捕获全部应用，也可填写进程名、PID 或排除规则，例如 `12345`、`!12345`。
4. 点击「开始抓包」，在目标应用中重新发出请求。
5. 选择请求后，在右侧查看请求、响应、报文头、正文及耗时。
6. 按需要筛选列表，再保存会话或导出 HAR。

普通代理模式不会自动更改系统代理。使用结束后，请恢复客户端原有代理配置。

### 配置 HTTPS 证书

1. 首次启动抓包引擎，生成应用专用 CA。
2. 打开「证书 → 打开证书目录」。
3. 在目标客户端安装并信任 `mitmproxy-ca-cert.cer` 或 `mitmproxy-ca-cert.pem`。
4. 重新建立连接后查看 HTTPS 请求。

不同桌面后端和 mitmproxy 默认目录中的 CA 可能不同，切换后需要确认信任的证书。请勿分享包含私钥的 `mitmproxy-ca.pem`。使用证书固定的客户端可能无法解密。

### 已有代理的应用

目标应用已配置代理时，建议使用明确的代理链路：

```text
目标应用 → MITM Desktop → 上游代理 → 目标站点
```

开启普通代理，将目标应用的代理地址改为 MITM Desktop 的监听地址，再在「二级代理」中填写原代理地址。上游认证可通过原生选项 `upstream_auth` 配置。

使用本地应用程序抓包时，直接捕获已有的代理握手或同时捕获代理进程，可能造成协议冲突或循环转发。可取消目标应用的显式代理，改由本工具配置二级代理，并排除代理进程。

## 开发环境

| 环境 | 要求 |
|---|---|
| Node.js | 推荐 24 LTS |
| npm | 使用仓库中的 `package-lock.json` 安装依赖 |
| mitmdump | 开发真实抓包功能及运行引擎测试时需要 |
| Rust | Tauri 开发需要稳定工具链，依赖由 `src-tauri/Cargo.lock` 锁定 |
| Windows 原生依赖 | Tauri 需要 C++ Build Tools、Windows SDK 和 WebView2 |
| Linux 原生依赖 | Tauri 需要 WebKitGTK 4.1、GTK、OpenSSL 等开发库 |

TypeScript 当前固定为 6.0.3，以兼容项目使用的 Vue 类型检查工具。升级依赖时应同时验证类型检查和两套桌面实现。

## 开发步骤

### 1. 获取项目并安装依赖

```sh
git clone https://github.com/JerryJian/mitm-desktop.git
cd mitm-desktop
npm ci
```

### 2. 启动开发服务

```sh
# 浏览器预览：仅展示界面和示例数据
npm run dev:web

# Electron 桌面开发版，支持真实抓包
npm run dev:electron

# Tauri v2 桌面开发版，支持真实抓包
npm run dev:tauri
```

浏览器预览地址为 `http://127.0.0.1:5173/`。`npm run dev` 默认启动 Electron 开发版，按 `Ctrl+C` 停止开发服务。

### 3. 检查与测试

```sh
npm run check          # Vue / TypeScript 类型检查
npm test               # 分类、抓包引擎、正文保留、会话与上游转发测试
npm run test:desktop   # Electron 桌面集成测试
npm run test:virtual   # 10,000 条请求的虚拟滚动测试
npm run test:https     # HTTPS 解密及上游代理测试，需要外网
npm run check:tauri    # Rust 编译检查
npm run test:tauri     # Windows 下的 Tauri 桌面集成测试
npm run test:release   # 发布版本、产物及草稿发布逻辑测试，不执行远程发布

cargo test --manifest-path src-tauri/Cargo.toml --lib
```

日常界面修改优先执行类型检查和对应测试，无需反复生成安装包。桌面集成测试使用临时应用数据目录；Tauri 集成测试会构建开发测试程序。

### 4. 构建与打包

```sh
npm run build          # 生成共享界面生产资源
npm run dist:electron  # 构建 Electron 程序包
npm run dist:tauri     # 构建 Tauri v2 程序包
```

| 实现 | 输出目录 |
|---|---|
| Electron | `release/` |
| Tauri v2 | `src-tauri/target/release/bundle/` |

安装包应在对应平台构建。Tauri 本地默认生成 Windows NSIS 包；Linux 可使用：

```sh
npx tauri build --bundles deb,appimage
```

如需内置引擎，将对应平台的 mitmdump 及其依赖放入 `vendor/`，两套打包配置都会携带该目录。分发时需保留引擎及其依赖的许可证。

## 项目结构

```text
src/
  App.vue                  工作区布局与交互
  components/              界面组件
  workspace.ts             抓包状态、过滤、排序及文件操作
  classification.ts        统一内容分类规则
  desktop.ts               桌面后端选择
  platform/
    contract.ts            本地操作接口 DesktopAPI
    electron.ts            Electron 接口适配
    tauri.ts               Tauri 接口适配
src-electron/              Electron 窗口、IPC、引擎和文件操作
src-tauri/                 Tauri 窗口、Rust commands、引擎和文件操作
proxy/                     共享 mitmproxy 插件
scripts/                   图标生成与发布脚本
tests/                     分类、引擎、界面及发布测试
docs/                      版本发布说明
.github/
  workflows/               多平台构建与草稿发布工作流
  docker/                  Linux 构建环境
```

界面业务代码通过 `DesktopAPI` 访问本地能力，包括引擎管理、流量事件、设置、文件对话框、会话、HAR、证书目录、剪贴板和窗口操作。新增本地功能时，应先更新接口约定，再分别实现两个桌面后端。

## 自动构建与发布

[发布工作流](.github/workflows/release.yml) 构建以下程序包：

| 平台 | Electron | Tauri v2 |
|---|---|---|
| Windows x64 | NSIS、Portable | NSIS |
| Linux x64 | AppImage、deb | AppImage、deb |
| Linux ARM64 | AppImage、deb | AppImage、deb |

Windows 使用 `windows-2025`。Linux 使用 Ubuntu 24.04 原生 x64 / ARM64 runner，在 Ubuntu 22.04 Docker 环境中构建，降低系统库基线。

发布步骤：

1. 同步 `package.json`、npm lockfile、本应用的 Cargo 版本及 lockfile、`tauri.conf.json` 中的版本号。
2. 添加 `docs/release-note-v<版本号>.md`，例如 [v1.0.0 发布说明](docs/release-note-v1.0.0.md)。
3. 提交并推送代码，创建对应 tag 后推送：

   ```sh
   git tag -a v1.0.0 -m "MITM Desktop v1.0.0"
   git push origin v1.0.0
   ```

4. 也可在 Actions 中手动运行工作流，填写版本 tag。已有 tag 必须与选择的提交一致。
5. 全部构建成功后，工作流创建或更新草稿 Release，正文自动读取相应发布说明，并上传 11 个程序包及 `SHA256SUMS.txt`。
6. 检查草稿内容和程序包后，手动正式发布。

工作流使用仓库自带的 `GITHUB_TOKEN`，仅草稿汇总任务具有发布写权限。重复运行可更新同版本草稿和附件，不覆盖已经正式发布的版本。

## 当前限制

- 完整会话缓存在内存中，实际容量受可用内存限制，尚不支持磁盘分页或崩溃恢复。
- WebSocket 和 SSE 当前支持分类及相关 HTTP 报文检查，尚无消息帧或实时事件查看器。
- 原生引擎选项可配置的能力，不一定提供独立交互界面；目前没有断点编辑和请求编辑重发。
- HAR 响应正文使用 Base64；二进制请求正文建议使用原生会话格式保存。
- 十六进制视图显示正文前 16 KiB，不影响原始数据保留。
- 安装包尚未进行代码签名。Linux 程序仍受运行库版本要求约束，AppImage 不保证兼容所有发行版。

## 许可证

本项目使用 [MIT 许可证](LICENSE)。抓包引擎来自 [mitmproxy](https://github.com/mitmproxy/mitmproxy)，分发时请保留相应许可证。
