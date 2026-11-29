# 下一项任务

## 补齐真机朗读与电子书导入

从 [开发进度](PROGRESS.md)、`git status --short --branch` 和最新发布记录恢复。公开书籍页已提供 EPUB 入口，构建和校验方法见 [内容规范](content/README.md)。

1. 在 iOS Safari 和 Android Chrome 打开 [海面之下，一束光](https://thr1345833940-bot.github.io/personal-reading-library/#/read/subsea-networks/light-underwater/glass)。分别实际播放中日文，测试从区块及选区起播、暂停恢复、换速、跳段和刷新断点。记录系统、浏览器和语音。
2. 在可用的微信读书账号和设备导入 [《海底的互联网》书籍页](https://thr1345833940-bot.github.io/personal-reading-library/#/book/subsea-networks) 的中日 EPUB。检查目录、配图、脚注、公式及日文 Ruby。把实际结果和复现条件写入 [已知问题](KNOWN_ISSUES.md)。
3. 若仍无法接入设备，推进增量翻译。复用构建器的区块状态，生成可交给 AI 的待翻译与待复核清单，包含书籍、章节、区块 ID、中文原文及源哈希。验证改动一处母版只提取对应区块。
4. 确认私人托管方式后，先用公开样例从各入口验收认证，再迁移正文和导入个人备份。具体验证范围见 [部署决策](DECISIONS.md)。

每个独立节点完成后运行相应测试、记录结果、提交并推送。
