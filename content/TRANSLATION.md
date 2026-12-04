# 双语与增量翻译

状态：**当前有效**。中文为语义母版，日文按自然日语重组句段，同时保留事实、论证、例证、语气和推断强度。用户允许中文先发时，不把缺译伪装成已译；不因翻译耗时反向压缩中文。长期语言默认值由 Project 固定指令维护。

## 当前对应与状态

同书同章的 `zh.md`、`ja.md` 共享稳定区块 ID；允许缺日文章或区块，不能出现中文中不存在的日文区块。书名、简介、章节标题及图片 alt/caption 的日文位于共享元数据中，正文翻完不等于这些字段已补齐。

`ja.meta.json` 的 `source` 将区块 ID 映射为已复核中文版本的 64 位 SHA-256；`context` 按区块及词条记录语境中文释义。区块版本包含中文正文与本章共用引用定义；共用引用改变会提示本章相关区块复核。状态由 [现有程序](../scripts/translation.ts) 计算：

| 状态 | 含义 |
| --- | --- |
| `missing` | 无对应日文 |
| `untracked` | 有译文，未登记对应中文版本 |
| `stale` | 已登记版本与当前中文不同 |
| `current` | 已登记版本相同；不自动证明语言质量 |

缺译、未登记、过时是实际工作状态，不靠无复核的 stamp 消除警告。

## 查看及生成队列

以下均为已有命令。可选筛选参数仅支持完整的 `书籍ID/章节ID`，不支持只传书籍 ID；省略参数检查全库。输出或回填文件放在公开仓库之外。

```sh
pnpm content:translations
pnpm content:translations subsea-networks/light-underwater
pnpm --silent content:translation-queue subsea-networks/light-underwater > /tmp/shuyu-ja-queue.json
```

队列格式 `shuyu-ja-queue`，版本 1。每章提供 `chapter`、`title`、中日共用引用、日文引用哈希和资料；每个待处理区块提供 `id/status/sourceHash/stampedSourceHash/markdown/previousJapanese`。`previousJapanese` 为 null 或含旧译文及其哈希的对象。任务中的版本必须原样携回，不能用重新计算的版本掩盖并发更改。

## 复核回填

回填格式为 `shuyu-ja-revisions`，版本 1，`chapters` 每项包含完整章键与非空 `blocks`。下面是字段示意，尖括号需替换为队列原值，不是可直接运行的样例数据。

```json
{
  "format": "shuyu-ja-revisions",
  "version": 1,
  "chapters": [{
    "chapter": "subsea-networks/light-underwater",
    "blocks": [{
      "id": "glass",
      "sourceHash": "<队列的 sourceHash>",
      "previousJapaneseHash": null,
      "markdown": "复核后的日文正文，不带区块标记。"
    }]
  }]
}
```

有旧译文时 `previousJapaneseHash` 必须用 `previousJapanese.hash`，只有原本无译文才为 null。需要改日文共用引用时，在章对象添加 `references: {previousHash, markdown}`，其中 `previousHash` 取队列 `japaneseReferencesHash`。引用为空也必须保留正确的旧哈希。

```sh
pnpm content:apply-translations /tmp/shuyu-ja-revisions.json
pnpm content:check
```

工具先校验输入及相关中日版本，拒绝重复、未知区块和版本冲突，保留未选译文并按中文顺序写入。发生冲突重新提取相关任务，人工合并，不强行回填。写入采用单文件替换，**不是跨文件/全批次事务**；中断可能留下译文已写、元数据未写的保守待复核状态，应检查差异后恢复，不能声称整批原子完成。

已有人工完成且核对过的日文，也可用以下入口登记；省略区块参数会登记该章所有现存译文，必须确认整章已复核。

```sh
pnpm content:stamp subsea-networks/light-underwater glass
```

回填后检查实际 diff、引用、缺译/过时状态和双语元数据，再按 [PUBLISHING](PUBLISHING.md) 所属变更等级检查。普通翻译不需要为形式重复跑全站浏览器测试。

## 语言辅助与 EPUB

振假名由 Kuromoji/IPADIC 构建生成。专名读音覆盖位于 [glossary.json](japanese/glossary.json) 的 `readings`，需使用平假名和长音符；词源、中文释义、资料及已核查别名归该文件的 `glossary`。词源无把握可为 null，不猜测补齐。单段语境释义归该章 `ja.meta.json.context`，不把辅助标记写进日文正文。

日文 EPUB 仅在各章各区块正文齐全时生成；过时译文仍保留提示。存在日文文件、日文齐全、人工复核及已出版是不同状态。未来缺译、版本和 EPUB 新鲜度的统一查询归 [ROADMAP 第六阶段](../ROADMAP.md#第六阶段长期生产管理)。
