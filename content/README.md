# 内容生产入口

书屿使用同一套正文和媒体母版生成网页，EPUB 独立按需出版。长期创作质量由用户的 Project 固定指令维护；本目录管理技术接口和操作规范。

## 从任务进入

| 我要做什么 | 读取什么 |
| --- | --- |
| 只研究、写作或交 Markdown 稿 | [AUTHORING.md](AUTHORING.md) |
| 编译与修订作者稿 | [AUTHORING.md](AUTHORING.md#编辑端命令) |
| 查看已规范化的馆藏字段 | [FORMAT.md](FORMAT.md) |
| 规划系列、整理现有系列 | [SERIES.md](SERIES.md) |
| 选择、核查和登记图片 | [MEDIA.md](MEDIA.md) |
| 翻译、回填、检查过时译文 | [TRANSLATION.md](TRANSLATION.md) |
| 根据批注修订、交接研究任务 | [EDITORIAL.md](EDITORIAL.md) |
| 保存、归集、上架、生成 EPUB 或恢复失败出版 | [PUBLISHING.md](PUBLISHING.md) |

每项规则仅在所属文档完整维护，其他文档引用它。实际字段约束来自 [Schema](../scripts/spec.ts)；若改程序，应同步更新所属文档，而不是在入口另写一套规则。

## 当前能用什么

- 当前生产输入仍为每书 `book.json`、带稳定区块标记的章节 Markdown 和本书媒体文件。构建器已能校验、排版、注音、生成索引和朗读文本。
- 极简 Markdown 可用 `pnpm content:compile` 生成候选书稿。编辑核对身份、资料、配图和双语对应，接收后按既有流程归集。
- 中日语义区块对应、增量翻译队列和受版本保护的回填已实现。中文单语稿可按用户授权先出版。
- 已登记的系列提供独立目录、篇号和上下篇。旧系列字符串仍可筛选，逐组通过别名接入清单。
- 媒体工具支持 Commons 与本地附件的批量处理、证据与图片缓存，以及批准后生成编译器复核文件。[图片命令](MEDIA.md#编辑端图片处理)
- `staging` → `publish` → `main` 是现行人工分阶段流程；自动归集和冲突处理尚未实现。网页 CI 与手动 EPUB 工作流已存在，是否实际出版须查看运行结果及资源。

[总体架构](../ARCHITECTURE.md) · [分阶段开发任务](../ROADMAP.md) · [真实状态与验收记录](../PROGRESS.md)
