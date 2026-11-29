# 下一项任务

## 验收真机、微信读书与正式私人入口

从 [开发进度](PROGRESS.md)、`git status --short --branch` 和最新发布记录恢复。公开书籍页已提供 EPUB 入口，构建和校验方法见 [内容规范](content/README.md)。

1. 在 iOS Safari 和 Android Chrome 打开 [海面之下，一束光](https://thr1345833940-bot.github.io/personal-reading-library/#/read/subsea-networks/light-underwater/glass)。分别实际播放中日文，测试从区块及选区起播、暂停恢复、换速、跳段、刷新断点、锁屏和切到后台后跨句推进。记录设备、系统、浏览器和语音。
2. 在可用的微信读书账号和设备导入 [《海底的互联网》书籍页](https://thr1345833940-bot.github.io/personal-reading-library/#/book/subsea-networks) 的中日 EPUB。检查目录、配图、脚注、公式及日文 Ruby。把实际结果和复现条件写入 [已知问题](KNOWN_ISSUES.md)。
3. 确认常开私人主机和访问方式后，用公开样例检查无权限及有权限的设备、直链、HTTPS 和双向同步。验证成功后才迁移用户选择的正文和个人备份。[私人托管说明](PRIVATE.md) · [部署决策](DECISIONS.md)

每个独立节点完成后运行相应测试、记录结果、提交并推送。
