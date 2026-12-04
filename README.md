# 书屿

[打开书屿](https://thr1345833940-bot.github.io/personal-reading-library/) · [GitHub 仓库](https://github.com/thr1345833940-bot/personal-reading-library) · [发布记录](https://github.com/thr1345833940-bot/personal-reading-library/actions/workflows/pages.yml)

书屿是一座面向长篇非虚构的中日双语数字图书馆，涵盖科学、基础设施、社会文化与历史专题。正文、译文、图片和资料来源由同一套内容母版管理，网页与 EPUB 独立出版。

## 阅读

书库支持一级分类和可点击的二级多选主题，选中任意主题即可匹配。卡片、目录和正文显示一本书的多个主题标签。阅读页眉向下滚动时收起，向上滚动时显示；返回章首、自动定位和键盘操作保留必要控制。

阅读器提供中日单语、段落对照、桌面并排和日文附展开译文，切换时尽量保持语义位置。已登记的系列可查看独立目录、当前篇号和上下篇。可选中文字高亮、记笔记或朗读，从“我的标注”管理收藏、书签、研究任务和编辑批注。日文支持振假名、片假名查询、词汇收藏与复习。

公开站使用设备的中日语音，支持跳句、循环、交替和“仅收听”配图；私人站可启用本机神经语音。已保存离线副本可离线读取图文及搜索其中正文。设备语音、后台播放和 EPUB 目标应用的实际限制见 [已知问题](KNOWN_ISSUES.md)。

## EPUB 与个人数据

EPUB 按需独立生成并发布到持久 Release；某书成功出版后，书籍页才提供相应下载入口。日文版需正文齐备，版本待复核状态会保留提示。网页构建不会自动生成或更新电子书。[EPUB 出版](content/PUBLISHING.md#epub-独立出版)

进度、标注、收藏、设置、查词、批注和长期写作指引保存在当前浏览器，可导出备份、合并导入。普通访客只能看到公开作品及自己的记录。可选 [GitHub 加密笔记同步](GITHUB_SYNC.md) 使用独立私有仓库；[认证个人托管](PRIVATE.md) 提供另一种同步和本机语音方式。

## 内容生产与开发

创作者从 [内容入口](content/README.md) 开始。使用 [作者稿编译器](content/AUTHORING.md#编辑端命令) 从极简 Markdown 生成可检查的候选书稿。系列接入方式见 [系列规范](content/SERIES.md)。

环境、运行、构建、检查、staging/publish/main 归集及上线验收统一见 [出版与验证规范](content/PUBLISHING.md)。读者研究任务及 AI 批注交接见 [编辑规范](content/EDITORIAL.md)。

[AI 入口](AGENTS.md) · [续作交接](WORK_HANDOFF.md) · [产品](PRODUCT.md) · [架构](ARCHITECTURE.md) · [进度](PROGRESS.md) · [下一项任务](NEXT_TASK.md)
