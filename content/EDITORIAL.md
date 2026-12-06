# 修订、批注与研究任务交接

本文件管理已有作品的编辑工作，不重复维护 Project 的创作质量要求。作者输入归 [AUTHORING](AUTHORING.md)，内部身份归 [FORMAT](FORMAT.md)，翻译、媒体、出版各按同目录对应规范。

## 修订流程

先确定目标作品和当前版本，读取用户本次要求、相关来源及已授权长期指引，再修改。核实人名、日期、单位、引文和跨篇术语；保留具有独立价值的论述及证据，不把修订默认变成摘要。涉及事实纠正说明证据，涉及表达调整说明处理范围。

保留既有书籍、章节和语义区块 ID，必要拆分/合并按 AUTHORING 的兼容边界办理。中文变更后检查译文状态；不能更新中文后把旧译文重新登记成已复核。无法可靠定位的反馈保持待处理，不凭相似关键词任意替换另一处正文。

## 生产状态与系列资料

在项目根目录查询。`status` 按当前文件与远端证据计算生产状态。`--book` 接受书籍 ID、中日文精确书名或 `系列ID/篇目ID`。`--series` 接受系列 ID、标题或别名。省略筛选时查询全馆藏。

```sh
pnpm content:production status --series invisible-infrastructure
pnpm content:production status --book 城市为何变热 --private ../shuyu-editorial
pnpm content:production references --series invisible-infrastructure
```

| 查询项 | 读取的证据 |
| --- | --- |
| 系列计划 | [系列清单](SERIES.md) 的稳定篇目、顺序及计划或书籍绑定。未上架内容先在私有目录保管。 |
| 共享研究资料 | `references` 读取已配置远端 `main` 提交中的系列和书目，按 URL 汇集已公开来源及其引用章节。结果包含提交 SHA，供共享和回查。若本地缺该提交，先运行 `git fetch origin main`。 |
| 正文和译文 | 逐章读取中日语区块和现有中文版本登记，列出 `missing`、`stale`、`untracked` 的区块 ID，显示已登记且对应当前中文的数量和输入诊断。 |
| 图片 | 核查书稿引用、原图文件和解码；有私有报告时还列出未处理、待审核、注册候选及缺失的处理文件。注册候选需匹配报告中的实际字节。 |
| 出版 | 查询远端 `staging`、`publish` 及私有批次计划。已有计划的 Git 目标和差异可核证后，再按同一 SHA 联查 Actions 的构建、部署与线上核验。历史对象不可用时保留可见的引用和具体缺项。 |
| EPUB | 对已登记书目以正式渲染与媒体管线重算源版本，分别列出 `current` 或 `stale` 和 Release 资产证据。资产状态比较 GitHub 登记的大小、上传状态和 SHA-256。 |
| 研究与续作 | 私有来源、待核查线索、身份快照及待处理任务各自保留出处和版本。研究导出反映导出时的待办，执行前在“我的标注”复核当前状态。 |

`status --offline` 只读本地证据，`--git-only` 另查远端 Git 引用。无法核实的项目显示 `unknown` 及原因。公开的 `references` 从远端主线书目单独提取。带私有工作目录的查询结果包含私人索引信息，仅在获准访问的会话中使用。

### 私有工作目录

在项目之外建立已有授权的持久目录。将已有工具产物放在相应位置即可关联查询，按各工具的原有流程重新生成或恢复。可跨会话复用同一目录。

| 相对路径 | 内容 |
| --- | --- |
| `handoffs/<摘要>.json` | 由 `content:production import` 保存的整篇交接版本 |
| `books/<书籍ID>/state.json` | 编译器的身份快照 |
| `books/<书籍ID>/authoring-report.json` | 编译候选的 `report.json` |
| `books/<书籍ID>/media-report.json` | `content:media prepare` 的报告 |
| `books/<书籍ID>/media-review.json` | `content:media register` 输出，保留相对媒体缓存的路径 |
| `research/*.json` | “我的标注”导出的待处理研究任务 |
| `plans/*.json` | `content:publish plan` 生成的批次计划 |

## 整篇重写的跨会话接续

用书籍 ID 为现有作品建交接，也可用 `{"series":"invisible-infrastructure","entry":"篇目ID"}` 为系列计划篇建交接。系列篇目绑定书籍后仍可用原篇目定位。

以下为私有输入 `handoff.json` 的结构示例。把对话 ID、消息定位和线索换为实际值；普通对话用了哪些片段，需要由交接人选择标记。

```json
{
  "format": "shuyu-handoff-v1",
  "target": { "book": "urban-heat" },
  "conversations": [{
    "id": "topic-discussion",
    "title": "对话标题",
    "conversationId": "原对话ID",
    "contribution": "本次使用这一段讨论的原因",
    "excerpts": [{
      "at": "第 3 条消息，第 2 段",
      "kind": "discussion",
      "text": "这里保存当时讨论的原文。"
    }]
  }],
  "leads": [{
    "id": "measurement",
    "kind": "user",
    "origin": { "title": "对话标题", "conversation": "topic-discussion", "at": "第 3 条消息，第 2 段" },
    "text": "这里保存以前整理时的逐字线索。",
    "claim": "这条资料支持的判断",
    "question": "尚需核查的问题"
  }],
  "next": "下一次可执行的编辑工作"
}
```

