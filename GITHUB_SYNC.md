# 用 GitHub 同步私人笔记

适合想在电脑和手机打开公开书屿并同步笔记的读者。两台设备都从「我的标注 → GitHub 笔记同步」主动触发同步，公开书稿仍可直接访问。

## 首次连接

1. 准备一个独立的 GitHub **私有仓库**。创建时加上 README，以便建立带初始提交的默认分支。
2. 在 GitHub 创建 **Fine-grained personal access token**。仓库访问选择 **Only select repositories**，只选笔记仓库。把 **Repository permissions → Contents** 设为 **Read and write**，再选择适合你的有效期。[GitHub 令牌说明](https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/managing-your-personal-access-tokens)
3. 在书屿填写「用户名/仓库名」、令牌和你自己选定的长同步口令。同步口令至少 16 个字符，各设备使用同一个口令。点击「连接并同步」。同步口令用于加密，GitHub 令牌用于访问仓库。
4. 在其他设备打开同一个书屿网址，用同一个仓库和口令连接。标签页保持打开期间，可点「立即同步」。刷新后需要重新输入凭据，也可提前点「清除本页凭据」。

## 数据和 Git 提交

- 同步涵盖笔记、高亮、书签及它们的收藏状态，也包括给 AI 的批注和长期写作指引。阅读进度、书籍收藏、词汇及语音记录可继续通过完整备份迁移。
- 浏览器先加密，再把密文写入私有仓库默认分支的 `shuyu-notes.enc.json`。本地持久化仅记仓库名。令牌和口令由当前标签页使用，随刷新结束。请在自己管理的地方保存同步口令。
- 不同记录按 ID 合并。同一条标注的内容和收藏状态分别按各自的更新时间选定版本，因此可以保留两台设备各自做的内容修改和收藏操作。并发 Git 写入发生冲突时会重新读取并合并。没有变化时直接结束同步。
- Git 历史保留此前的加密版本。删除本地记录并同步会移除各设备的当前记录。仓库中的旧版本仍需要对应的口令解密。
- 笔记同步支持最多 4 MiB 的未加密记录。完整本地备份仍可用于日常迁移。忘记口令时可从尚存有笔记的设备导出备份，再用新的私有仓库和口令建立同步。

[GitHub 文件提交接口](https://docs.github.com/en/rest/repos/contents?apiversion=2022-11-28) · [可选自托管同步](PRIVATE.md)
