# 开发进度

## 当前续作

- 公开书库可搜索已保存的中日文正文。断网或全文索引超时时从原有离线章节提取文本，沿用原来的区块链接。移除副本后，下次搜索只查仍保存的书籍，连网后恢复全库搜索。生产构建通过，公开全文索引与改动前一致。17 项单元测试和 44 项浏览器端到端测试通过，覆盖站点无响应、完全断网、双语搜索、跳转、恢复联网和删除副本。

- 发布流程正在改为两阶段：长期 `publish` 分支积累待上架书稿，只有合并/快进到 `main` 才触发正式 Pages CI。网页构建与 EPUB 已拆分；网页发布不再生成或 EPUBCheck 电子书，EPUB 改由手动 `Build EPUB` 工作流生成指定书或全部书，校验后覆盖持久 `epub-latest` Release，并在首次生成时登记书目下载入口。

- 书屿从两级标签生成首页栏目，书籍可通过多个标签归入不同栏目。历史书目继续通过原分类和标签读取。稿件只提交 Markdown、书目 JSON 和配图，新标签可随稿加入标签表。`pnpm content:check` 输出源文件及区块诊断。CI 根据上次成功发布选择检查，纯稿执行构建、EPUBCheck 和线上核对，工程改动用固定测试馆藏回归。

- 本地通过 17 项单元测试、44 项浏览器端到端测试，正式馆藏与测试馆藏的 12 份 EPUB 均通过 EPUBCheck。临时馆藏新增一篇带图和脚注的合成稿，验证了缺图定位、纯稿分流、两级标签、生产构建和发布后资源核对。正式稿件的上架验收见 [下一项任务](NEXT_TASK.md#首篇正式稿上架)。[发布工作流](https://github.com/thr1345833940-bot/personal-reading-library/actions/workflows/pages.yml)

- 「我的标注」可收藏单条笔记、高亮和书签，并将「只看收藏」与书籍、类型和处理状态一起筛选。完整备份及加密同步包含收藏状态。用合成记录验证了旧版数据、刷新与备份恢复、跨设备合并收藏与笔记修改，以及收藏后回填已导出的研究结果。生产构建、14 项单元测试和四种浏览器配置的 44 项端到端测试均通过。六份 EPUB 均通过 EPUBCheck。后续验收和开发任务见 [下一项任务](NEXT_TASK.md)。

- 公开站新增可选 GitHub 笔记同步。浏览器加密后向独立私有仓库提交笔记、标注和写作指引。用合成记录在实际 GitHub 验证写入、读取、并发旧 SHA 拒绝和匿名不可见，测试结束时笔记仓库默认分支只有初始 README。四种浏览器配置通过冲突合并、删除、错口令、公开仓库阻止和刷新清除凭据测试。生产构建、14 项单元测试和 44 项端到端测试通过，GitHub Pages 发布成功。[设置说明](GITHUB_SYNC.md) · [发布记录](https://github.com/thr1345833940-bot/personal-reading-library/actions/runs/46275035402)

- 按用户确认的发布范围，正文、译文、配图和 EPUB 公开，个人记录保存在浏览器。公开站验收确认访客能读取章节和配图，独立会话看不到来源浏览器的笔记、编辑批注和写作指引，保存本地记录未发送写入请求。40 项浏览器端到端测试包含此边界验证。

- 新增独立的「给 AI 的批注」和长期写作指引。浏览器测试覆盖旧版个人数据升级、原文定位、单独导出、状态更新和完整备份恢复。生产构建、12 项单元测试和 40 项浏览器端到端测试已通过。[发布工作流](https://github.com/thr1345833940-bot/personal-reading-library/actions/workflows/pages.yml)

- 中日区块的增量翻译可按书或章提取并回填。独立书稿副本验证了只提取一个待译区块，复核回填后任务清空。[部署记录](https://github.com/thr1345833940-bot/personal-reading-library/actions/runs/46266624425)
- 公开样例书支持保存或移除离线副本。测试在服务切断网络后重新打开站点和已保存章节，并切到日文。桌面 Chromium、Pixel 尺寸 Chromium、iPhone 尺寸 WebKit 和 iPad 尺寸 WebKit 全部通过。
- 知识链接记录多步阅读路径，支持逐步返回和查看引用本章的章节。词汇可查历史、收藏和按间隔复习。有处理价值的标注可标记完成，待处理项可导出为含原文锚点的研究任务。
- 私人服务由身份验证保护站点资源与同步接口。四种浏览器配置均完成两个独立浏览器会话的双向合并，并复核未登录入口、跨来源写入和并发旧版本。当前验证使用临时数据库和演示资料。
- 上述节点通过 11 项单元测试和 32 项端到端测试，并已上线。公开站实测桌面 Chromium 和 iPhone 尺寸 WebKit 的离线入口、Service Worker 和词汇页。[部署记录](https://github.com/thr1345833940-bot/personal-reading-library/actions/runs/46268107341)
- 句段播放器完成同步提示、上一句／下一句、单句／单段循环、中日交替及「仅收听」配图。注册了 Media Session 的播放、暂停、跳段和跳转。私人服务的 Kokoro 支持按需生成和预读。
- 播放器节点通过 12 项单元测试和 36 项浏览器端到端测试。另用真实 Kokoro 在四种配置播放中日文、暂停和续读、刷新后命中 WAV 缓存。端到端测试环境运行在 macOS。[部署记录](https://github.com/thr1345833940-bot/personal-reading-library/actions/runs/46268878427)
- 本地词典新增了经出处复核的词条、别名、多语检索和书内用例。读者可以从词典收藏，再回到正文查看该区块的释义。
- 研究标注支持导出任务和回传结果。测试覆盖按标注版本回填、跳过过时结果、手动完成，以及随个人备份恢复。
- 网络无响应时，离线包在限时后提供页面及章节。桌面、手机、平板配置共重复 16 次，全部通过。
- 词典、研究回填与离线修正一起通过生产构建、12 项单元测试和 36 项浏览器端到端测试。[发布工作流](https://github.com/thr1345833940-bot/personal-reading-library/actions/workflows/pages.yml)

## P2 电子书导出

- 书籍页提供按语种下载的 EPUB 3，沿用站点的 Markdown、章节、图片、脚注及参考文献。本轮三本示例共生成六份文件。新版中文触发的待复核译文会在日文 EPUB 保留提示。
- 本地通过 9 项单元测试和 24 项浏览器端到端测试。下载测试覆盖桌面 Chromium、手机 Chromium、iPhone 尺寸 WebKit 和 iPad 尺寸 WebKit。
- 六份 EPUB 均通过 EPUBCheck 5.4.0，零错误和警告。发布工作流现在自动复验每份文件。[部署工作流](https://github.com/thr1345833940-bot/personal-reading-library/actions/workflows/pages.yml)
- 用独立的 Foliate JS 阅读器打开《海底的互联网》中日两份文件，在桌面 Chromium 和 iPhone 尺寸 WebKit 中检查两个章节的目录跳转、图片解码、脚注往返链接、MathML 和日文 Ruby。[Foliate JS](https://github.com/johnfactotum/foliate-js)
- 当前环境仍缺少真机，iOS Safari、Android Chrome 的朗读和微信读书导入继续待验收。私人托管验证范围已补充 EPUB 下载及字节范围请求。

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