- 对话可加 `url`，至少登记链接或对话 ID，并给实际使用的片段加消息或段落定位。`text` 逐字保存，原对话不可打开时使用副本。讨论标记为 `discussion`，同一对话内已有旧成稿的片段可标记为 `draft`，导出会过滤该类片段。
- 线索的 `kind` 用 `user`、`assistant` 或 `external` 表示来源类型。出处可用 `origin.url` 表示外部来源，或引用 `origin.conversation` 中的对话条目。核查结果可单独记入 `outcome`。缺来源或缺副本时可先登记已知部分，查询会给出缺项。
- 相同输入重复导入复用同一摘要。补录时把上一版摘要填入 `previous`，在完整的新副本上修改后再导入，原记录仍可回查。并行补录出现多份当前版本时，查询列出摘要，使用 `rewrite --handoff <摘要>` 选择。

```sh
pnpm content:production import ../shuyu-editorial/handoff.json --private ../shuyu-editorial
pnpm content:production rewrite urban-heat --private ../shuyu-editorial \
  --requirements ../shuyu-editorial/request.md --out ../shuyu-editorial/for-writer.json
```

把本次明确的写作要求保存到 `request.md`。新会话只读 `for-writer.json` 中的讨论副本、研究线索及本次要求，独立组织并保存初稿。若命令退出码为 2，查看列出的缺项或交接候选。能访问原对话时可核对定位和补录原文。

初稿保存后，回到编辑工作区进入身份核对。已有编译身份快照时使用 `--state <快照>`，首次接管已有馆藏时使用 `--adopt`。计划新篇从现有系列篇目首次分配书籍身份。在编辑副本中填写 [创作接口](AUTHORING.md) 的 `series.title` 和 `series.order`，在复核文件中填写 `"seriesPlacement": "bind"` 及新稿所需信息。

```sh
pnpm content:production review ../shuyu-editorial/for-writer.json --private ../shuyu-editorial \
  --draft ../shuyu-editorial/rewrite.md --adopt --out ../shuyu-editorial/rewrite-review
```

在新候选目录的 `report.json` 查看区块对应、继承、图片及链接问题。根据现有编译复核格式填写 `--review <复核文件>`，处理有歧义的区块，再输出到另一候选目录。通过后，命令列出保留、更改的身份与日译复核范围。批准后沿用原书籍身份，继续使用[翻译](TRANSLATION.md)、[媒体处理](MEDIA.md#编辑端图片处理)和[出版](PUBLISHING.md#批量稿件命令)流程。

## 研究结果交接

从“我的标注”筛选并导出待处理研究任务。任务包含原笔记、定位引用和正文版本，属于私人交接资料，放在公开仓库之外。按授权核对原文、出处及问题，使用以下当前回填格式：

```json
{
  "format": "shuyu-research-results",
  "version": 1,
  "results": [{
    "id": "00000000-0000-4000-8000-000000000001",
    "basedOn": 1795953000000,
    "outcome": {
      "summary": "待核查的说法、核查结果及仍待验证之处。",
      "sources": [{ "title": "来源标题", "url": "https://example.org/source" }]
    }
  }]
}
```

示例为结构占位，不是真实任务或证据。`id` 从导出任务复制，`basedOn` 使用其 `updatedAt`，每个任务只出现一次，无来源时使用空数组。通过“导入研究结果”将结论附到仍待处理的同版笔记。任务已编辑、完成、删除或不存在时跳过，不能覆盖新状态。结果随个人备份保存；正文修改是另一项需复核和出版的变更，导入研究结果不会自动改公开作品。

## 给 AI 的批注

正文选区可创建“给 AI 批注”，在“我的标注 → 给 AI 的批注”筛选和导出。格式为 `shuyu-editorial-feedback`，版本 1，每项含 `id/category/comment/anchor`、处理状态及更新时间；导出仅含当前筛选条件。

用 anchor 的书籍、章节、语种、区块、引用及版本定位母版。需要展开时补足过程、论证或案例；语言啰嗦时删除重复而保留知识；值得保留时说明保留范围；疑似错误时先核查。改稿后报告对应批注的处理及未解决事项，由读者在界面标记完成，不伪称已有自动回填批注状态的工具。

## 长期指引与隐私

用户可把批注提炼成独立长期指引，修改、删除或导出。`shuyu-writing-guidance.json` 格式为 `shuyu-writing-guidance`、版本 1，`rules[].text` 是用户确认的偏好。未来会话可接收此文件，或读取项目根目录已有副本；文件被 Git 忽略。单次意见不能自动升级为全项目规则。

真实批注、长期指引、研究任务、回填文件、私人笔记和备份不进入公开仓库。只有据此修订并获准公开的最终正文、译文、配图和公开来源进入出版流程。长期共享研究资料可保留已批准的书目索引，私人判断过程不自动公开。
