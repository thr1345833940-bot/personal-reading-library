# 极简 Markdown 创作接口

当前接口为 **authoring-v1**。稿件使用普通 Markdown。编辑可用本页的编译命令生成 [规范化书稿](FORMAT.md)。

## 作者交付什么

一个作品用一份 Markdown 中文母稿，日文可另交文件。H1 是作品独立标题，标题层级表达知识组织，正文以自然段为主。引用使用普通链接、引用式链接和脚注，图片使用普通 Markdown 图片，后接独立的强调段落 `*图注：……*`。图注包含解释、资料性质和来源/署名线索，替代文本写在图片 `[]` 中。图片链接可指向附件或来源页。

可选 Front Matter 仅包含以下作者有意义的信息，不要把内部书目完整搬来。

| 字段 | 含义与默认值 |
| --- | --- |
| `language` | `zh` 或 `ja`，省略为中文。其他语言需另行扩展，不假定当前已支持 |
| `structure` | `article`（默认）或 `chapters` |
| `summary` | 可选简介，缺省由转换端提出简介并核对，不静默截取正文冒充简介 |
| `series.title`、`series.order` | 可选系列主标题及正整数计划次序，不是永久系列/篇目 ID |
| `translation_of` | 日文对应中文稿的相对文件名，缺少时由任务上下文明确对应作品 |

单篇模式中 H2/H3 是同一章中的小节，多章模式中 H2 是章节、H3 以下是章内小节。标题层级须连续，整份文件只含一个 H1。文件名是交接线索，可改名，不是内容身份。多个篇目各交一份稿件，共享系列主标题及计划即可。未知字段、来源歧义或互相冲突的信息进入待处理报告，不猜测覆盖已有数据。

## 示例与当前格式的映射

[完整短示例](examples/authoring-v1.md) 取材于真实馆藏 [《一粒沙里的冥古宙》](books/hadean-zircon-water/book.json)，仅示范接口，并非新文章或重新交稿，图片已在原书本地入库。另见 [日文对应示例](examples/authoring-v1.ja.md)。

| 作者稿信息 | 转换输出 |
| --- | --- |
| H1、简介、语言 | `book.json` 双语标题和简介，缺省字段由转换端补充并复核 |
| H2 多章/单篇小节 | 章节目录或区块内标题，按 `structure` 区分 |
| 自然段及语义小节 | 稳定语义区块和 `zh.md`/`ja.md` |
| 资料脚注、引用关系 | 书级资料登记、章级资料集合、正文引用和共用脚注，注释型脚注仍保留为注释 |
| 普通图片、图注、来源 | 本地媒体、资产记录及区块 `figures`，图片处理归 MEDIA |
| 系列标题与计划顺序 | 核对系列名称，将作品和顺序登记到唯一清单，见 [SERIES](SERIES.md) |

标签、书目日期、封面和章节简介由转换端按任务及现有数据补齐，需要语义判断时使用 AI/编辑，不伪称为确定性解析。作者可用自然语言提出标签偏好，不必学习内部标签 ID。没有可核查的来源元数据时报告缺项，不生成虚假的作者、出版社、年份或许可。

## 新稿与修订的身份策略

新稿首次转换时一次性分配书籍、章节、区块和资产 ID，可用带类型前缀的随机标识（仍符合现有 ID Schema），分配后与内容共同保存。既有可读 slug 全部保留。正文哈希、标题、段落序号、文件名和系列编号均不得作为永久区块 ID。

修订必须先通过任务上下文、选定作品或既有书籍 ID 明确目标。标题相同不构成覆盖授权。读取上一版正文及对应关系，比较差异后保留原书籍/章节身份，禁止把全篇当新稿重建 IDs。

编译器在私有 `state.json` 保存逐书身份、行号和摘录、源稿及对应书稿文件的摘要，以及审查确认的退役关系。文件位置和哈希用于识别版本。

- 原样重复编译复用已保存身份。修订优先匹配同章的原文及去标题后的正文，保留可明确对应的移动和改名区块。
- 重写、相似片段和低置信匹配交给语义复核，不能默默给所有区块发新 ID。
- 拆分时，主要保留原论述的区块沿用旧 ID，其余分配新 ID。合并时明确保留哪个身份并记录退役关系，有歧义先报告。
- 旧 ID 不复用给无关内容。删除保留可审计记录，不因删除而抹掉读者个人数据。

**当前限制**：阅读器可按引用和上下文在同一章尝试恢复标注，不能保证删除、合并或跨章移动后自动恢复，阅读进度也依赖原章节/区块。继承关系供人工审查。跨章搬移、章退役，以及仍关联译文、配图或链接的区块退役会被拦截。重写后难以识别的移动由编辑比对原章和新章。

## 双语、媒体、引用及向后兼容

日文按语义对应中文区块，可改变句式和段落，不按句数/段落数机械配对。作者稿间对应不明确时由转换端对照全文，之后使用 [TRANSLATION](TRANSLATION.md) 的现有版本保护。中文修订仅让相关译文进入复核，不能盖掉其他语言的独立工作。

