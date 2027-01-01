<div align="center">
  <img src="../../apps/web/web/public/virelo-icon-512.png" alt="" width="64" height="64" />
  <h1>Virelo</h1>
  <p><strong>手元の動画を、ひとつのライブラリに。</strong></p>
  <p>手元の動画をブラウザーやデスクトップアプリで再生したり、自分のサーバーから視聴したりできます。<br />無料・オープンソース。Virelo に動画をアップロードする必要はありません。</p>
  <p>
    <a href="https://www.npmjs.com/package/virelo"><img src="https://img.shields.io/npm/v/virelo?style=flat&amp;logo=npm&amp;logoColor=white&amp;color=cb3837" alt="npm版のバージョン" height="20" /></a>
    <a href="https://www.npmjs.com/package/virelo"><img src="https://img.shields.io/npm/dm/virelo?style=flat&amp;logo=npm&amp;logoColor=white&amp;color=cb3837&amp;label=npm%20downloads" alt="npmの月間ダウンロード数" height="20" /></a>
    <a href="../../LICENSE"><img src="https://img.shields.io/npm/l/virelo?style=flat&amp;color=7c3aed" alt="ライセンス：AGPL-3.0-only" height="20" /></a>
    <a href="https://github.com/VireloHQ/Virelo/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/VireloHQ/Virelo/ci.yml?branch=main&amp;event=push&amp;style=flat&amp;logo=githubactions&amp;logoColor=white&amp;label=CI" alt="mainのCI結果" height="20" /></a>
  </p>
  <p><a href="https://www.producthunt.com/products/virelo/launches/virelo-3">Product Huntのローンチで64ポイント</a>（2026年11月）</p>
  <p><strong><a href="https://app.virelo.dev/">Web版を開く</a> · <a href="https://virelo.dev/ja/desktop#downloads">Desktop 版をダウンロード</a> · <a href="https://virelo.dev/ja/setup">npm · 自分のサーバーで使う</a></strong></p>
  <p><a href="https://virelo.dev/ja">公式サイト</a> · <a href="https://virelo.dev/ja/blog">更新情報</a> · <a href="https://github.com/VireloHQ/Virelo/issues">フィードバック</a></p>
  <p><a href="../../README.md">English</a> · <strong>日本語</strong> · <a href="zh-CN.md">简体中文</a> · <a href="ko.md">한국어</a> · <a href="ru.md">Русский</a></p>
</div>

<a href="https://virelo.dev/ja/setup"><img src="../images/readme/library.webp" alt="映画のポスターと「続きを見る」が並ぶセルフホスト版のライブラリ" width="1440" /></a>

<p align="center">セルフホスト版の画面例です。動画は付属しません。<a href="../images/readme/README.md">画像・映像の出典</a></p>

## 使い方に合わせて選ぶ

| エディション | こんなときに | アカウントとサーバー |
| --- | --- | --- |
| **Web** | インストールせず、今すぐフォルダー内の動画を見たい | 端末内の再生はどちらも不要。共有時はアカウントを設定し、タブを開いたままにします。 |
| **Desktop** | MKV などをネイティブ再生し、PC に自分用のライブラリを作りたい | 端末内の再生はどちらも不要。共有ライブラリにはログインして接続します。 |
| **npm** | ブラウザーを閉じた後も、複数の端末から同じライブラリを使いたい | 自分でサーバーを起動し、管理者アカウントを作成。視聴者ごとにアカウントとフォルダーの権限を設定します。 |

### Web 版でフォルダーを開く

