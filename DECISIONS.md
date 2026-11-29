# 重要决策

## 公开书库使用 GitHub Pages

选择 React、TypeScript、Vite 与相对资源路径的静态产物。Git 管理正文、译文、来源和媒体母版。GitHub Pages 公开提供书库、阅读器和导出内容。个人笔记、编辑批注、长期写作指引及阅读记录保存在浏览器当前用户档案中。

[GitHub Pages 工作流](https://docs.github.com/en/pages/getting-started-with-github-pages/using-custom-workflows-with-github-pages) · [站点可见性](https://docs.github.com/en/pages/getting-started-with-github-pages/changing-the-visibility-of-your-github-pages-site) · [Actions 计费](https://docs.github.com/en/actions/concepts/billing-and-usage)

## 个人数据的可选同步

个人记录可通过本地导出和导入迁移。需要跨设备同步笔记时，公开站可主动将加密的快照写入独立的 GitHub 私有仓库。客户端只使用仓库单独授权的细粒度令牌。选择 GitHub 文件提交接口，是为了沿用现有 Git 服务并保留加密历史，无需自建常开主机。[GitHub 笔记同步](GITHUB_SYNC.md)

需要同步其余阅读记录或本机神经语音时，也可选择自己的主机，使用带认证的个人入口和独立数据库。[个人入口说明](PRIVATE.md)

验收时先用测试记录。确认匿名访客能访问公开正文及媒体，同一公开链接在独立浏览器中无法读取来源浏览器的个人数据。可选个人入口启用前，确认未认证的会话无法直接读写同步接口。

## Markdown 区块与自然译文

中文母版可独立编辑，翻译可保留自然段落和语序。共享 ID 和哈希负责对应关系，段落和字符偏移用于辅助定位。EPUB 沿用相同 Markdown、书籍资料、图注与校验逻辑，并生成适合离线阅读的导航、样式和资源包。为便于阅读器兼容，包内使用 JPEG 或 PNG 图像与原生 MathML。

## 本地个人数据和语音

IndexedDB 可独立演进并保留公开部署下的个人数据。系统 Web Speech API 作为公开部署的默认入口。验证用的私人服务选择可本机运行的 Kokoro，使用同源的按需音频接口。这样可分别维护播放器与生成引擎，模型和语音缓存不进入 Git。[Kokoro 模型](https://huggingface.co/hexgrad/Kokoro-82M)

## 构建期日语读音

Kuromoji.js 和 IPADIC 在构建时处理日语。选择它们便于沿用同一套 Node 构建，词典留在构建机。专名覆盖与资料出处独立于正文。构建产物提供依赖许可证和 IPADIC 来源说明。
