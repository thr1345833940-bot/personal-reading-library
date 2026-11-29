# 重要决策

## 公开样例使用 GitHub Pages

选择 React、TypeScript、Vite 与相对资源路径的静态产物。Git 管理正文、来源和媒体母版。公开示例可在 GitHub Free 的公开仓库使用 Pages，标准托管 runner 可用于公共项目。仓库可见性与网站访问控制分别配置。GitHub Pages 的私人站点发布依赖符合条件的 Enterprise Cloud 组织。

[GitHub Pages 工作流](https://docs.github.com/en/pages/getting-started-with-github-pages/using-custom-workflows-with-github-pages) · [站点可见性](https://docs.github.com/en/pages/getting-started-with-github-pages/changing-the-visibility-of-your-github-pages-site) · [Actions 计费](https://docs.github.com/en/actions/concepts/billing-and-usage)

## 私人馆藏的迁移候选

- 使用单独的私有内容仓库构建同一份 `dist/`，部署到 Cloudflare Workers 静态资源，并在 Worker 级启用 Access，只允许指定身份访问。覆盖生产和预览地址。从未登录的浏览器逐一验证 HTML、章节 JSON、搜索索引、媒体和 EPUB 下载的访问限制。确认账号、权限和费用后再迁移真实资料。[Cloudflare Access](https://developers.cloudflare.com/workers/configuration/cloudflare-access/)
- 若读物只需在自己的设备访问，可在常开的自有机器运行静态服务，用 Tailscale Serve 向授权的 tailnet 设备提供 HTTPS。此方案依赖设备在线，并需要管理 tailnet 成员和访问规则。[Tailscale Serve](https://tailscale.com/docs/features/tailscale-serve)

私人托管的验收可先用公开示例。用匿名会话从生产域名、预览域名和备用入口直接请求上述资源，确认应用只返回认证入口或拒绝响应；对 EPUB 额外用 `Range: bytes=0-63` 验证响应。再用允许和未获授权的身份分别检查访问。已经下载的 EPUB 由持有者保管。

切换域名会改变浏览器的存储来源。迁移前从旧站导出个人备份，再在新站导入。

## Markdown 区块与自然译文

中文母版可独立编辑，翻译可保留自然段落和语序。共享 ID 和哈希负责对应关系，段落和字符偏移用于辅助定位。EPUB 沿用相同 Markdown、书籍资料、图注与校验逻辑，并生成适合离线阅读的导航、样式和资源包。为便于阅读器兼容，包内使用 JPEG 或 PNG 图像与原生 MathML。

## 本地个人数据和语音

IndexedDB 可独立演进并保留公开部署下的个人数据。系统 Web Speech API 作为公开部署的默认入口。验证用的私人服务选择可本机运行的 Kokoro，使用同源的按需音频接口。这样可分别维护播放器与生成引擎，模型和语音缓存不进入 Git。[Kokoro 模型](https://huggingface.co/hexgrad/Kokoro-82M)

## 构建期日语读音

Kuromoji.js 和 IPADIC 在构建时处理日语。选择它们便于沿用同一套 Node 构建，词典留在构建机。专名覆盖与资料出处独立于正文。构建产物提供依赖许可证和 IPADIC 来源说明。
