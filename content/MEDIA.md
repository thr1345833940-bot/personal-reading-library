# 视觉资料与媒体处理

## 内容判断与当前交稿

视觉资料研究属于内容研究。优先真实照片、历史档案、地图、科学观测图像及有解释价值的图表，不设置固定配图数量。作者负责选材、知识价值、替代文本和图注；技术端负责下载、转换和登记。图像应解释具体内容，不能只因“看起来像”而充当证据。

清楚区分纪实资料、科学示意、历史复原及 AI 生成图；原图裁切、着色、复原和重绘也应说明。生成图不能伪装档案照片、论文观测或实测地图。图注写出时间/地点/对象和必要的理解边界，正文保留收听者理解关键论证所需的信息。

资料页的许可标签是核查线索，不能单凭自动元数据认定权利和真实性。核对原始来源、作者、具体文件版本、许可及署名/改作条件；必要时标明公共领域的依据。无法确认可公开使用时另选材料或保留待处理，不虚构授权。

**核心图片必须实际入库并通过引用与解码检查，才能确认完整交稿。** 作者稿中被采用的图片默认作为需要交付的图片；补充图片可在交接中单独列为后续追加，不用空文件或失效链接占位宣告完成。写完正文但缺核心图片时可保存稿件，交付状态仍有缺项。

## 馆藏格式

资产在本书 `media/` 下，真实路径不能逃出该目录；支持 JPEG/JPG、PNG、WebP、AVIF。当前 Sharp 输入像素上限为 3600 万，不假定支持 TIFF、超大天文原片或仅更改扩展名的文件。

`book.json.assets[]` 字段由现有 Schema 校验：

| 字段 | 当前要求 |
| --- | --- |
| `id`、`file` | 稳定资产 ID，本书媒体相对路径 |
| `alt`、`caption` | 中文必需、日文可选的非空文本对象 |
| `credit` | 非空来源、作者、许可或生成说明；应能核查来源与许可链接 |
| `sourceUrl` | 可选 HTTPS 来源页 |
| `position` | 可选“百分比 百分比”的封面焦点 |

封面用 `cover` 引用资产，章节 `figures` 把资产绑定现有中文区块。正文禁止内部 Markdown 图片，避免图片重复展示。资料类型暂写在图注/署名中，当前没有机器 `kind` 字段。

构建器生成 1600×1800 以内的网页 WebP 和 540×700 以内的缩略图，EPUB 使用现有的图像封装。[IMAGE_CREDITS](IMAGE_CREDITS.md) 记录早期三本样书的生成图来源。

## 编辑端图片处理

`pnpm content:media` 接收编译器的 `report.json` 或独立请求文件。Commons 文件页会自动提取下载地址和来源资料。其他来源先取得符合使用权限的本地附件。保持作者稿的 Markdown 图片链接原样，交接工具通过同一个链接找到图片位。

```sh
pnpm content:media prepare ../candidate/report.json --out ../draft/media-report.json --cache ../media-cache
pnpm content:media register ../draft/media-report.json ../draft/approvals.json --review ../draft/review.json --out ../draft/review-with-media.json --cache ../media-cache
pnpm content:compile ../draft/zh.md --review ../draft/review-with-media.json --out ../candidate-with-media
```