[Virelo Web](https://app.virelo.dev/) で動画フォルダーを選び、読み取りを許可します。ライブラリとサムネイルはブラウザーのプロファイルに保存されます。フォルダーへのアクセス方法や再生できる形式はブラウザーによって異なります。公開 Web 版では端末内でサムネイルを作成し、ポスターのオンライン検索は行いません。

別の端末で見るには、[WebRTC 共有](../../apps/web/README.md#webrtc-hosting)で共有するフォルダーを選び、視聴者のアカウントにアクセスを許可します。共有を開始したらタブを開いたままにし、視聴する端末で招待リンクを開いてログインします。

### Desktop 版でローカル動画をネイティブ再生する

[Desktop 版をダウンロード](https://virelo.dev/ja/desktop#downloads)してインストールします。Windows x64、macOS（Apple Silicon・Intel）、Ubuntu 24.04 x64 に対応しています。ファイルをドロップすると libmpv で再生でき、**フォルダを追加** からライブラリを作れます。Node.js のセットアップは不要です。

Desktop のローカルライブラリは Web 版やサーバーのライブラリとは別です。ローカルに追加したフォルダーは自動で共有されません。

- **サーバーに接続** を選び、既存のサーバーのアドレスか WebRTC の招待リンクを入力します。
- **ローカルサーバー → 起動して接続** で内蔵サーバーを起動できます。管理者を設定し、共有したいフォルダーをサーバー側に追加します。初期状態ではこの PC からのみ接続できます。

### npm 版で共有ライブラリを運用する

Node.js 22.23.4 以降の 22 系、24.22.1 以降の 24 系、または 26.12.1 以降の 26 系が必要です。動画フォルダーでターミナルを開き、次を実行します。

```sh
npx virelo --here
```

`--here` は今回の起動中だけ現在のフォルダーを追加します。登録済みのライブラリだけを使う場合は `npx virelo` を実行します。

サーバーを起動した PC で、ターミナルに表示された localhost のアドレスを開き、最初の管理者を作成します。ライブラリを追加し、ユーザーごとにアクセス権を設定します。初期状態ではこの PC からのみ接続できます。他の端末から視聴するには、[セットアップガイド](https://virelo.dev/ja/setup)に沿って信頼できるネットワーク内で接続を許可し、サーバーを起動したままにします。インターネットには直接公開しないでください。

### プライバシー

動画の原本は端末やサーバーに残ります。共有時は許可した視聴者に動画が配信されます。サーバーでオンラインメタデータを有効にすると、作品情報やポスターの検索にタイトルが外部サービスへ送信されます。 [サーバーのプライバシーについて（英語）](../../apps/server/PRIVACY.md)

**各エディションのマニュアル（英語）** · [Web](../../apps/web/README.md) · [Desktop](../../apps/desktop/README.md) · [npm](../../apps/server/README.md)

## できること

- 動画の続きや、途中まで見たキュー・プレイリストを再開する。
- ライブラリの検索、お気に入り登録、プレイリストの作成、キューのシャッフル。
- 手元の縦動画を「ショート動画」でスワイプしながら見る。
- 字幕・音声トラック・再生速度を変える。対応する動画では音量の自動調整も使えます。
- 動画やショート動画を再生したまま、ほかのページを開く。ミニプレイヤーは画面の隅へドラッグでき、カーソルを合わせるかタップすると操作ボタンが出ます。

アプリの言語は **設定 → 表示設定 → 言語** で変更できます。[対応言語と翻訳について（英語）](../LOCALIZATION.md)

<img src="../images/readme/player.webp" alt="Sintelの再生画面。シークバー、キュー、音量、全画面の操作が表示されている" width="1440" />

<p align="center">再生画面のデモ：<a href="https://durian.blender.org/">Sintel</a>、© Blender Foundation · <a href="https://creativecommons.org/licenses/by/3.0/">CC BY 3.0</a></p>

## 不具合報告・機能提案

再生やライブラリの整理で困ったことがあれば、[不具合を報告](https://github.com/VireloHQ/Virelo/issues)するか、[機能のアイデアを共有](https://github.com/VireloHQ/Virelo/discussions)してください。また使いたいと思ったら、[GitHubでスターを付ける](https://github.com/VireloHQ/Virelo/stargazers)と後から見つけやすくなります。

<details>
<summary><strong>開発</strong></summary>

Node.js 22系の22.23.4以降、24系の24.22.1以降、または26系の26.12.1以降を使用してください。リポジトリのルートで実行します。

```sh
npm ci
npm run check
```

- Web — `npm run build -w apps/web`
- Desktop — [`npm run build:desktop`](../../apps/desktop/README.md#development)
- npm — `npm run build -w apps/server`

[構成](../workspace.md) · [コントリビュート](../../CONTRIBUTING.md) · [リリース手順](../releasing.md)（いずれも英語）

</details>

---

Vireloのプレイヤーとサーバーは [AGPL-3.0-only](../../LICENSE) です。第三者のコードや画像には各素材のライセンスが適用されます。[スクリーンショットの出典](../images/readme/README.md)を参照してください。[公式サイト](https://virelo.dev/ja)は別リポジトリで管理しています。保存先、アクセス権、リリース時期はエディションごとに異なります。
