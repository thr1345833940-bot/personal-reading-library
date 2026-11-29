# 私人运行与跨设备同步

用公开样例验证部署时，先运行 `pnpm build`。在 Bash 中输入仅供此服务使用的密码，再运行回环服务。

```bash
read -rs SHUYU_PRIVATE_PASSWORD
export SHUYU_PRIVATE_PASSWORD
pnpm private:serve
unset SHUYU_PRIVATE_PASSWORD
```

通过 `http://127.0.0.1:4188/` 打开书屿。默认用户名为 `reader`，可用 `SHUYU_PRIVATE_USER` 覆盖。端口可用 `SHUYU_PRIVATE_PORT` 调整。数据库默认位于用户目录 `.local/share/shuyu-private/personal.sqlite`。可用 `SHUYU_PRIVATE_DIRECTORY` 指定仓库与站点构建目录外的位置。

在「我的标注」点击「同步个人数据」。两个浏览器需使用同一个私人服务，各自在本机执行同步。进度、收藏、设置、标注、复习记录及语音断点按记录合并。同一记录有不同编辑时采用更新的版本，同时间戳优先保留删除记录。长期另存「导出备份」中的 JSON。

## 同一所有者的设备间访问

准备一台常开的私人主机。选定自己的 tailnet 和访问规则后，以 Tailscale Serve 反向代理回环端口，使用其 HTTPS 地址作为独立站点来源。启动书屿服务时将 `SHUYU_PRIVATE_ORIGIN` 设为该 HTTPS 来源，例如 `https://library.example.ts.net`。保留应用自己的认证。只有通过外部验收后才添加真实私人资料，验收范围见 [部署决策](DECISIONS.md)。[Tailscale Serve](https://tailscale.com/docs/features/tailscale-serve)

个人数据与模型文件存放在主机自己的用户目录。在浏览器访问新域名后，用原站导出的备份迁移现有标注和进度。私人服务关闭站点离线副本。
