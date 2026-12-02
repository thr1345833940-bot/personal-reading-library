# 内容制作

## 提交稿件

1. 在 `content/books/<book-id>/` 建立目录。用 `book.json` 声明唯一 ID、标题、简介、标签、上架日期和章节顺序。可填写 `series`。整个书库最多有一个 `featured`。
2. 将可公开的配图放入本书的 `media/`。在 `assets` 登记路径、替代文本、图注和来源或制作说明。用 `cover` 指定封面资产 ID，用 `chapters[].figures` 将图片绑定到语义区块。纯文字稿可省略 `assets` 和 `cover`，书屿会提供书名封面。
3. 在 `chapters/<chapter-id>/zh.md` 写中文母版。每个区块以一行 `<!-- block: stable-id -->` 开头。一个区块可以有标题和多个段落。区块应围绕一个相对稳定的意思组织。
4. 在 `book.json` 的 `sources` 注册资料，再用 `chapters[].sources` 选出该章所用的资料。在正文用 `[资料名称](#source-资料ID)` 链接。可将脚注和引用式链接定义放在文末的 `<!-- references -->` 之后。
5. 将书稿目录交给发布端，或按用户的上架授权提交到 GitHub。有新增标签时同次提交 `content/tags.json`。待发布稿优先累积到 `publish` 分支；一批内容准备完成后再合并到 `main`，由 CI 一次生成网页、目录、朗读文本和索引并部署。EPUB 不随网页自动生成，按需使用手动 EPUB 工作流出版。创作任务交付源文件，浏览器回归由工程改动触发。

最小的 `content/books/example/book.json` 如下。另建 `chapters/main/zh.md`，首行写 `<!-- block: opening -->`，下方写正文。脚注、图片和双语完整案例见 [固定测试书](../tests/fixtures/content/books/subsea-networks)。

```json
{
  "id": "example",
  "title": { "zh": "文章标题" },
  "description": { "zh": "文章简介" },
  "tags": ["history"],
  "published": "2026-12-02",
  "sources": [],
  "chapters": [{ "id": "main", "title": { "zh": "正文" }, "description": "章节简介" }]
}
```

## 分级标签

从 [标签表](tags.json) 选择任意数量的标签 ID 写入 `book.json` 的 `tags`，每篇至少选一个标签。选二级标签时自动获得它的一级父标签。「全部馆藏」为每篇书稿展示一张卡，从它所属的任意一级标签都能找到，选中一级后可继续筛二级。

新标签可随书稿加入标签表。一级标签记录 `id` 和 `label`，二级标签再填写一级标签的 `parent`。沿用已有名称及 ID，同级标签名须唯一。改名时保留 ID，可将旧名称登记为 `aliases`。构建兼容旧稿的 `category` 和平面标签，按名称和别名映射到一级和二级。

## 上架校验

发布端可运行 `pnpm content:check` 验证格式、语义区块、图片、引用及译文版本。它共用正式构建的校验和 Markdown 解析入口。错误以 JSON 行输出，含文件、错误代码、字段及可确定的区块和行号。CI 同时在对应源文件上标注错误。译文过期或未登记时报告待复核的区块，阅读器和 EPUB 保留相应提示。

纯稿路径包括书目 JSON、两种语言 Markdown、译文元数据、配图及标签表。CI 从最近一次成功发布比较变动，正常的纯稿变动执行生产网页构建和部署后的正文、图片数据核对。工程改动和无法确认范围的发布使用固定测试书做完整回归。EPUBCheck 只在主动触发 EPUB 出版时执行。

## 修改正文与翻译

用小写英文字母、数字和连字符创建书籍、章节、区块和资产 ID。移动段落或更正内容时保留 ID。拆分时，把原 ID 给保留主要论述的区块，并给从中分出的内容另建 ID。合并或删除区块时，已存在的个人标注仍由阅读器尝试重新定位。

以相同区块 ID 写 `ja.md`，可以换段落和句式。允许暂缺区块。正文采用 Markdown，图片与资料共用书籍元数据。每次核对日语译文后，为实际已更新的区块运行：

```sh
pnpm content:stamp subsea-networks/light-underwater glass
pnpm content:translations subsea-networks/light-underwater
```

省略区块参数会登记该章全部现有译文，适用于首次完成整章翻译。母版改动后，相关译文会在构建中标记为过时。全章共用的脚注或链接定义改动会提示重查本章。可在 `ja.meta.json` 的 `context` 按区块、词条补写本段的中文词义。

振假名由构建时的 Kuromoji + IPADIC 分词生成，专名和术语读音可写入 `content/japanese/glossary.json` 的 `readings`。词源和释义写在同文件的 `glossary`，附资料链接。可在 `aliases` 记录经核对的异体写法，供词典检索和正文别名匹配。无把握的词源可填 `null`。两类数据均在日语母版之外。

## 支持的正文写法

支持 Markdown 标题、引用、列表、表格和脚注。数学公式用 `$...$` 或单独一行的 `$$` 围住。补充资料用 `::: details 标题` 开始并用 `:::` 结束。静态图表与照片同样登记为带图注的图片。跨书延伸阅读使用 `chapters[].links`，目标可精确到语义区块。本项目关闭 Markdown 原始 HTML。

正文、译文、配图及来源说明随书稿一起公开，配图要求见 [配图说明](IMAGE_CREDITS.md)。个人笔记、编辑批注、写作指引、个人备份和凭据应留在公开仓库及发布目录之外。

## 导出 EPUB

EPUB 与网页发布分离。网页构建不会自动重新打包电子书。需要 EPUB 时运行 `pnpm content:epub -- <book-id>`，或用 `all` 生成全部书目；输出位于 `.generated-epub/public/library/epub/`。译文、脚注、封面图和资料沿用上方格式，正文齐全的日文书目同时生成日文版。

正式出版优先在 GitHub Actions 手动运行 `Build EPUB` 工作流，输入书籍 ID 或 `all`。工作流执行 EPUBCheck 5.4.0 后，把文件发布到长期 `epub-latest` Release；第一次成功生成某书时，会在 `book.json` 登记 `epub: true` 并刷新公开书库，使书籍页显示持久下载入口。网页后续更新不会删除这些 Release 资产；重新触发同一本书会覆盖其最新版 EPUB。

本地仍可用 `java -jar /path/to/epubcheck.jar --failonwarnings <文件.epub>` 重跑规范检查。源仓库继续只提交 Markdown、JSON 与媒体源文件，不提交生成的 EPUB 二进制。

## 分批翻译与回填

运行 `pnpm --silent content:translation-queue [书籍ID/章节ID]` 提取缺译、过时或版本未登记的区块。把 JSON 保存到仓库外，按需交给 AI。每章附共用引用和来源，每个区块附中文哈希及旧译文。

复核后用格式 `shuyu-ja-revisions`、版本 `1` 回填。`chapters[]` 内填写 `chapter` 和 `blocks[]`。每个区块填 `id`、任务中的 `sourceHash`、`previousJapaneseHash`（来自 `previousJapanese.hash`，无旧译文时为 `null`）以及不含区块标记的 `markdown`。如果需要修改共用日语引用，填写 `references: { previousHash, markdown }`，其中 `previousHash` 取任务的 `japaneseReferencesHash`。

运行 `pnpm content:apply-translations /路径/复核译文.json`。工具在写入前核对涉及的中日版本，保留未选区块，按中文顺序写日文并登记复核哈希。最后检查 `git diff` 并运行 `pnpm build`。
