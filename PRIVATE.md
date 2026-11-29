# 可选个人入口与跨设备同步

公开书库用于分享正文和配图。这个带认证的个人入口复用同一套书稿，为所有者提供个人数据同步和可选的本机神经语音。

用公开样例验证部署时，先运行 `pnpm build`。在 Bash 中输入仅供此服务使用的密码，再运行回环服务。

```bash
read -rs SHUYU_PRIVATE_PASSWORD
export SHUYU_PRIVATE_PASSWORD
pnpm private:serve
unset SHUYU_PRIVATE_PASSWORD
```

通过 `http://127.0.0.1:4188/` 打开书屿。默认用户名为 `reader`，可用 `SHUYU_PRIVATE_USER` 覆盖。端口可用 `SHUYU_PRIVATE_PORT` 调整。数据库默认位于用户目录 `.local/share/shuyu-private/personal.sqlite`。可用 `SHUYU_PRIVATE_DIRECTORY` 指定仓库与站点构建目录外的位置。

在「我的标注」点击「同步个人数据」。两个浏览器需使用同一个私人服务，各自在本机执行同步。进度、收藏、设置、标注、复习记录、编辑批注、长期写作指引及语音断点按记录合并。同一记录有不同编辑时采用更新的版本，同时间戳优先保留删除记录。长期另存「导出备份」中的 JSON。

## 同一所有者的设备间访问

准备一台常开的私人主机。选定自己的 tailnet 和访问规则后，以 Tailscale Serve 反向代理回环端口，使用其 HTTPS 地址作为独立站点来源。启动书屿服务时将 `SHUYU_PRIVATE_ORIGIN` 设为该 HTTPS 来源，例如 `https://library.example.ts.net`。保留应用自己的认证，先用测试记录验证同步接口的访问控制。[Tailscale Serve](https://tailscale.com/docs/features/tailscale-serve)

个人数据与模型文件存放在主机自己的用户目录。在浏览器访问新域名后，用原站导出的备份迁移现有标注和进度。私人服务关闭站点离线副本。

## 本机神经语音

需要 Python 3.12。在私人主机的项目目录建立独立环境并下载已固定版本的模型。下载脚本校验权重、配置和两个声线的 SHA-256。

```sh
shuyu_voice_dir="$HOME/.local/share/shuyu-voice"
python3.12 -m venv "$shuyu_voice_dir/env"
"$shuyu_voice_dir/env/bin/python" -m pip install -r scripts/voice-requirements.txt
"$shuyu_voice_dir/env/bin/python" scripts/fetch-kokoro.py "$shuyu_voice_dir/models"
export SHUYU_VOICE_PYTHON="$shuyu_voice_dir/env/bin/python"
export SHUYU_VOICE_MODELS="$shuyu_voice_dir/models"
```

带上这两个变量启动私人服务。打开播放器的「更多播放选项」，选择「本机神经语音」。中文使用 Kokoro 的 `zf_xiaoxiao`，日文使用 `jf_alpha`。正文片段发送到同一私人站点上的模型。浏览器会缓存刚生成的音频，以最近使用时间淘汰超出 48 MiB 或 240 片的条目。切换模型版本后自动使用新的缓存键，并在写入时清理旧版。缓存属于设备本地数据，清除整个站点存储前先导出标注备份。[Kokoro 模型与许可](https://huggingface.co/hexgrad/Kokoro-82M) · [Misaki 分词](https://github.com/hexgrad/misaki)

在本地复验时用同样的 Python 和模型目录设置 `SHUYU_TEST_VOICE_PYTHON` 与 `SHUYU_TEST_VOICE_MODELS`，运行 `pnpm test:e2e private.spec.ts --grep 私人语音播放器 --workers=1`。其余 CI 使用合成 WAV 验证同一条媒体播放链路。
