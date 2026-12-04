# 保存、归集与出版

## 授权与完成边界

“写完直接发布到书屿”“把当前这版发到书屿”等明确指令，授权在约定范围内完成保存、检查、提交和正式上架，无需重复确认。只有保存/草稿/预览授权时不能自行上架。授权不代替事实、使用权限、隐私和完整性检查；不公开未授权的草稿、私人研究记录、标注、批注、长期指引、备份或凭据。公开 Git 的其他分支也不是私人空间。

网页与 EPUB 独立出版；网页上架不表示已生成 EPUB，电子书失败也不能谎称整体出版成功。使用现有连接和账号权限，缺权限尽早提出，不能把凭据写入任何公开内容。

## 分阶段发布

逐篇审查使用 `staging/<book-id>`，已批准批次依次进入 `publish` 和 `main`。以下约定适用于人工或批量发布。

1. 恢复最新 Git 状态和远端，核对同书是否已有稿件及未合并修订。为已授权保存到公开仓库的独立作品使用 `staging/<book-id>` 隔离分支，或恢复同一分支；未获准公开的草稿留在非公开工作区。
2. 每篇保存本书规范化源文件、实际媒体及必要的标签和系列清单变更，提交明确的作品版本。系列关联按 [SERIES](SERIES.md) 校验，临时下载、研究任务和生成产物另行保存。
3. 将已复核稿件归集到长期 `publish` 分支。该分支可累积多篇，不触发正式 Pages 发布；存在分支不表示稿件已就绪。
4. 发布前以最新 `main` 为基线复核差异、授权范围、共享标签及同书冲突。保留他人的并发提交，不强推或整文件覆盖冲突。
5. 一批就绪后合并/快进到 `main`，尽量一次更新触发一次正式网页出版。工程变更与纯稿批次分开审查，不能借归集偷偷带入无关改动。
6. 查看同一应用/内容提交的 Actions 构建、部署和发布后核对，确认实际资源。记录失败阶段和直接恢复方式；提交到 Git 或出现绿色构建步骤都不等于线上验收。

分支名是保存和归集位置，状态以实际内容、版本、Git 差异和检查结果为准。源文件的 `published` 日期也不表示已上线。

共享标签只可自动合并确定无歧义的增补：同 ID、名称、父级一致时去重；别名合并须满足现有唯一性。相同 ID 含义变化、同名不同父级、系列范围分歧或同一段不同改稿需语义处理，不能为消除冲突而覆盖一方。批量工具对无歧义的新增标签与别名执行合并，涉及同书文件、系列次序或标签语义的冲突时停在计划阶段。

## 检查等级与实际命令

