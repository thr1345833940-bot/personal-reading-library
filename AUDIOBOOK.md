# 有声阅读生产 V0.1

流水线从正式馆藏的阅读器正文生成分章、分语种音轨。合成和对齐在本机离线运行。正文、音频资产和上架索引有各自的版本。

## 本机入口

使用 Node 24、锁定的 pnpm 11、FFmpeg，以及已经安装模型的 Qwen 本机启动器。Mac 工具链和模型恢复方式见 dev-context 的 `setup/qwen3-tts.md` 与 `setup/speech-timeline.md`。从书屿根目录运行。

```sh
export SHUYU_TTS_LAUNCHER="$HOME/Documents/ChatGPT/开发/qwen3-tts-local/tts"
export SHUYU_AUDIO_ROOT="/absolute/path/outside/this/repository"
git fetch origin main
pnpm install --frozen-lockfile
pnpm audiobook scan --series earth-deep-time
```

每条命令先构建馆藏，沿用 Markdown 编译器、语义区块和阅读器的可见文本。扫描以本地 `origin/main` 中存在的章节源文件确定正式馆藏范围。预览构建完成后，可检查网络对应的 Pages 运行记录来确定实际在线版本，或者用 `--published-ref <已部署提交>` 固定扫描基线。日文只选语义区块齐全、登记为当前中文版本的章节。

## 单篇本地自动生产

地质系列第 2 篇《一粒沙里的冥古宙》的中文试点使用一条命令。从书屿根目录运行。

```sh
~/Developer/workspace/mac-workstation-setup/dev-local node24 \
  pnpm audiobook local hadean-zircon-water/main:zh
```

`local` 接收一个精确的 `书目/章节:语种`。它对照 `origin/main` 的正文版本，也可用 `--published-ref` 固定到已部署的提交。由本机 9B 从该书登记的候选读法中选择，回执保存在输出目录。随后依次生成音频、对齐、准备本地预览资源及验证浏览器播放和同步。预览默认使用回环端口 4188，可用 `--port` 选择其他端口。

相同命令和输出目录可续跑。工作目录默认位于 `~/Documents/ChatGPT/开发/mac-workstation-local/shuyu-audio/`；可用 `--output` 指定外部绝对目录。试点读法配置见 [地质第 2 篇读法](scripts/audiobook-readings/hadean-zircon-water.zh.json)。回执的读法键对应阅读器正文，替换只应用于朗读计划。使用本机 9B 试点的默认安装路径，也可用 `SHUYU_LLM_ASSIST` 指定已有适配器，或用 `SHUYU_LLM_PYTHON` 选择 Python。

日文使用同一入口，将选择器改为 `hadean-zircon-water/main:ja`。每个语种的候选读法单独维护；地质第 2 篇日文见 [日文读法候选](scripts/audiobook-readings/hadean-zircon-water.ja.json)。若默认预览端口已由另一语种使用，可传 `--port 4189` 等空闲端口。

成功时命令输出预览地址，并在作业目录保存 `preview-check.json`。可在同一台 Mac 的浏览器打开地址人工检查。如需停止预览，先核对 `preview-check.json` 中记录的 PID 和当前进程的命令行，再结束对应的 `audiobook-preview.mjs` 服务。生成失败时先找终端末尾、`state/`、`last-run.json` 或 `llm-*.log` 中相应阶段的证据。正常作业由脚本执行，Codex 用于调用与异常复盘。

## 新音轨优先用固定参考

《地球如何成为一颗行星》的中日整篇试听通过后，后续长篇采用这套方案。每个语种使用同语种的参考 WAV 与逐字稿。本机已选定的中日两组都是离线合成短样，保存在 Qwen 本地安装的 `reference-presets/shuyu`。其他机器可以在仓库外准备等效的干净参考。目录中的 `zh.wav` 与 `zh.txt` 对应中文，`ja.wav` 与 `ja.txt` 对应日文。保留 WAV 和逐字稿配对，换参考后先做短样试听。

```sh
export SHUYU_AUDIO_REFERENCE_DIR="$HOME/Documents/ChatGPT/开发/qwen3-tts-local/reference-presets/shuyu"
pnpm audiobook scan --series earth-deep-time
pnpm audiobook generate earth-became-a-planet/main:zh earth-became-a-planet/main:ja
pnpm audiobook check earth-became-a-planet/main:zh earth-became-a-planet/main:ja
```

使用环境变量或给各条命令传 `--reference-dir <目录>`。固定参考配置使用 Qwen3-TTS Base 1.7B 8bit、原生批大小 3、`temperature=0.35`、`top_k=20`、`top_p=0.85`。合成优先按自然段，较长段落按约 192 个正文字符的窗口切开，之后通过 ForcedAligner 保留逐句定位。生成、重试、增量、复查及待发布准备均使用同一份参考配置。参考音频摘要与逐字稿进入本地缓存身份，不随发布目录上传。

复现 V0.1 旧音轨时，在未设置 `SHUYU_AUDIO_REFERENCE_DIR` 的环境运行下节命令，沿用旧 CustomVoice 配置和已有版本。正式发布仍按本页发布流程处理。

## 命令

书目选择器接受 `书目ID`、`书目ID/章节ID` 或带语种的 `书目ID/章节ID:zh`、`书目ID/章节ID:ja`。可一次提供多个选择器，或按 `--series ID` 筛选。全库操作要求显式传 `--all`。

