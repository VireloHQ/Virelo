<div align="center">
  <img src="../../apps/web/web/public/virelo-icon-512.png" alt="" width="64" height="64" />
  <h1>Virelo</h1>
  <p><strong>把手头的视频整理成自己的媒体库。</strong></p>
  <p>在浏览器或自己的服务器上整理和观看已有的视频。<br />免费开源，无需向 Virelo 上传文件。</p>
  <p>
    <a href="https://www.npmjs.com/package/virelo"><img src="https://img.shields.io/npm/v/virelo?style=flat&amp;logo=npm&amp;logoColor=white&amp;color=cb3837" alt="npm 版本" height="20" /></a>
    <a href="https://www.npmjs.com/package/virelo"><img src="https://img.shields.io/npm/dm/virelo?style=flat&amp;logo=npm&amp;logoColor=white&amp;color=cb3837&amp;label=npm%20downloads" alt="npm 每月下载量" height="20" /></a>
    <a href="../../LICENSE"><img src="https://img.shields.io/npm/l/virelo?style=flat&amp;color=7c3aed" alt="许可证：AGPL-3.0-only" height="20" /></a>
    <a href="https://github.com/VireloHQ/Virelo/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/VireloHQ/Virelo/ci.yml?branch=main&amp;event=push&amp;style=flat&amp;logo=githubactions&amp;logoColor=white&amp;label=CI" alt="main 分支的 CI 状态" height="20" /></a>
  </p>
  <p><a href="https://www.producthunt.com/products/virelo/launches/virelo-3">Product Hunt 发布获 64 分</a> · 2026 年 11 月</p>
  <p><strong><a href="https://app.virelo.dev/">打开网页版</a> · <a href="https://virelo.dev/zh-CN/setup">自托管指南</a></strong></p>
  <p><a href="https://virelo.dev/zh-CN">官网</a> · <a href="https://virelo.dev/zh-CN/blog">更新动态</a> · <a href="https://github.com/VireloHQ/Virelo/issues">反馈</a></p>
  <p><a href="../../README.md">English</a> · <a href="ja.md">日本語</a> · <strong>简体中文</strong> · <a href="ko.md">한국어</a> · <a href="ru.md">Русский</a></p>
</div>

<a href="https://app.virelo.dev/"><img src="../images/readme/library.webp" alt="自托管版的媒体库，显示电影海报和继续观看列表" width="1440" /></a>

<p align="center">自托管版的媒体库示例。软件不附带视频。<a href="../images/readme/README.md">素材来源</a></p>

## 两种使用方式

| | 网页版 | 自托管版 |
| --- | --- | --- |
| 视频存放位置 | 当前设备的文件夹 | 服务器上的文件夹 |
| 在哪儿观看 | 当前设备 | 受信任网络中的设备 |
| 账号 | 不需要 | 管理员和普通用户账号 |
| 影视图片 | 在本机生成缩略图 | 可选：在线匹配片名和海报 |

### 在浏览器里看

不用安装，也不用注册。

1. 打开 **[app.virelo.dev](https://app.virelo.dev/)**。
2. 点击「选择文件夹」，找到存放视频的文件夹并允许读取。
3. 在媒体库中浏览、播放视频，或创建自己的播放列表。

视频文件保留在本机。文件夹的访问方式以及支持的格式取决于浏览器。网页版不会把文件夹共享给其他设备。公开网页版使用本机生成的缩略图；在线匹配片名和海报需要经过配置的 Web 部署。

### 在自己的服务器上看

需要 Node.js 22.x（22.23.4 及以上）、24.x（24.22.1 及以上）或 26.x（26.12.1 及以上）。在视频文件夹中打开终端，运行：

```sh
npx virelo --here
```

在运行服务器的设备上通过 `localhost` 打开 Virelo，创建第一个管理员账号。自托管版支持共享媒体库、管理用户和访问权限，还可以按需获取电影和剧集的资料与海报。请在受信任的网络内使用，不要直接暴露在公网。

已经添加过媒体库？运行 `npx virelo` 即可，无需加 `--here`。

[自托管指南](https://virelo.dev/zh-CN/setup) · [服务器与命令行参考（英文）](../../apps/server/README.md) · [网页版文档（英文）](../../apps/web/README.md)

## 主要功能

- 从上次停下的地方继续播放视频、队列或播放列表。
- 搜索媒体库、收藏视频、创建播放列表，也可以随机播放队列。
- 在「短视频」中滑动浏览自己保存的竖屏视频。
- 切换字幕和音轨，调整播放速度；在支持的情况下还可以启用音量均衡。
- 切换页面时，视频或短视频可以在迷你播放器里继续播放。把播放器拖到屏幕一角，鼠标移上去或轻点即可显示控件。

在 **设置 → 外观与语言 → 语言** 中切换界面语言。[支持的语言与翻译说明（英文）](../LOCALIZATION.md)

<img src="../images/readme/player.webp" alt="Virelo 播放 Sintel 时的界面，显示进度条、队列、音量和全屏控件" width="1440" />

<p align="center">播放示例：<a href="https://durian.blender.org/">Sintel</a>，© Blender Foundation · <a href="https://creativecommons.org/licenses/by/3.0/">CC BY 3.0</a></p>

## 问题与建议

遇到问题可以[提交错误报告](https://github.com/VireloHQ/Virelo/issues)，有想法也欢迎到[讨论区](https://github.com/VireloHQ/Virelo/discussions)交流。如果 Virelo 对你有用，可以给[仓库点个星标](https://github.com/VireloHQ/Virelo/stargazers)，下次就容易找到了。

<details>
<summary><strong>开发</strong></summary>

使用上述支持的 Node.js 版本，在仓库根目录运行：

```sh
npm ci
npm run check
```

单独构建网页版用 `npm run build -w apps/web`，构建自托管版用 `npm run build -w apps/server`。

[仓库结构](../workspace.md) · [贡献指南](../../CONTRIBUTING.md) · [发布文档](../releasing.md)（均为英文）

</details>

---

Virelo 播放器和服务器采用 [AGPL-3.0-only](../../LICENSE) 许可证。第三方代码和素材仍适用各自的许可证，见[截图素材来源](../images/readme/README.md)。[官网](https://virelo.dev/zh-CN)单独维护。网页版和自托管版各有独立的存储、权限和发布周期。