作者稿脚注标签、图片引用标签只是文内局部引用，转换端为引用与媒体分配/沿用稳定内部身份，保留原位置与关联，移动图文不复制出第二份不一致资产。资料和图片来源分别记录，不能把一个网页列在文末视为已建立所有论点的证据关系。

旧馆藏可继续用现有规范化文件作母版。逐书切换用 `--adopt`，后续把作者稿、接收的规范化书稿及同版的 `state.json` 配套保存。日文可以继续走独立回填，仅重编中文时沿用基线书稿中的最新日文正文和版本登记。

## 编辑端命令

首次转换指定中文稿、复核文件和新的候选目录。已有书稿首次采用作者稿时指定原书目录与 `--adopt`。之后每次修订使用已接收书稿及其同版快照。

```sh
pnpm content:compile ../draft/zh.md --review ../draft/review.json --out ../candidate-v1
pnpm content:compile ../draft/zh.md --base content/books/my-book --adopt --out ../adopted-v1
pnpm content:compile ../draft/zh.md --base content/books/my-book --state ../adopted-v1/state.json --out ../candidate-v2
```

示例路径按实际保存位置替换。命令可加 `--ja ../draft/ja.md` 和 `--content ../catalog-copy`，分别传入已复核日文稿和指定标签、系列及链接的校验馆藏。修订已有日文的旧书时，先单独接管中文并保存快照，再提交日文改动。发现规范化原稿被独立修改时，先比较快照与当前书稿，将需保留的改动合并进中文稿，再用同一 `--state` 和 `--rebase` 确认基线。需要同步改日文时，等新的中文基线确认后再交日文。

复核文件由编辑保存。新书至少需要已登记标签、上架日期和简介（稿件有简介时可省略复核文件中的简介）。资料登记为含 `title`、`publisher`、`url`（HTTPS）及可选 `year` 的列表。图片的 `file` 相对于复核文件，省略时用稿件链接指向的本地图片。下面例子对应[中文短示例](examples/authoring-v1.md)，复核文件放在示例同目录，配图用原书已有文件。

```json
{
  "tags": ["natural-science"],
  "published": "2026-12-05",
  "sources": [
    {
      "title": "Evidence from detrital zircons for the existence of continental crust and oceans on the Earth 4.4 Gyr ago",
      "publisher": "Nature",
      "url": "https://doi.org/10.1038/35051550",
      "year": 2001
    },
    {
      "title": "File:JackHills Location.jpg",
      "publisher": "Wikimedia Commons / NASA Earth Observatory",
      "url": "https://commons.wikimedia.org/wiki/File:JackHills_Location.jpg"
    }
  ],
  "images": {
    "../books/hadean-zircon-water/media/jack-hills-location.jpg": {
      "credit": "NASA Earth Observatory，公版",
      "sourceUrl": "https://commons.wikimedia.org/wiki/File:JackHills_Location.jpg"
    }
  },
  "seriesPlacement": "insert"
}
```

上面示例用隔离馆藏验证。已有正式系列的 `insert` 会使后面的篇号顺延，执行前由编辑核对顺序。

| 复核字段 | 用法 |
| --- | --- |
| `chapterIds` / `blockIds` | 中文稿行号 → 已有 ID 或 `"new"`。行号从 1 起，包含 Front Matter，以诊断和 `identity` 为准。已有身份从同书、同章选取。 |
| `retire` | `"原章ID/旧区块ID"` → 同章保留的继承 ID，或 `null` 表示删除。复核报告的关系可供后续迁移使用。 |
| `japanese` | 日文区块行号 → 中文区块行号。编辑按语义核对并逐一指定，缺译可保留，旧书未选中的日文区块沿用。修改日文共用引用时复核该章全部已译区块。 |
| `images` | Markdown 图片链接 → `file`、`credit`、可选 `sourceUrl`，同字节多个既有资产时可选 `assetId`。编译器校验本地图片，继续由编辑核对版权。 |
| `seriesPlacement` | `insert` 插入、`bind` 绑定计划位、`move` 移动当前篇。已有篇处于请求的次序时沿用，跨系列调整由编辑同步检查两份清单。 |

成功退出为 0，输出 `books/<book-id>/`、有变化时的 `series/<id>.json`、`state.json` 和 `report.json`。报告列出文件差异、保留及新增身份、退役关系、配图请求、系列顺序及变更前的清单摘要。需要复核时退出为 2，只保存报告。用法或 I/O 错误退出为 1。修正后使用新的输出目录重试，未完成的临时目录可以清理。候选目录应放在馆藏及原书目录之外。

接收时，在隔离馆藏或授权的稿件分支按报告应用已审核的 `books/` 和必要的 `series/` 文件。接收前对照最新原稿和系列清单，确认编译后没有并发修改，再用 `pnpm content:check --content ../catalog-copy` 校验完整候选馆藏中的跨书链接、系列、标签和媒体。首次新稿以接收的候选和快照作为后续重复输入基线。原稿、复核文件、报告和快照随私有稿包保存。需要提交、归集或上架时，按[出版规范](PUBLISHING.md)办理。
