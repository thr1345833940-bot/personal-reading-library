# 下一项任务

## 首篇正式稿上架

用已经确认可公开的图文稿走 [交稿流程](content/README.md#提交稿件)。为需要的标签填写稳定 ID 与父级，同时提交稿件目录和标签表。核对 CI 选择纯稿检查、发布清单出现新书目、章节和 EPUB 可用，以及同一篇能从对应一级标签找到。分别记录成稿、出版和等待授权的时间。

## 验收真机与微信读书

从 [开发进度](PROGRESS.md)、`git status --short --branch` 和最新发布记录恢复。公开书籍页已提供 EPUB 入口，构建和校验方法见 [内容规范](content/README.md)。

1. 在 iOS Safari 和 Android Chrome 打开 [海面之下，一束光](https://thr1345833940-bot.github.io/personal-reading-library/#/read/subsea-networks/light-underwater/glass)。分别实际播放中日文，测试从区块及选区起播、暂停恢复、换速、跳段、刷新断点、锁屏和切到后台后跨句推进。记录设备、系统、浏览器和语音。
2. 在可用的微信读书账号和设备导入 [《海底的互联网》书籍页](https://thr1345833940-bot.github.io/personal-reading-library/#/book/subsea-networks) 的中日 EPUB。检查目录、配图、脚注、公式及日文 Ruby。把实际结果和复现条件写入 [已知问题](KNOWN_ISSUES.md)。
3. 用户在 GitHub 配好仅限私有仓库的令牌和同步口令后，可在两台自己的设备上完成首次笔记同步。想同步全部阅读状态时，再按需确认自托管主机和访问方式。[GitHub 笔记同步](GITHUB_SYNC.md) · [个人入口说明](PRIVATE.md)

## 无真机时可继续

为已保存的离线书提供中日文正文搜索。沿用本地章节缓存及稳定区块 ID。用浏览器测试覆盖断网搜索、语义区块跳转、移除离线副本后清除对应结果和联网时的全库搜索。

每个独立节点完成后运行相应测试、记录结果、提交并推送。