```sh
# 保存精确的正文和分段计划
pnpm audiobook plan geologic-time-readable/main:zh

# 批量生成明确选择的阶段样本
pnpm audiobook generate geologic-time-readable:zh earth-became-a-planet:zh geologic-time-readable:ja

# 对失败音轨重试。中断后也可以重跑相同的 generate
pnpm audiobook retry geologic-time-readable:zh

# 正文编辑后更新计划与音轨。复用正文未变的分段
pnpm audiobook update geologic-time-readable:zh

# 重查已有成品的时间轴、正文版本、MP3 校验值与解码长度
pnpm audiobook check geologic-time-readable:zh earth-became-a-planet:zh geologic-time-readable:ja

# 在输出目录准备静态文件。本地正文必须匹配已上架基线
pnpm audiobook prepare geologic-time-readable:zh earth-became-a-planet:zh geologic-time-readable:ja
```

生成、更新和重试执行同一可恢复生产流程。停止后用相同的外部目录和选择器续跑。出现失败时查看 `state/<book>/<chapter>/<lang>.json` 的 `missing`，定位区块、正文偏移与失败阶段。完成的 WAV 片段按 SHA-256 校验复用。单进程锁保护同一输出目录。合成批次失败后按片段重试，对齐未过门槛时重新合成该片段，并再对齐一次。单轨仍有未通过的片段时，该轨退出失败且保留成功缓存。

| 文件 | 内容 |
| --- | --- |
| `plan-*.json` | 已部署范围、正文版本、朗读文本和字符映射 |
| `cache/` | 独立分段 WAV、校验值、声学统计、模型字符或词时间 |
| `state/<book>/<chapter>/<lang>.json` | 末次状态、版本、缓存重用数、时长和错误 |
| `last-run.json` 和 `runs/` | 末次运行和历史回执。保存配置与模型修订号、运行用时、机器可读的各轨结果 |
| `versions/` | 同一计划下可复检的主 WAV、96 kbps MP3 和时间轴 |
| `release/` | 静态托管输入，包含 MP3、小型索引、播放器句级时间轴与完整对齐时间轴 |

审听遇到误读时可用 `--readings /absolute/path/readings.json` 提供按语种的精确文本替换。例如 `{"zh":{"CAI":"西诶艾"},"ja":{"Wi-Fi":"ワイファイ"}}`。较长的键优先，替换值仍映射到原术语。只有朗读稿受到替换的片段会重新生成。后续 `update`、`retry`、`check`、`prepare` 使用同一份读法表。

## 时间轴、增量与人工复核

- 正文采用阅读器已编译的可见文本，脚注符号、脚注正文、Ruby 注音、KaTeX 公式和图注沿用阅读器锚点的排除规则。章节标题由播放器界面展示。段落内按标点及长度切分，规范化数字、年份、十进制、部分单位和停顿符号。技术缩写和专名仍需抽听。
- 生产计划使用半开区间 `[start,end)`，以正文区块的 UTF-16 偏移与网页锚点对齐，结构包括 `block`、`paragraph`、`cues` 与 `units`。模型返回的朗读文本码点区间先回映正文，再加上拼接采样点偏移。断点时间和高亮基于 24 kHz 主音轨。浏览器播放 MP3，准备前验证解码长度。
- 合成片段身份包含规范化文本、语种、音色、风格、模型修订、依赖与推理设置。新稿的正文偏移或顺序可以变化，复用片段的声音和局部时间，重新计算全局轨道和锚点。前端校验所有语义区块的顺序和正文修订号。续听位置按章节、语种和实际音轨版本保存于本机浏览器。
- 质检检查有效声波、静音、爆音、生成长度、模型长度上限、塌缩对齐和解码完整性。强制对齐可以在误读或漏读时给出表面合理的时间轴。正式上架前复核技术数字、缩写、专名、极短句及句子边界。现有选区和链接继续保有原交互。有成品的章节从页眉耳机或标题下的「有声阅读 · 预生成音轨」打开播放器。段落按钮直接定位，点击普通正文跳到对应句。需要浏览器或本机即时语音时，在播放器内选「切换到即时朗读」。

## 本地预览和发布边界

```sh
VITE_SHUYU_AUDIO_BASE=/audio/ pnpm build
node scripts/audiobook-preview.mjs "$SHUYU_AUDIO_ROOT/release" dist 4183
pnpm exec playwright test --config playwright.audiobook.config.ts
```

测试预览在 `http://127.0.0.1:4183/`。Android USB 测试可通过 `adb reverse tcp:4183 tcp:4183` 访问相同 URL，测试结束后移除反向转发。预览服务只绑定回环，支持字节范围请求。

预留方案是用户批准的现有静态托管或独立对象存储。应支持 HTTPS、`audio/mpeg`、`application/json` 和 Range 206。异源索引和时间轴需允许站点 Origin 的 CORS。先上传 `editions/<hash>/` 的不可变资源并核对校验值、可播放性与 Range，再更新 `catalog/<book>/<chapter>/<lang>.json`。版本目录可长期缓存，小索引短缓存，回退时恢复旧索引。无索引、版本过期或外部服务异常时，阅读器保持已有语音朗读入口。构建时没有 `VITE_SHUYU_AUDIO_BASE` 就不会请求音频服务。

经授权试播的音轨登记在 [公开音频包清单](content/audiobook-release.json)。本次包括《地球如何成为一颗行星》和《一粒沙里的冥古宙》的中日版本。音频包保存在 GitHub Release。正式 Pages 构建核对 SHA-256 后将它们复制到同站相对路径 `./audio/`，并将音频、索引和时间轴纳入上线字节核对。Git 中只存放清单和代码。

本机可下载清单中的 ZIP 到同一目录，再用 `SHUYU_AUDIO_ARCHIVES=/absolute/path/to/archives pnpm build` 重建试播版。保留 ZIP 文件名和字节。更新音轨时先准备和校验新包，再以新 Release 版本和摘要更新清单。正式上架仍按[出版规范](content/PUBLISHING.md)核对授权范围。
