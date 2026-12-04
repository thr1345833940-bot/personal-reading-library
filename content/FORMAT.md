# 当前内部内容格式

状态：**当前有效**。这是现有构建器接受的规范化输入，不是要求作者直接填写的创作接口。[AUTHORING](AUTHORING.md) 规定作者稿及转换；[Schema](../scripts/spec.ts)、[加载与校验](../scripts/content.ts) 和 [Markdown 编译](../scripts/markdown.ts) 是机器约束的依据。

## 文件与身份

```text
content/books/<book-id>/
  book.json
  chapters/<chapter-id>/
    zh.md
    ja.md          # 可选
    ja.meta.json   # 可选，译文版本和语境词义
  media/           # 有配图时需要
content/tags.json
content/japanese/glossary.json
```

目录名与书籍 ID 一致。书籍、章节、区块、资产和资料 ID 使用小写字母、数字及单连字符，符合 `^[a-z0-9]+(?:-[a-z0-9]+)*$`，最长 80 字符。既有 ID 不随标题改名或排序变化而重编；修订策略见 AUTHORING。不同章节可使用相同区块 ID，完整锚点包含书籍和章节。

## 书目字段

对象采用严格 Schema；不能随意加目标设计字段。双语文本对象目前为必需 `zh`、可选 `ja`，均为非空文本。

| 字段 | 当前含义 |
| --- | --- |
| `id`、`title`、`description` | 稳定书籍 ID、双语标题及简介 |
| `tags` | 至少一个标签值；新内容选标签表 ID |
| `category` | 可选的旧分类兼容字段，新稿不依赖它 |
| `series` | 可选系列 ID 或旧名称，清单、别名和导航见 [SERIES](SERIES.md) |
| `published` | `YYYY-MM-DD`，书目日期，不证明已上线 |
| `epub` | 兼容旧书目的布尔字段。正式下载使用已验证的 EPUB 版本登记，见出版规范 |
| `cover`、`featured` | 可选资产 ID；全库至多一本 `featured: true` |
| `assets` | 可选资产数组，字段及图片约束归 MEDIA |
| `sources` | 必需数组；每项 `id/title/publisher/url`，可选整数 `year`，URL 必须 HTTPS |
| `chapters` | 非空且顺序即书内目录；每项见下方 |

章节对象需要 `id`、双语 `title`、非空字符串 `description`；可选 `sources` 为本书资料 ID 数组。`figures` 每项 `{block, asset}` 绑定现存中文区块和本书资产。`links` 每项 `{from, label, book, chapter, block?}`，用于跨书延伸阅读，目标必须存在。章节 ID、书内资料 ID、书内资产 ID 分别不可重复。

以下是可转换为合法书稿的最小内部例子。它仅用于格式说明，示例 ID 和日期不是待上架作品。

```json
{
  "id": "format-example",
  "title": { "zh": "文章标题" },
  "description": { "zh": "文章简介" },
  "tags": ["history"],
  "published": "2026-12-04",
  "sources": [],
  "chapters": [
    { "id": "main", "title": { "zh": "正文" }, "description": "章节简介" }
  ]
}
```

## 正文、脚注与引用

每个语义区块以独占一行的 `<!-- block: stable-id -->` 开始，内容非空，文件开头不能有未归属区块的正文。同章 ID 不重复。一个区块可以包含标题和多个自然段，不应每段机械切块。

```markdown
<!-- block: opening -->

## 一个章节内的小节

正文及[资料说明](#source-study)。这里也可以使用脚注。[^note]

<!-- references -->

[^note]: 脚注解释和[原始资料](https://example.org/study)。
```

示例中的 `study` 需同时在本书 `sources` 登记并被本章 `sources` 引用；示例 URL 为格式占位，不能作为事实证据。`<!-- references -->` 后仅放共用脚注和引用式链接定义，不能再放区块。缺失脚注、未知资料链接、重复区块会报错。

支持标题、段落、列表、表格、引用块、代码、脚注、`$...$`/独立 `$$` 数学公式，以及 `::: details 标题` / `:::` 补充块。原始 HTML 关闭，正文链接支持 HTTPS 和片段锚点。内部正文禁止 Markdown 行内图片，必须用 `assets`/`figures`；作者稿中的普通图片由转换端提取。

图片、共享引用、章节来源及跨书链接随母版共用。日语可以缺章或缺块；对应规则和版本登记唯一维护于 [TRANSLATION](TRANSLATION.md)。

## 标签

[标签表](tags.json) 每项含稳定 `id`、`label`，可选一级 `parent` 和旧名 `aliases`。目前采用两级结构，二级父级必须为有效一级，同级显示名须唯一；改名保留 ID，旧名可作别名。新标签与稿件同批提交。

书可配置多个合适标签，选择二级会自动获得父级归属。构建兼容历史 `category`、平面名称和别名。首页二级标签为可点击多选，按“匹配任一”显示；系列与标签用途不同，不能用标签替代 SERIES 的实体设计。

## 输出边界

`.generated/`、`.generated-epub/`、`dist/` 是构建产物，不进入源仓库。原始 Markdown、JSON 和可公开媒体为当前母版。字段校验并不证明事实、图片许可、翻译质量或出版授权；检查与验收见 [PUBLISHING](PUBLISHING.md)。
