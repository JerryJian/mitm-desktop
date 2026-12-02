# MITM Desktop v1.0.0

首个正式版本。基于 mitmproxy 的桌面网络调试工具，使用 Vue 3 共用界面，提供 Electron 和 Tauri v2 两种桌面版本。

## 下载与平台

每个文件名均标明版本、桌面后端、系统和架构，按自己的平台任选一种后端即可。

| 平台 | Electron | Tauri v2 |
|---|---|---|
| Windows x64 | NSIS 安装版、Portable 免安装版 | NSIS 安装版 |
| Linux x64 | AppImage、Debian 安装包 | AppImage、Debian 安装包 |
| Linux ARM64 | AppImage、Debian 安装包 | AppImage、Debian 安装包 |

发布附件包含上述 **11 个程序包**及 `SHA256SUMS.txt` 校验文件。Linux 在 Ubuntu 24.04 原生 x64/ARM64 runner 上，使用 **Ubuntu 22.04 Docker 环境**构建，系统库基线为 glibc 2.35 / WebKitGTK 4.1；仍需兼容的系统运行库，AppImage 不代表兼容所有 Linux 发行版。Windows 使用 windows-2025 runner。

## 抓包与转发

- HTTP / HTTPS 代理及本地应用程序抓包，支持按进程名或 PID 筛选。
- HTTP / HTTPS 二级代理、上游认证与附加原生抓包模式配置。
- 独立 CA 证书目录与 HTTPS 安装指引。
- 从本机 mitmdump 动态读取原生选项，支持搜索、分类编辑、类型校验与恢复默认。
- 正常停止引擎，保留原生流量文件、自动 HAR 等退出时保存能力。

## 工作区

- 中文三栏布局：域名列表、请求表、请求与响应详情。
- 左侧边栏可拖动，列表与详情默认 1:1，拖拽比例及列宽自动记忆。
- 请求表使用虚拟滚动，大量请求仅渲染可见行；编号列自动扩宽。
- 支持关键词、域名、收藏、异常及内容类型过滤，各分类显示当前条件下的匹配数量。
- 分类包括接口、文档、静态资源、媒体、文件、长连接和其他；识别 WebSocket 握手与 SSE。
- 报文头以名称/值表格展示，支持完整正文、JSON 格式化、原始文本、十六进制及耗时查看。
- 支持复制报文头、正文和 cURL 命令；详情长 URL、长正文可滚动查看。

## 会话和导出

- 会话与 HAR 仅保存当前完整筛选结果，并保留列表顺序。
- 不再按 2,000 条淘汰请求，默认保留完整正文及流式正文。
- 兼容非标准 URL、CONNECT 和历史会话；HAR 保留原始请求地址信息。
- Electron 与 Tauri 通过统一桌面接口分别实现本地操作，Tauri 无需 Electron/Node.js 运行时。

## 使用前说明

- **这些包默认不内置 mitmproxy 引擎**。请先安装官方 mitmproxy，确保 `mitmdump` 可自动检测，或在设置中填写其绝对路径。
- HTTPS 解密需在目标客户端信任此应用生成的 CA。Electron、Tauri 与 mitmweb 使用的证书目录可能不同。
- Windows 安装包尚未进行代码签名；Tauri 在 Windows 上需要 WebView2，安装器会按其默认策略处理运行时依赖。
- 本地应用程序抓包可能需要管理员权限、驱动或系统组件授权，具体由 mitmproxy 和系统决定。
- 长连接目前提供分类和握手/HTTP 报文检查，尚不包含 WebSocket 消息帧或 SSE 实时事件查看器。
- 数据保存在内存中，直到手动保存或清空；没有人为条数限制，但受可用内存约束，尚无磁盘分页或崩溃恢复。

## 校验文件

在下载目录执行：

```sh
sha256sum --check SHA256SUMS.txt --ignore-missing
```

Windows 可使用：

```powershell
Get-FileHash ".\下载的文件名.exe" -Algorithm SHA256
```

将输出与 `SHA256SUMS.txt` 中对应文件的值比较。
