# 内容制作

## 添加书籍

1. 在 `content/books/<book-id>/` 建立目录。复制现有的 `book.json` 作为起点，设置唯一的书籍 ID、标题、简介、分类、标签、上架日期和章节顺序。可填写 `series`；整个书库最多有一个 `featured`。
2. 把封面及配图放进该书的 `media/`，在 `assets` 中填写路径、两种语言可用的替代文本和图注、来源或制作说明。用 `cover` 指定封面资产 ID，用 `chapters[].figures` 将图绑定到一个语义区块。
3. 在 `chapters/<chapter-id>/zh.md` 写中文母版。每个区块以一行 `<!-- block: stable-id -->` 开头。一个区块可以有标题和多个段落。区块应围绕一个相对稳定的意思组织。
4. 在 `book.json` 的 `sources` 注册资料，再用 `chapters[].sources` 选出该章所用的资料。在正文用 `[资料名称](#source-资料ID)` 链接。可将脚注和引用式链接定义放在文末的 `<!-- references -->` 之后。
5. 运行 `pnpm content:build`。构建验证 ID、图片位置和关联目标，并生成书库、优化缩略图和正文搜索数据。

发布目录按 `book.json` 查找书籍。看 [一本完整示例](books/subsea-networks/book.json)。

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

`pnpm content:build` 同时生成 `.generated/public/library/epub/` 下的中文 EPUB，以及正文齐全的日文 EPUB。译文、脚注、封面图和资料沿用上方格式。更新中文后，未复核的日语区块在 EPUB 中也会保留提示。

本地可用 `java -jar /path/to/epubcheck.jar --failonwarnings <文件.epub>` 重跑规范检查。主分支发布工作流会校验每个 EPUB，源仓库按 Markdown 与元数据提交。

## 分批翻译与回填

运行 `pnpm --silent content:translation-queue [书籍ID/章节ID]` 提取缺译、过时或版本未登记的区块。把 JSON 保存到仓库外，按需交给 AI。每章附共用引用和来源，每个区块附中文哈希及旧译文。

复核后用格式 `shuyu-ja-revisions`、版本 `1` 回填。`chapters[]` 内填写 `chapter` 和 `blocks[]`。每个区块填 `id`、任务中的 `sourceHash`、`previousJapaneseHash`（来自 `previousJapanese.hash`，无旧译文时为 `null`）以及不含区块标记的 `markdown`。如果需要修改共用日语引用，填写 `references: { previousHash, markdown }`，其中 `previousHash` 取任务的 `japaneseReferencesHash`。

运行 `pnpm content:apply-translations /路径/复核译文.json`。工具在写入前核对涉及的中日版本，保留未选区块，按中文顺序写日文并登记复核哈希。最后检查 `git diff` 并运行 `pnpm build`。
