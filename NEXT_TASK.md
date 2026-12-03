# 下一项任务

## 手机阅读排版与多选标签（开发与自动回归已完成）

- 已修复图注长网址、双语网格与窄屏工具栏的横向溢出；阅读页眉下滑隐藏、上滑显示，自动定位保留工具栏。
- 二级标签为直接点击的多选按钮，按“匹配任一”筛选。27本书配置44个二级主题，卡片、目录和正文显示多标签；新增社会文化一级分类。
- 功能提交 `a64f114` 的 [Actions #33](https://github.com/thr1345833940-bot/personal-reading-library/actions/runs/47000589069) 通过17项单元测试、52项交互回归和316项真实全库版式检查。网页继续由 `main` 发布并核对资源，具体运行见[发布记录](https://github.com/thr1345833940-bot/personal-reading-library/actions/workflows/pages.yml)。
- 后续在真实Android Firefox／Chrome与iOS Safari复验原先出错的法国普选文章：确认不能横向拖出空白，下滑收起页眉、轻微上滑显示，切换语种和打开设置后仍可继续使用。真机长按选择、惯性滚动及浏览器地址栏显隐属于尚待实测的部分。

## 已上架文章日译补齐（已完成）

按远端 main 的 7511f07 盘点，现有27本、78章中有24本、74章没有日文，共737个语义区块、约39.6万中文字符。24本已完整补齐；原缺译的74章、737个语义区块均已完成日译，剩余翻译任务为0。中文保持为母版；新建的 ja.md 沿用全部稳定区块 ID，书名、简介、章节名、图片替代文本和图注均补齐日文；来源原文与共享来源 ID 保持不变。所有翻译已登记区块源版本并通过 `pnpm content:check`。

### 已完成

- state-war-itinerant-performers/who-can-move：《谁能继续移动：战争、国家与流动艺人的断裂》，20个区块。
- circus-children/children-on-the-road：《马戏里的孩子：保护、训练、自由与退出权》，17个区块。
- circus-village-japan/moving-village：《帐篷村：1980年代日本的移动马戏生活》，14个区块。
- postwar-japan-former-nobility（7章）：《贵族消失之后：日本旧华族的生活重组》，41个区块。
- living-traditions/how-traditions-grow：《还会自己生长的传统：什么让一种表演艺术真正活着》，14个区块。
- postwar-japan-stabilization（6章）：《稳定的形成：1949—1952年的日本》，41个区块。
- postwar-japan-conservatism/main：《保守社会怎样接受民主化》，17个区块。
- goose-society-and-migration/main：《大雁的社会：家庭、城市、迁徙与跨物种关系》，20个区块。
- postwar-japan-collapse-and-survival（7章）：《崩溃之后：1945—1947年的日本》，49个区块。
- france-popular-front-1920-1938（5章）：《不夺取国家的革命：人民阵线与1936年的法国》，34个区块。
- itinerant-performers-china/lives-and-narratives：《被整理过的人生：中国流动艺人与一种时代叙事》，18个区块。
- railroad-circus-city/city-in-a-day：《每天建一座城市：铁路时代的大马戏》，18个区块。
- france-great-war-republic/main：《祖国、阶级与牺牲：第一次世界大战怎样改变法国》，24个区块。
- france-republic-monarchy/main：《共和国怎样战胜国王，又怎样吸收保守主义》，21个区块。
- france-suffrage-revolution-1848-1871/main：《普选如何改变革命——从二月革命到巴黎公社》，21个区块。
- french-revolutionary-syndicalism/main：《共和国中的革命者：法国工人社会与革命工团主义》，24个区块。
- ghq-inside/main：《在GHQ内部：改革者的理想、工作与分歧》，20个区块。
- ghq-official-view/main：《GHQ眼中的日本：调查、政策与官方自我评价》，25个区块。
- mobile-theatres/three-mobile-worlds：《移动的剧场：马达加斯加、爪哇与加纳的三种表演社会》，20个区块。
- postwar-japan-education-children（8章）：《贫困年代的新学校：战后日本儿童的教育与文化》，69个区块。
- postwar-japan-food（6章）：《从饥饿到饱食：战后日本的粮食与餐桌》，50个区块。
- postwar-japan-land-reform（7章）：《没有内战的土地革命：日本农地改革及其社会冲突》，49个区块。
- postwar-japan-rights-revolution（6章）：《重新分配权利：1947—1949年的日本社会革命》，59个区块。
- postwar-rights-in-practice（7章）：《普通人怎样用上新权利》，52个区块。

24本完整译文共737个区块，版本戳均为 current；pnpm content:check 通过（27本、78章）。全书目审计确认没有缺失日文正文、书名、简介、章节标题、图片替代文本或图注。commit `d5cd89f` 已快进至 main。GitHub Actions #30 的单元测试、生产构建、端到端测试、Pages 部署和发布后章节/图片/EPUB 资源核对均通过。

本任务未生成朗读音频或 EPUB。新增文章仍按现有流程由内容校验和 CI 固定构建后出版；EPUB 按需单独生成。

## 发布流程验收（网页发布已完成）

已完成 `publish` → `main` 的正式上架链路验证：多次纯稿提交留在 `publish`，快进 `main` 后触发 Pages；Actions #30 的构建、部署和线上资源验证全部通过。EPUB 仍由 `Build EPUB` 单独触发；本任务未要求生成 EPUB，因此单本与 all 模式的 EPUBCheck、Release 覆盖更新待独立验收。

## 验收真机与微信读书

从 [开发进度](PROGRESS.md)、`git status --short --branch` 和最新发布记录恢复。公开书籍页已提供 EPUB 入口，构建和校验方法见 [内容规范](content/README.md)。

1. 在 iOS Safari 和 Android Chrome 打开 [海面之下，一束光](https://thr1345833940-bot.github.io/personal-reading-library/#/read/subsea-networks/light-underwater/glass)。分别实际播放中日文，测试从区块及选区起播、暂停恢复、换速、跳段、刷新断点、锁屏和切到后台后跨句推进。记录设备、系统、浏览器和语音。
2. 在可用的微信读书账号和设备导入 [《海底的互联网》书籍页](https://thr1345833940-bot.github.io/personal-reading-library/#/book/subsea-networks) 的中日 EPUB。检查目录、配图、脚注、公式及日文 Ruby。把实际结果和复现条件写入 [已知问题](KNOWN_ISSUES.md)。
3. 用户在 GitHub 配好仅限私有仓库的令牌和同步口令后，可在两台自己的设备上完成首次笔记同步。想同步全部阅读状态时，再按需确认自托管主机和访问方式。[GitHub 笔记同步](GITHUB_SYNC.md) · [个人入口说明](PRIVATE.md)

每个独立节点完成后运行相应测试、记录结果、提交并推送。
