# 正文查看与编辑组件

- **CodeMirror 6（MIT）**：共用 `CodeViewer.vue`，提供只读正文、请求/响应编辑、语法高亮、行号、折叠、查找和按可视区域渲染。JSON/XML/HTML 直接加载，其余官方语言目录（含 legacy modes）按选择延迟加载，无网络 CDN 请求。插件能力有所不同，旧模式不保证支持语法折叠。
- **xml-formatter（MIT）**：XML 缩进，启用 strictMode 校验标签结构，保留混合内容和 `xml:space`。
- **jwt-decode（MIT）**：解码 JWT Header 与 Payload，应用保留三段格式校验、JWE 提示、签名未验证标识及时间字段展示。
- **protobuf.js（BSD-3-Clause）**：通过 minimal Reader 读取 wire 数据，应用仅保留字段展示、分组结构校验、错误偏移和部分解析结果。没有 `.proto` 时无法可靠判断字段语义，也不能解密自定义加密数据。

所有依赖通过 npm 本地打包，不依赖 CDN。Electron 与 Tauri 共用同一组 Vue 组件；不注入捕获内容作为 HTML，也不需要开放 `unsafe-eval`。CodeMirror 通过应用允许的内联样式提供主题。表单和图片仍使用原生浏览器能力。

快捷键：在查看器内使用 Ctrl/Cmd+F 查找；编辑模式支持撤销、重做与代码折叠。格式切换、Content-Type 自动识别、正文原始字节保存沿用现有逻辑。

正文区「自动换行」统一控制请求/响应、预览/原始/十六进制视图及结构化预览中的长字段。选择保存在本机界面偏好中，不随请求、格式或详情面板切换重置。

格式菜单仅保留常见网络正文及静态资源：JSON、XML、HTML、文本、图片、表单、JWT、二进制 Protobuf，以及 JavaScript/TypeScript/JSX/TSX、CSS/SCSS/Sass/LESS、Markdown、YAML、TOML、HTTP 和 ProtoBuf 文本。其他官方目录语言仍可通过对应 Content-Type 自动识别和按需加载，但不占据菜单。未知类型按文本查看。`text/x-protobuf` 为 .proto 源码高亮，二进制 `application/x-protobuf` 仍进入 wire 数据查看器。