运行环境由 [package.json](../package.json) 和工作流固定，目前 Node 24、pnpm 11（CI 24.22.3 / 11.25.0）。优先复用依赖；工程初次安装使用 `pnpm install --frozen-lockfile`。原生 Sharp 环境问题见 [KNOWN_ISSUES](../KNOWN_ISSUES.md#本地开发环境)。

| 变更 | 必要检查 |
| --- | --- |
| 规范和示例文档 | 本地链接/锚点、命令与程序对照、示例结构、冲突与 diff 检查；不为纯文档安装浏览器或反复扫全库页面 |
| 普通正文、翻译、图片、标签 | 已有依赖可运行 `pnpm content:check`；CI 正式构建和发布后正文/资源核对 |
| 工程、解析、数据兼容 | 与改动相关的单元测试及 `pnpm build`；影响阅读器/呈现/出版时按范围执行现有交互与版式回归 |
| EPUB | 独立生成、EPUBCheck、Release 资产及实际下载/目标阅读器验证 |

```sh
pnpm content:check
pnpm test
pnpm build
pnpm dev
```

`content:check` 校验结构、稳定标记、引用、媒体及译文版本，使用与正式构建共用的解析入口，输出含文件/字段/区块的 JSON 行诊断；警告不等于内容质量已复核。`pnpm dev` 先构建内容，后续改稿需重新运行 `pnpm content:build` 并刷新。

工程界面回归前先构建，首次缺浏览器时安装：

```sh
pnpm exec playwright install chromium webkit
pnpm test:e2e
pnpm test:layout
```

Linux 缺系统依赖时安装命令使用 `--with-deps`。`test:e2e` 已含 `test:layout`，通过后无新变化不必再单独重复执行；这里列出后一入口供专项复验。交互测试用固定测试书，版式测试扫描 `dist/` 真实馆藏。

[pages.yml](../.github/workflows/pages.yml) 在 main push、PR 和手动运行时执行。当前 [scope 程序](../scripts/publication-scope.mjs) 把书目、章节 zh/ja/meta、媒体、标签、系列及 EPUB 登记识别为内容变更；工程或不明范围执行完整检查，所有正式运行均构建网页。它还没有文档专用分流。

确认为纯规范文档且已完成相应本地检查时，可按 [GitHub 的提交消息跳过机制](https://docs.github.com/en/actions/how-tos/manage-workflow-runs/skip-workflow-runs) 避免无关网页回归；不得用它掩盖失败检查、绕过分支保护或跳过实际应用/内容出版验证。若采用此方式，明确记录“源仓库已更新，未产生新网页部署”，线上构建 SHA 与文档提交 SHA 不必相同。当前 scope 从上次成功网页发布比较，跳过的文档变化可能让下一次正常出版选择完整检查，这是现有保守行为。需要检查的 PR 若因跳过而保持 Pending，应恢复相应检查，不能谎报通过。

## 网页上线核对与恢复

以 [Pages 运行记录](https://github.com/thr1345833940-bot/personal-reading-library/actions/workflows/pages.yml) 查对应 SHA，核对 build/deploy/verify 三阶段。现有验证程序可独立重跑：

```sh
node scripts/verify-publication.mjs https://thr1345833940-bot.github.io/personal-reading-library/ <实际提交SHA> <书籍ID>
```

占位参数需要替换，最后参数可省略，此时核对目录及第一本样例，并非扫描全库；多本书可逐项传参或作为一个空格分隔参数传入。工程发布另抽查受影响的真实页面深链接。不能仅凭首页 HTTP 200 宣告新书正文及图片已上线。当前无构建清单的独立检查核对目录 revision、章节身份及区块数量，并检查资源是否可访问。正式工作流从构建产物生成验证清单，逐个下载本批线上正文、图像及已登记 EPUB，核对字节大小和 SHA-256。实际书稿内容与图片权利仍需出版审查。

网络、构建、推送或部署失败时保留已经定稿的正文、译文和媒体。先比较远端与本地是否已成功写入，再重试失败的步骤或失败 job，避免重复提交/重复归集。并发前移时重新比较并合并，禁止用旧完整树覆盖新的 main。中断记录保存已完成版本、失败原因及下一步，不要求重新创作。

## 批量稿件命令

在已配置 Git 远端和提交身份的工作区执行。生成的稿件包、计划以及批准摘要放在私有目录。在公开 `staging` 保存需按上方授权范围办理。

```sh
pnpm content:publish list
pnpm content:publish export first-book --base <第一篇改稿基线> --source staging/first-book --out ../editorial/first.json
pnpm content:publish export second-book --base <第二篇改稿基线> --source staging/second-book --out ../editorial/second.json
pnpm content:publish plan ../editorial/first.json ../editorial/second.json --out ../editorial/batch.json
pnpm content:publish apply ../editorial/batch.json --approve <已复核的批准摘要>
pnpm content:publish status ../editorial/batch.json
```

命令中的书籍 ID 和占位值按实际稿件替换。先抓取相关 staging 引用再导出。导出检验基线与源提交之间只有本书资料及相关标签、系列改动。收到稿件包后，可以先对单包生成计划，再用 `import <计划> --approve <摘要>` 导入本地 staging。原远端分支及本地已有独立修订仍可继续审查。

计划列出每份稿件摘要、声明的源 SHA 及是否能在当前 Git 中核证、预计的 main/publish 和文件前后摘要。工具在隔离工作树验证全部候选馆藏。重编译产物、私有笔记和其他书目的差异不属于一个书稿包。确认最终范围后，`apply` 先更新 publish，再对同一候选提交执行一次带预期 SHA 的 main 快进。重复执行识别已经记录的提交。

`status --git-only` 在没有 GitHub CLI 登录时核对是否已推送。已登录时，`status` 还关联合适的构建、部署和线上验收任务。故障处理如下：

| 状态 | 恢复 |
| --- | --- |
| 只更新了 publish，main 未变 | 在同一计划上执行 `retry <计划> --approve <摘要>`，继续原批次。 |
| main 前移，原批次仍在 publish | 用原稿件包重新 `plan ... --resume <原计划> --out <新计划>`。复核新差异和批准摘要，再应用新计划。 |
| 尚未出现 Actions 运行 | 确认目标 SHA 与 main 一致，用 `retry` 触发该版本的 Pages。 |
| 构建、部署或线上验收失败 | `retry` 重试同一运行的失败任务。源稿与已推送的提交保留。main 前移后复核更新的版本和任务。 |
| 待发分支含其他批次 | 恢复那个批次的计划，或人工整理现有待发内容。 |

流程在收到明确发布授权后才能实际推送。只有计划文件时，还可以核对本地候选树。另一个会话从同一工作区恢复时使用原计划，若本地候选提交从未推送且不可取得，则用原稿件包重新规划。

## EPUB 独立出版

```sh
pnpm content:epub subsea-networks
gh workflow run epub.yml --ref main -f book=subsea-networks
```

本地输出位于 `.generated-epub/public/library/epub/`，版本与字节摘要在旁边的 `editions.json`。可用固定版本的 EPUBCheck 运行 `java -jar /path/to/epubcheck.jar --failonwarnings /path/to/book.epub`。

正式发布可用 [Build EPUB](../.github/workflows/epub.yml) 手动选择书籍 ID 或 `all`。也可在 GitHub 创建指向已确认 main 提交的请求分支 `epub-request/<book-id>/<main 前 12 位 SHA>`。请求分支只承载这次发布授权及版本，输入 `all` 仅可通过手动工作流。中文始终生成，日文须有完整正文。

工作流逐册通过 EPUBCheck 5.4.0 后上传带版本名的资源到 [EPUB Release](https://github.com/thr1345833940-bot/personal-reading-library/releases/tag/epub-latest)。再次下载确认断点续跑、已存在和新上传的产物的字节一致后，登记到 `content/epub-releases.json`。登记包含书稿与渲染版本摘要、源提交、各语言资源名、大小与 SHA-256。之后由 Pages 构建目录入口。相同版本保留原有已验证下载，主线前移且版本尚未登记时重新从最新 main 发布。部分上传的资源会在重试被核验再复用。

书目只列出与当前正文和媒体版本匹配的电子书。正文或排版版本前移时，旧版本仍可在 Release 查找。网页构建不生成 EPUB。目标阅读器的实机导入和朗读需单独验证。