上例的候选、复核文件、批准和缓存置于私有工作目录，输出文件名应为新文件。修订已接收的馆藏时，重编仍使用同一原书与身份快照，完整步骤见[编辑端命令](AUTHORING.md#编辑端命令)。编译通过后按[出版规范](PUBLISHING.md)保存授权公开的书稿和媒体。

### 请求清单

直接使用编译报告时，所有已用图片均为核心图，相同链接的中日稿引用合为一项。需要引用本地附件、显式指定 Commons 来源或规划补充图时，使用以下独立格式：

```json
{
  "format": "shuyu-media-requests-v1",
  "images": [
    {
      "href": "https://commons.wikimedia.org/wiki/File:JackHills_Location.jpg",
      "kind": "documentary"
    },
    {
      "href": "map-draft.png",
      "attachment": "attachments/map.png",
      "kind": "scientific",
      "required": false
    }
  ]
}
```

`href` 对应 Markdown 图片链接，也可先标识稍后追加的补充图。`attachment` 相对于请求文件目录，附件须在该目录内。本地附件可提供 `sourceUrl` 来源页。`commons` 可填写 Commons 文件页或 `File:文件名`，覆盖该项的下载来源而保留正文链接。支持 Commons `/wiki/File:`、`/wiki/Special:FilePath/` 和 `/w/index.php?title=` 文件页。固定历史版本用已经取得的实际附件和版本页。

`kind` 可在请求中预填，批准时填写最终类型。支持 `documentary` 纪实资料、`scientific` 科学示意、`reconstruction` 历史复原、`generated` AI 生成图。补充图延后时先留在请求清单里，批准入库后再加入正文。

### 核对并登记

`prepare` 的 `review` 状态表示可在缓存解码的图片已就绪。报告中的 Commons 证据包括来源页、页面修订号、上传时间、文件散列、上传者、作者、署名与许可线索。保留网页证据和当前下载副本的两个字节摘要。缩略图下载前后核对文件版本，下载原件则验证提供方 SHA-1。

编辑对照文件版本、用途、原出处与许可后，将报告对应条目的 `href` 和 `approval` 原样带入批准文件。下面的占位值须替换为实际的摘要。

```json
{
  "format": "shuyu-media-approvals-v1",
  "images": [
    {
      "href": "https://commons.wikimedia.org/wiki/File:JackHills_Location.jpg",
      "approval": "<报告中的摘要>",
      "kind": "documentary",
      "credit": "NASA Earth Observatory · 公版，来源及许可见 Commons 文件页。"
    }
  ]
}
```

`credit` 写入已核对的署名、许可、来源及必须披露的处理说明。`register` 会验证批准绑定的图片、来源版本和稿件引用，再生成可交给编译器使用的复核文件。它保留现有书目复核字段，对已批准的同链接更新图片元数据。编译器将实际 WebP 写入本书 `media/`，生成 `assets/figures` 和引用。缓存与授权复核文件继续随私有稿包保留。单独将候选书稿复制到隔离馆藏运行 `pnpm content:check --content <馆藏目录>`。

### 缓存、重试与高清

- 默认请求 2400 像素，`--width` 支持 1600 至 4800。优先用尺寸适合的原图，过大的原图尝试 Commons 服务端栅格副本。用 Sharp 核实内容和解码格式，按长边缩放，加工为单帧 WebP。带透明通道或来自 PNG 的转换使用无损 WebP。
- 单图读取上限 24 MiB，解码上限 3600 万像素，单批最多 32 个请求及 256 MiB 下载数据。下载只访问 Wikimedia 的 HTTPS API 与图片域名，每次跳转重新检查目标。超额或不支持的源材可先在受控图像工具中处理，按实际来源作为本地附件重新交接。
- 转换缓存按原字节摘要和尺寸查找，图片以加工后字节摘要命名。不同稿件可用同一缓存，各自保留已批准的署名和来源。启用 `--refresh` 核对 Commons 最新版本。版本变化时记录上一快照，同字节可复用，新的证据与图像采用各自对应的批准。默认使用已核对字节的缓存快照。正式使用前按需要刷新来源。
- 部分失败时，`prepare` 记录逐图状态并保存已成功项。用同一缓存和新的报告文件重试。必需图片缺失、未核对或批准过期时，登记仍待处理。可选图片可继续追加。编译器仍检查正文实际引用的每张图片。
- 成功生成相应阶段产物退出为 0。核心图片仍有缺项退出为 2，用法或非法输入退出为 1；逐图详情在媒体报告中。媒体登记的 `ready` 表示复核文件已写出，完整交稿还需通过作者稿编译和馆藏检查。
