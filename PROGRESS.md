# 开发进度

## 第一阶段已发布

- [公开示例站](https://thr1345833940-bot.github.io/personal-reading-library/) · [GitHub 仓库](https://github.com/thr1345833940-bot/personal-reading-library)
- `7711455` 建立可复现的内容管线及首批中日文示例。
- `7fa1a0d` 交付阅读器、本地个人数据、验证和自动发布。首次 GitHub Actions 的构建与部署均成功。[发布记录](https://github.com/thr1345833940-bot/personal-reading-library/actions/runs/46258024694)
- 站点包含 3 本书、4 章、17 个语义区块及完整中日文。自动目录、全文索引、语义锚点、翻译版本、注音和图片随内容提交构建。
- P0 已上线，并交付 P1 的高亮、分类笔记、书签、备份、日语查询、全文搜索、保持语义位置和基础动态朗读。

## 验收记录

| 检查 | 实际结果 |
| --- | --- |
| 生产构建 | 本地和 GitHub Actions 通过 |
| 单元测试 | 7 项通过 |
| 浏览器端到端 | 20 项通过。覆盖 Chromium 桌面、Pixel 7 尺寸 Chromium、iPhone 14 尺寸 WebKit、iPad Mini 尺寸 WebKit |
| 书稿增量 | 临时 checkout 新增一本书后自动加入目录和搜索。修改一个中文区块只把对应日译区块标为过时 |
| 公开站复验 | 无登录访问首页、章节 JSON、搜索、词库、图片和许可文件，均返回 HTTP 200。用桌面 Chromium 和 iPhone 尺寸 WebKit 打开章节深链接，确认日文 Ruby 和宽度布局 |
| 原生语音 | macOS 上的桌面及手机尺寸 Chromium 中，中日语音出现实际开始和结束事件，暂停后可继续。手机尺寸 WebKit 的原生引擎报告在播放，中日均可暂停与恢复。iOS、Android 真机尚待验收 |

浏览器端到端测试覆盖搜索着陆、收藏、目录、进度恢复、语言切换、注音与词源、图片与公式、跨文返回、高亮、笔记编辑、书签、备份恢复及播放器交互。后续边界见 [已知问题](KNOWN_ISSUES.md)。
