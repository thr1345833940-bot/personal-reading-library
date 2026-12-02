# 书屿项目操作规范

## 续作

查看 `git status --short --branch`、当前提交和远程状态，再读 [开发进度](PROGRESS.md) 与 [下一项任务](NEXT_TASK.md)。从最近通过验证的节点继续。目标与状态写入进度，在各独立节点完成相关检查、更新记录、提交和推送。失败和未完成工作写清分支、重现方式及待处理事项。

## 内容操作

按 [内容规范](content/README.md) 提交 Markdown、书目 JSON 和配图。中文为母版，日语沿用语义区块 ID。内容作者负责定稿、图注、出处和标签选择。书屿的构建器负责版式、注音、朗读文本、索引和 EPUB。按 [写作研究规范](content/EDITORIAL.md) 复核非虚构内容，译文核对后由发布端登记对应的中文版本。

处理用户导出的标注任务时，沿用任务编号和导出的更新时间，按 [研究结果交接](content/EDITORIAL.md#研究结果交接) 交付可回填的 JSON。私人标注及其研究文件保存在仓库之外。

开始写作或修订前，检查用户提供的长期写作指引，或本地项目根目录下用户保存的 `shuyu-writing-guidance.json`（已被 Git 忽略）。按 [给 AI 的批注](content/EDITORIAL.md#给-ai-的批注) 处理选区反馈。单次批注只用于对应书稿。跨项目保存或共享写作指引时使用用户授权的范围。

## 检查与发布

- 待发布内容先提交到长期 `publish` 分支。该分支允许连续积累多篇书稿，不触发正式 Pages 出版。准备上架一批内容时，从最新 `main` 处理共享标签等冲突，并将 `publish` 合并或快进到 `main`；`main` 的一次更新对应一次正式网页发布。
- 普通网页上架只提交稿件目录及需要修改的 `content/tags.json`。由 CI 执行内容校验、生产网页构建、部署及上线正文和图片核对。发布端已有 Node 依赖时可用 `pnpm content:check` 提前校验。解析失败时按报告的文件、区块和修正要求处理。网站开发依赖、网站预览、截图和全站浏览器回归用于工程改动。
- 工程改动使用 Node 24 和 pnpm 11，运行 `pnpm install --frozen-lockfile`、`pnpm test` 和 `pnpm build`。影响阅读器、解析或出版的改动也执行 `pnpm test:e2e`，它会用独立的固定测试书构建测试站。首次执行需要 Playwright 的 Chromium 和 WebKit。
- `main` 由 [GitHub Actions](.github/workflows/pages.yml) 出版。发布完成以同一提交的部署及线上核对均成功为准。工程发布另外抽查至少一个章节深链接。EPUB 不随网页自动生成；需要电子书时手动运行 [EPUB 工作流](.github/workflows/epub.yml)，选择一本或 `all`，通过 EPUBCheck 后更新持久 Release 资产。需要 GitHub 授权时优先沿用专用账号的 CLI 设备码流程。
- 在 GitHub 发布正文、译文、图片、图注、资料来源和生成的 EPUB。个人笔记、高亮、书签、编辑批注、写作指引、个人备份和凭据留在公开仓库及发布目录之外。仅使用已确认的专用账号操作此仓库。
- GitHub 笔记同步由读者主动选择，仅向独立私有仓库提交端侧加密的数据。同步测试使用合成笔记和测试凭据。[GitHub 笔记同步](GITHUB_SYNC.md)

[产品](PRODUCT.md) · [架构](ARCHITECTURE.md) · [路线图](ROADMAP.md) · [决策](DECISIONS.md) · [已知问题](KNOWN_ISSUES.md)
