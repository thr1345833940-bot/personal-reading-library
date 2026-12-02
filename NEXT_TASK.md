# 下一项任务

## 已上架文章日译补齐

按远端 main 的 7511f07 盘点，现有27本、78章中有24本、74章没有日文，共737个语义区块、约39.6万中文字符。目前19本已完整补齐；另在《贫困年代的新学校：战后日本儿童的教育与文化》中完成7章。累计已译47章、520个区块；尚余5本的27章、217个区块。中文继续作为母版；给每个缺译章节补建 ja.md，沿用全部稳定区块 ID。同步补齐书名、书籍简介、章节名、图片替代文本和图注中的日文；来源原文与共享来源 ID 保持不变。完成后运行区块翻译版本登记和 pnpm content:check。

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

### 正在处理

- postwar-japan-education-children/childrens-reading：《教科书以外：儿童杂志、漫画、广播与报纸》，11个区块。该书书名、简介、8章标题及8组配图说明已加入日文。
- postwar-japan-education-children/return-to-school：《从废墟重返教室》，6个区块。
- postwar-japan-education-children/nine-year-school：《九年义务教育与一座装不下学生的学校》，7个区块。
- postwar-japan-education-children/new-classroom：《新教室怎样讲课：社会科、自由研究与儿童自治》，10个区块。
- postwar-japan-education-children/school-and-home：《午饭、取暖、家庭劳动：学校生活的物质条件》，9个区块。
- postwar-japan-education-children/yamabiko-school：《山びこ学校：农村孩子把生活写成书》，9个区块。
- postwar-japan-education-children/paths-and-differences：《并不相同的青春：女学生、夜校、棒球与旧制高校》，10个区块。

19本完整译文及当前七章的520个区块，版本戳均为 current；pnpm content:check 通过（27本、78章）。目前内容在 work/japanese-backfill 分支完成校验，工作副本与 publish 按检查点同步；main 仍为基线 7511f07，正式站点未更新。剩余译文全部完成后统一更新 main。

### 剩余5本、27章、217个区块

- postwar-japan-education-children（余1章，共8章）
- postwar-japan-food（6章）
- postwar-japan-land-reform（7章）
- postwar-japan-rights-revolution（6章）
- postwar-rights-in-practice（7章）

全部完成后，把 publish 快进到当时最新的 main，一次性触发正式网页构建与部署；核对 Actions、线上目录、日文正文和配图。EPUB 继续按需单独触发，不生成朗读音频。

## 发布流程验收
## 发布流程验收

完成 `publish` → `main` 的首批正式上架：在 `publish` 连续提交至少两次纯稿变更，确认不会触发 Pages；准备完成后一次性更新 `main`，核对只进行一轮正式网页构建、部署与线上正文/图片验证。随后手动运行一次 `Build EPUB`，分别验证单本选择和 `all` 的 EPUBCheck、`epub-latest` Release 覆盖更新，以及首次生成后书籍页出现持久下载入口。

## 验收真机与微信读书

从 [开发进度](PROGRESS.md)、`git status --short --branch` 和最新发布记录恢复。公开书籍页已提供 EPUB 入口，构建和校验方法见 [内容规范](content/README.md)。

1. 在 iOS Safari 和 Android Chrome 打开 [海面之下，一束光](https://thr1345833940-bot.github.io/personal-reading-library/#/read/subsea-networks/light-underwater/glass)。分别实际播放中日文，测试从区块及选区起播、暂停恢复、换速、跳段、刷新断点、锁屏和切到后台后跨句推进。记录设备、系统、浏览器和语音。
2. 在可用的微信读书账号和设备导入 [《海底的互联网》书籍页](https://thr1345833940-bot.github.io/personal-reading-library/#/book/subsea-networks) 的中日 EPUB。检查目录、配图、脚注、公式及日文 Ruby。把实际结果和复现条件写入 [已知问题](KNOWN_ISSUES.md)。
3. 用户在 GitHub 配好仅限私有仓库的令牌和同步口令后，可在两台自己的设备上完成首次笔记同步。想同步全部阅读状态时，再按需确认自托管主机和访问方式。[GitHub 笔记同步](GITHUB_SYNC.md) · [个人入口说明](PRIVATE.md)

每个独立节点完成后运行相应测试、记录结果、提交并推送。
