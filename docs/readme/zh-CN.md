<div align="center">
  <img src="../../apps/web/web/public/virelo-icon-512.png" alt="" width="64" height="64" />
  <h1>Virelo</h1>
  <p><strong>把手头的视频整理成自己的媒体库。</strong></p>
  <p>在浏览器、桌面应用或自己的服务器上观看本地视频。<br />免费开源，无需向 Virelo 上传视频。</p>
  <p>
    <a href="https://www.npmjs.com/package/virelo"><img src="https://img.shields.io/npm/v/virelo?style=flat&amp;logo=npm&amp;logoColor=white&amp;color=cb3837" alt="npm 版本" height="20" /></a>
    <a href="https://www.npmjs.com/package/virelo"><img src="https://img.shields.io/npm/dm/virelo?style=flat&amp;logo=npm&amp;logoColor=white&amp;color=cb3837&amp;label=npm%20downloads" alt="npm 每月下载量" height="20" /></a>
    <a href="../../LICENSE"><img src="https://img.shields.io/npm/l/virelo?style=flat&amp;color=7c3aed" alt="许可证：AGPL-3.0-only" height="20" /></a>
    <a href="https://github.com/VireloHQ/Virelo/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/VireloHQ/Virelo/ci.yml?branch=main&amp;event=push&amp;style=flat&amp;logo=githubactions&amp;logoColor=white&amp;label=CI" alt="main 分支的 CI 状态" height="20" /></a>
  </p>
  <p><a href="https://www.producthunt.com/products/virelo/launches/virelo-3">Product Hunt 发布获 64 分</a> · 2026 年 11 月</p>
  <p><strong><a href="https://app.virelo.dev/">打开网页版</a> · <a href="https://virelo.dev/zh-CN/desktop#downloads">下载桌面版</a> · <a href="https://virelo.dev/zh-CN/setup">npm · 自托管指南</a></strong></p>
  <p><a href="https://virelo.dev/zh-CN">官网</a> · <a href="https://virelo.dev/zh-CN/blog">更新动态</a> · <a href="https://github.com/VireloHQ/Virelo/issues">反馈</a></p>
  <p><a href="../../README.md">English</a> · <a href="ja.md">日本語</a> · <strong>简体中文</strong> · <a href="ko.md">한국어</a> · <a href="ru.md">Русский</a></p>
</div>

<a href="https://virelo.dev/zh-CN/setup"><img src="../images/readme/library.webp" alt="自托管版的媒体库，显示电影海报和继续观看列表" width="1440" /></a>

<p align="center">自托管版的媒体库示例。软件不附带视频。<a href="../images/readme/README.md">素材来源</a></p>

## 选择适合你的版本

| 版本 | 适用场景 | 账号和服务器要求 |
| --- | --- | --- |
| **Web** | 无需安装，直接观看文件夹中的视频 | 本地播放两者都不需要。共享时需设置账号并保持标签页打开。 |
| **Desktop** | 在电脑上原生播放 MKV 等文件，建立私人媒体库 | 本地播放两者都不需要。访问共享媒体库时需要登录。 |
| **npm** | 关闭浏览器后，其他设备仍能访问同一媒体库 | 自行运行服务器并创建管理员账号。为每位观众设置账号和文件夹权限。 |

### Web 版：打开文件夹

打开 [Virelo Web](https://app.virelo.dev/)，选择视频文件夹并允许读取。媒体库和缩略图保存在当前浏览器配置文件中。文件夹访问方式和可播放的格式取决于浏览器。公开网页版在本地生成缩略图，不在线搜索海报。

要在另一台设备上观看，请[设置 WebRTC 共享](../../apps/web/README.md#webrtc-hosting)，选择共享文件夹并向观众账号授予权限。开始共享后保持标签页打开。观众打开邀请链接并登录即可观看。

### Desktop 版：用 libmpv 原生播放

[下载并安装桌面版](https://virelo.dev/zh-CN/desktop#downloads)，支持 Windows x64、macOS（Apple Silicon 或 Intel）和 Ubuntu 24.04 x64。拖入文件即可播放，或点击**添加文件夹**建立媒体库。无需安装 Node.js。

桌面版的本地媒体库独立于浏览器和服务器。添加本地文件夹不会自动共享。

- 在**连接服务器**中输入已有服务器的地址或 WebRTC 邀请链接。
- 选择**本地服务器 → 启动并连接**即可运行内置服务器。请设置管理员并在服务器中单独添加要共享的文件夹。默认仅允许本机连接。

### npm 版：运行共享媒体库

需要 Node.js 22.x（22.23.4 及以上）、24.x（24.22.1 及以上）或 26.x（26.12.1 及以上）。在视频文件夹中打开终端并运行以下命令。

```sh
npx virelo --here
```

`--here` 仅在本次运行期间添加当前文件夹。只需加载已保存的媒体库时，运行 `npx virelo`。

在服务器所在的电脑上打开终端显示的 localhost 地址，创建首个管理员账号。添加媒体库并设置每位用户的权限。默认仅允许本机访问。如需其他设备连接，请按[设置指南](https://virelo.dev/zh-CN/setup)在可信网络中开放访问并保持服务器运行。请勿直接暴露在公网。

### 隐私

视频原件保留在设备或服务器上。共享时，视频会传输给获准观看的用户。启用在线元数据后，服务器会将片名发送给外部服务以查询作品信息和海报。 [服务器隐私说明（英文）](../../apps/server/PRIVACY.md)

**各版本文档（英文）** · [Web](../../apps/web/README.md) · [Desktop](../../apps/desktop/README.md) · [npm](../../apps/server/README.md)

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

- Web — `npm run build -w apps/web`
- Desktop — [`npm run build:desktop`](../../apps/desktop/README.md#development)
- npm — `npm run build -w apps/server`

[仓库结构](../workspace.md) · [贡献指南](../../CONTRIBUTING.md) · [发布文档](../releasing.md)（均为英文）

</details>

---

Virelo 播放器和服务器采用 [AGPL-3.0-only](../../LICENSE) 许可证。第三方代码和素材仍适用各自的许可证，见[截图素材来源](../images/readme/README.md)。[官网](https://virelo.dev/zh-CN)单独维护。三个版本各自管理数据存储、访问权限和发布周期。
