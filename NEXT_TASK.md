# 下一项任务

## 补齐真机朗读与电子书导入

从 [开发进度](PROGRESS.md)、`git status --short --branch` 和最新发布记录恢复。公开书籍页已提供 EPUB 入口，构建和校验方法见 [内容规范](content/README.md)。

1. 在 iOS Safari 和 Android Chrome 打开 [海面之下，一束光](https://thr1345833940-bot.github.io/personal-reading-library/#/read/subsea-networks/light-underwater/glass)。分别实际播放中日文，测试从区块及选区起播、暂停恢复、换速、跳段和刷新断点。记录系统、浏览器和语音。
2. 在可用的微信读书账号和设备导入 [《海底的互联网》书籍页](https://thr1345833940-bot.github.io/personal-reading-library/#/book/subsea-networks) 的中日 EPUB。检查目录、配图、脚注、公式及日文 Ruby。把实际结果和复现条件写入 [已知问题](KNOWN_ISSUES.md)。
3. 完善播放器并独立复验两个引擎。系统语音覆盖句段推进、循环与中日交替。本机 Kokoro 用于验证按需音频、预读缓存、播放时钟和媒体会话。
4. 确认常开私人主机和私人访问方式，先用公开样例从各入口验收认证，再迁移正文和导入个人备份。具体验证范围见 [部署决策](DECISIONS.md)。

每个独立节点完成后运行相应测试、记录结果、提交并推送。
