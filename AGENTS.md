# 书屿项目操作规范

## 续作

查看 `git status --short --branch`、当前提交和远程状态，再读 [开发进度](PROGRESS.md) 与 [下一项任务](NEXT_TASK.md)。从最近通过验证的节点继续。目标与状态写入进度，在各独立节点完成相关检查、更新记录、提交和推送。失败和未完成工作写清分支、重现方式及待处理事项。

## 内容操作

按 [内容规范](content/README.md) 新增书、修改正文、登记配图、翻译及维护语义区块 ID。用 [写作研究规范](content/EDITORIAL.md) 校对长篇非虚构内容。中文为母版，日语按区块保持对应。核对译文后才登记该区块的中文版本。预览时重建 `.generated/`，无需为每篇书稿编写程序。

处理用户导出的标注任务时，沿用任务编号和导出的更新时间，按 [研究结果交接](content/EDITORIAL.md#研究结果交接) 交付可回填的 JSON。私人标注及其研究文件保存在仓库之外。

开始写作或修订前，检查用户提供的长期写作指引，或本地项目根目录下用户保存的 `shuyu-writing-guidance.json`（已被 Git 忽略）。按 [给 AI 的批注](content/EDITORIAL.md#给-ai-的批注) 处理选区反馈。单次批注只用于对应书稿。跨项目保存或共享写作指引时使用用户授权的范围。

## 检查与发布

- 使用 Node 24 和 pnpm 11，运行 `pnpm install --frozen-lockfile`。
- 运行 `pnpm test`、`pnpm build`。涉及界面及内容发布的改动也执行 `pnpm test:e2e`，首次执行需要安装 Playwright 的 Chromium 和 WebKit。EPUB 生成在 `pnpm content:build` 内完成，发布工作流用 EPUBCheck 校验文件。
- `main` 会经 [GitHub Actions](.github/workflows/pages.yml) 自动部署。推送后查最新工作流和实际站点，直接打开至少一个章节深链接。
- 在 GitHub 发布正文、译文、图片、图注、资料来源和生成的 EPUB。个人笔记、高亮、书签、编辑批注、写作指引、个人备份和凭据留在公开仓库及发布目录之外。仅使用已确认的专用账号操作此仓库。
- GitHub 笔记同步由读者主动选择，仅向独立私有仓库提交端侧加密的数据。同步测试使用合成笔记和测试凭据。[GitHub 笔记同步](GITHUB_SYNC.md)

[产品](PRODUCT.md) · [架构](ARCHITECTURE.md) · [路线图](ROADMAP.md) · [决策](DECISIONS.md) · [已知问题](KNOWN_ISSUES.md)
