# 书屿续作交接

[公开源码仓库](https://github.com/thr1345833940-bot/personal-reading-library) · [线上书屿](https://thr1345833940-bot.github.io/personal-reading-library/) · [发布工作流](https://github.com/thr1345833940-bot/personal-reading-library/actions/workflows/pages.yml)

## 粘贴给 Work

```text
请接手开发「书屿」，一个中日双语的长篇非虚构数字图书馆。
公开源码仓库 https://github.com/thr1345833940-bot/personal-reading-library ，默认分支 main。
线上站点 https://thr1345833940-bot.github.io/personal-reading-library/ 。

从 origin/main 获取最新代码。先看 Git 状态与最近提交，然后读仓库根目录的 WORK_HANDOFF.md、AGENTS.md、PROGRESS.md 和 NEXT_TASK.md。需要设计细节时再按交接文档链接查阅对应文件。以我这次给出的任务为先。若只说“继续”，从 NEXT_TASK.md 或交接文档的开发候选中选一项现在可执行的工作。

沿用已有的内容规范、阅读体验和部署方式。中文 Markdown 是母版，日文共享稳定的语义区块 ID。正文、译文和配图公开，个人笔记、编辑批注、长期写作指引、备份和凭据留在公开仓库及构建产物之外。处理个人数据时使用合成测试记录，真实个人数据只处理我明确提供并授权的部分。

请实际完成改动和测试，更新项目进度与下一项任务，再提交并推送。核对本次提交的 GitHub Actions 和线上可验证的结果。使用当前会话已授权的 GitHub 权限。认证、凭据、费用和真实个人数据涉及用户决定。

如果当前环境提供 Shell，使用 WORK_HANDOFF.md 内的命令。如果使用 GitHub 连接器，先确认可读写范围，再做可执行的仓库操作。说明本次实测的项目和仍受环境限制的项目。
```

## 已定稿的设计

- **产品和排版**采用面向手机、平板与桌面的静态图书馆。长篇正文优先，系统提供中日单语、段落对照、桌面双栏及日文附展开中文，切换保留语义阅读位置。阅读器支持主题和排版调整、图注、脚注、表格、公式与跨文路径。[产品](PRODUCT.md) · [架构](ARCHITECTURE.md)
- **书稿和翻译**维护在 `content/books/`。每本书用 `book.json` 登记书目、章节、图片和资料。正文为 `chapters/<chapter-id>/zh.md` 及可选的 `ja.md`，区块以 `<!-- block: stable-id -->` 标记。修订保留原有书籍、章节和区块 ID。日译可按日文习惯重排句段。以中文区块哈希识别过时译文，回填前校验中日两套版本。图片、引用、振假名覆盖和词义按内容规范维护。[内容规范](content/README.md) · [写作研究规范](content/EDITORIAL.md)
- **内容构建与发布**使用 React、TypeScript、Vite。构建从书稿生成书库、章节 JSON、全文索引、优化图片和单语 EPUB。生成目录 `.generated/` 与 `dist/` 由工具重建。GitHub Actions 在推送到 `main` 后运行测试、EPUBCheck 校验及 Pages 发布。[部署决策](DECISIONS.md) · [工作流文件](.github/workflows/pages.yml)
- **个人阅读数据**默认保存在当前浏览器的 IndexedDB。高亮和笔记同时记录稳定锚点、选区引用、前后文及正文版本。正文修订后尝试重新定位，无法定位的记录仍可查看。「我的标注」支持按条收藏和筛选。个人数据支持完整导出和合并导入。[数据架构](ARCHITECTURE.md#阅读器与个人数据)
- **编辑反馈**独立于个人阅读笔记。正文选区可标记「需要展开」「语言啰嗦」「写得好，值得保留」「疑似有误」。批注可定位原文、分别导出和标记已处理。用户明确保存的写作规则可作为独立的长期指引使用。各次写作、朗读稿与播客以题目、材料、证据及叙事需要决定篇幅。可分批完成，合并时统一衔接并清理重复。[编辑批注规范](content/EDITORIAL.md#给-ai-的批注)
- **公开与私人同步**公开发布书稿、译文、配图、来源及 EPUB。公开站的普通保存只写本地。可选的 GitHub 笔记同步由用户手动触发，浏览器用同步口令加密后，将笔记、标注、批注和指引写入独立的私有仓库。令牌限定该库，刷新结束当前凭据会话。按记录合并，Git 文件 SHA 冲突会重读并重试。完整个人状态与本机 Kokoro 神经语音另有可选的认证个人入口。[GitHub 同步](GITHUB_SYNC.md) · [自托管](PRIVATE.md)

## 交接时的已发布进度

2026 年 12 月 1 日核对时，功能基线为 `6e74ff2`。继续开发时查看实际的 `origin/main`。

| 模块 | 已交付 |
| --- | --- |
| 书库和阅读器 | 3 本书、4 章、17 个中日共享语义区块。可搜索正文、管理阅读状态和收藏书籍。支持目录、进度、跨文延伸、多步返回和章节反向链接 |
| 日语学习 | 构建期振假名、书内片假名词源和释义、本地词典检索、查词历史和间隔复习 |
| 标注和研究 | 高亮、分类笔记、书签、导入导出、研究任务交接与版本校验回填、独立编辑批注和长期指引 |
| 翻译、电子书和离线 | 区块级增量翻译清单和校验回填，6 份中日单语 EPUB，按本保存目录、正文和图片供离线阅读 |
| 语音与同步 | 公开站本地系统中日语音、跳句、循环、交替及配图收听。可选自托管 Kokoro。已上线加密 GitHub 笔记同步 |

已确认功能基线的 Actions 构建和 Pages 部署通过，线上首页及章节数据返回 HTTP 200。该版本通过 14 项单元测试、44 项端到端测试及 6 份 EPUB 校验。浏览器测试覆盖桌面 Chromium、Pixel 7 尺寸 Chromium、iPhone 14 尺寸 WebKit 和 iPad Mini 尺寸 WebKit。GitHub 私有仓库读写和版本冲突用合成数据验证。[开发进度](PROGRESS.md) · [基线发布记录](https://github.com/thr1345833940-bot/personal-reading-library/actions/runs/46275035402)

### 按需继续

- **要真实设备或账号**的项目包括 iOS Safari 和 Android Chrome 的真实声音、锁屏、后台连续朗读，微信读书导入，以及用户启用私有仓库同步后的两台设备验收。记录真机型号、系统和应用版本。[下一项任务](NEXT_TASK.md)
- **已有使用限制**包括选区限同一语义区块与语种，本地词典主要覆盖样书，全文搜索及 EPUB 下载需联网。研究和译文现通过文件交接，由用户决定给 AI 哪些资料。[已知问题](KNOWN_ISSUES.md)
- **无额外设备也可做的开发**依用户本次需求选择。后续候选与验收条件见 [下一项任务](NEXT_TASK.md#无真机时可继续)。

## 有 Shell 时的命令

首次获取代码。从现有检出恢复时，直接进入已有项目目录，先查状态。

```sh
git clone https://github.com/thr1345833940-bot/personal-reading-library.git
cd personal-reading-library
git status --short --branch
git log -6 --oneline
git fetch origin
git log -1 --oneline origin/main
```

确认在干净的 `main` 上时，用 `git pull --ff-only origin main` 更新。已有改动或其他分支时先查看差异及前次进度，接着处理。

### 安装、验证与预览

用 Node.js 24，CI 固定为 `24.22.3`。仓库固定 pnpm `11.25.0`。先用 `node --version` 和 `pnpm --version` 检查已装版本。缺少 pnpm 时可用 `npm install --global pnpm@11.25.0`。macOS 上加载 Sharp 若报原生模块签名错误，使用官方独立安装的 Node 24。[环境限制](KNOWN_ISSUES.md#本地开发环境)

```sh
pnpm install --frozen-lockfile
pnpm test
pnpm build
pnpm exec playwright install chromium webkit
pnpm test:e2e
```

Linux 首次缺少系统浏览器依赖时，用 `pnpm exec playwright install --with-deps chromium webkit`。本地预览可用 `pnpm dev`，或在构建后单独运行 `pnpm preview --port 4180 --base /personal-reading-library/`。

若 Shell 拒绝 `tsx` 的 IPC 监听并报告 `EPERM`，可用 `node --import tsx --test tests/*.test.ts` 执行单元测试。生产构建依次运行 `node --import tsx scripts/content.ts build`、`pnpm exec tsc --noEmit` 和 `pnpm exec vite build`。

### 改书稿或处理翻译

新增或更新书稿后执行 `pnpm content:build`。以下为示例章节的翻译命令。回填前按内容规范生成并复核修订 JSON。

```sh
pnpm content:translations subsea-networks/light-underwater
pnpm --silent content:translation-queue subsea-networks/light-underwater > /tmp/shuyu-ja-queue.json
pnpm content:apply-translations /tmp/shuyu-ja-revisions.json
pnpm build
```

### 提交并核对发布

逐项查看改动，用 `git add` 暂存本次修改的文件。下面的命令用于直接在 `main` 提交。使用开发分支时推送该分支，合入 `main` 后核对发布。若使用 GitHub CLI，可用 `gh api user --jq .login` 核对专用账号为 `thr1345833940-bot`。

```sh
git diff --cached --check
git commit -m "Describe the tested change"
git push origin main
gh run list --workflow pages.yml --commit "$(git rev-parse HEAD)" --limit 1
```

等待该提交的运行完成。没有 `gh` 时可从 [Actions 页面](https://github.com/thr1345833940-bot/personal-reading-library/actions/workflows/pages.yml) 按提交核对。成功后打开 [线上章节](https://thr1345833940-bot.github.io/personal-reading-library/#/read/subsea-networks/light-underwater/glass)，检查本次改动能否实际使用。
