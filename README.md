# 书屿

[打开书屿](https://thr1345833940-bot.github.io/personal-reading-library/) · [GitHub 仓库](https://github.com/thr1345833940-bot/personal-reading-library) · [发布记录](https://github.com/thr1345833940-bot/personal-reading-library/actions/workflows/pages.yml)

书屿是一座面向长篇非虚构读物的中日双语数字图书馆。馆藏涵盖海底通信、城市环境、动物行为、流动艺人，以及法国与战后日本等历史专题，正文配有资料来源与图片说明。

## 阅读

书库可先选择一级分类，再点击二级主题标签多选；选中任意一个主题的书都会显示，点击「全部主题」清除二级筛选。卡片、目录和正文显示各书的多个主题标签。阅读页眉向下滚动时收起，向上滚动时显示；回到章首或使用键盘操作时也会显示。

从书库进入书籍及章节目录。阅读器可切换中文、日语、段落对照、桌面并排和日文附展开译文。选中文字可高亮、记笔记或启动朗读。在「我的标注」可以收藏单条笔记、高亮或书签，再用「只看收藏」筛选。书签、进度、收藏、阅读设置和查词记录保存在当前浏览器的 IndexedDB，可从「我的标注」导出或合并导入完整备份。

公开站使用设备本地中日语音，阅读显示和朗读语言可分别设置。「更多播放选项」可切到上一句或下一句、循环或中日交替。选择「仅收听」显示当前段落的配图与播放控制。私人站可按需启用本机神经语音。设备兼容情况见 [已知问题](KNOWN_ISSUES.md) 与 [私人托管说明](PRIVATE.md)。

公开样例的书籍页可保存离线副本，成功后断网也能重开章节和图文。阅读日文时可以收藏片假名词条，从「我的标注」进入间隔复习或本地词典。词典支持假名、词源拼写和中文释义查找，可从词条跳到书内用例。

从「我的标注」导出待核查、疑问及修订任务，交给研究工具处理。在原站导入回传的 JSON，结论与来源会显示在对应标注中。[研究结果交接](content/EDITORIAL.md#研究结果交接)

给 AI 的编辑批注有独立入口。在正文选区点「给 AI 批注」，记录需要展开、压缩、保留或核查的地方。在「我的标注 → 给 AI 的批注」可管理并导出意见，另可提炼和导出供以后写作使用的长期指引。[编辑批注规范](content/EDITORIAL.md#给-ai-的批注)

## 下载 EPUB

打开书籍页，选择 **中文 EPUB** 或 **日文 EPUB**。每份文件含整本书的目录、正文、配图、图注、脚注和资料来源。日文版在各章齐备后提供，待核对的译文会在相应区块提示。

本地运行 `pnpm content:build` 可从书稿生成 `.generated/public/library/epub/` 下的文件。`pnpm build` 同时把下载放入 `dist/library/epub/`。新书与修订均沿用这套流程。

## 运行与验证

需要 Node.js 24 和 pnpm 11。

```sh
pnpm install --frozen-lockfile
pnpm dev
pnpm test
pnpm build
pnpm exec playwright install chromium webkit
pnpm test:e2e
```

`pnpm dev` 构建内容后启动开发服务器。改动书稿或媒体后运行 `pnpm content:build` 并刷新页面。`pnpm build` 写出 `dist/`。Linux 首次安装浏览器依赖时可用 `pnpm exec playwright install --with-deps chromium webkit`。

`pnpm test:e2e` 依次运行固定测试书的交互回归与 `dist/` 中真实馆藏的版式扫描，因此先运行 `pnpm build`。`pnpm test:layout` 可单独复验全部已上架章节的五种可用阅读模式、手机／平板／桌面的宽度及页眉行为。宽表格、代码和公式在各自内容区域内滚动，图片来源长网址会换行。

## 上架文章

按 [交稿示例](content/README.md#提交稿件) 准备书目 JSON、中文 Markdown、可选日文 Markdown 和图片。需要新标签时可随稿更新 [标签表](content/tags.json)。标签和翻译均沿用已有 ID，便于原文定位和复核。

稿件推送或合入 `main` 后，由 GitHub Actions 校验、构建、发布并核对线上正文和 EPUB。工程回归通过 `pnpm test:e2e` 运行，它会构建独立的 [固定测试书](tests/fixtures/content/books/subsea-networks)。

格式、图注、注音覆盖及引用写法见 [内容规范](content/README.md) 与 [写作研究规范](content/EDITORIAL.md)。

## 部署与权限

书稿、译文、配图、来源和生成的 EPUB 公开发布，读者可直接打开书库和章节。公开站将个人高亮、笔记、编辑批注、长期写作指引、收藏与进度保存在当前浏览器的用户档案内。访客打开同一链接时只能读取公开内容和他们自己的记录。

可从「我的标注」导出完整备份，自行保管或导入其他浏览器。也可将笔记加密后同步到 GitHub 独立私有仓库。需要自托管同步或本机神经语音时，可另用带认证的个人入口。[GitHub 笔记同步](GITHUB_SYNC.md) · [自托管说明](PRIVATE.md)

在专用 GitHub 账号的仓库设置中选择 **Pages → Source → GitHub Actions**。`main` 的内容推送会执行 [发布工作流](.github/workflows/pages.yml)。当前公开仓库使用标准 GitHub 托管 runner。

## 维护入口

[手机 Work 交接](WORK_HANDOFF.md) · [AI 操作说明](AGENTS.md) · [产品](PRODUCT.md) · [架构](ARCHITECTURE.md) · [路线图](ROADMAP.md) · [进度](PROGRESS.md) · [下一项任务](NEXT_TASK.md)
