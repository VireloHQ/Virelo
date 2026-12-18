<div align="center">
  <img src="../../apps/web/web/public/virelo-icon-512.png" alt="" width="64" height="64" />
  <h1>Virelo</h1>
  <p><strong>手元の動画を、ひとつのライブラリに。</strong></p>
  <p>保存してある動画を、ブラウザーや自分のサーバーで整理して再生できます。<br />無料・オープンソース。Vireloへのアップロードは不要です。</p>
  <p>
    <a href="https://www.npmjs.com/package/virelo"><img src="https://img.shields.io/npm/v/virelo?style=flat&amp;logo=npm&amp;logoColor=white&amp;color=cb3837" alt="npm版のバージョン" height="20" /></a>
    <a href="https://www.npmjs.com/package/virelo"><img src="https://img.shields.io/npm/dm/virelo?style=flat&amp;logo=npm&amp;logoColor=white&amp;color=cb3837&amp;label=npm%20downloads" alt="npmの月間ダウンロード数" height="20" /></a>
    <a href="../../LICENSE"><img src="https://img.shields.io/npm/l/virelo?style=flat&amp;color=7c3aed" alt="ライセンス：AGPL-3.0-only" height="20" /></a>
    <a href="https://github.com/VireloHQ/Virelo/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/VireloHQ/Virelo/ci.yml?branch=main&amp;event=push&amp;style=flat&amp;logo=githubactions&amp;logoColor=white&amp;label=CI" alt="mainのCI結果" height="20" /></a>
  </p>
  <p><a href="https://www.producthunt.com/products/virelo/launches/virelo-3">Product Huntのローンチで64ポイント</a>（2026年11月）</p>
  <p><strong><a href="https://app.virelo.dev/">Web版を開く</a> · <a href="https://virelo.dev/ja/setup">自分のサーバーで使う</a></strong></p>
  <p><a href="https://virelo.dev/ja">公式サイト</a> · <a href="https://virelo.dev/ja/blog">更新情報</a> · <a href="https://github.com/VireloHQ/Virelo/issues">フィードバック</a></p>
  <p><a href="../../README.md">English</a> · <strong>日本語</strong> · <a href="zh-CN.md">简体中文</a> · <a href="ko.md">한국어</a> · <a href="ru.md">Русский</a></p>
</div>

<a href="https://app.virelo.dev/"><img src="../images/readme/library.webp" alt="映画のポスターと「続きを見る」が並ぶセルフホスト版のライブラリ" width="1440" /></a>

<p align="center">セルフホスト版の画面例です。動画は付属しません。<a href="../images/readme/README.md">画像・映像の出典</a></p>

## 使い方は2つ

| | Web版 | セルフホスト版 |
| --- | --- | --- |
| 動画の場所 | 今使っている端末のフォルダー | サーバーのフォルダー |
| 視聴できる端末 | 今使っている端末 | 自宅など信頼できるネットワーク上の端末 |
| アカウント | 不要 | 管理者・ユーザーアカウント |
| 作品画像 | 端末内で生成したサムネイル | 必要に応じて作品名・ポスターをオンラインで取得 |

### ブラウザーで見る

インストールもアカウント登録も不要です。

1. **[app.virelo.dev](https://app.virelo.dev/)** を開きます。
2. 「フォルダーを選択」で動画のある場所を選び、読み取りを許可します。
3. ライブラリから動画を再生したり、プレイリストに追加したりできます。

動画は端末内に残ります。フォルダーへのアクセス方法や再生できる形式はブラウザーによって異なります。この方法では別の端末にフォルダーを共有できません。公開Web版は端末内で生成したサムネイルを使います。オンラインで作品情報を取得するには、専用の設定をしたWeb環境が必要です。

### 自分のサーバーで見る

Node.jsが必要です。対応するのは22系の22.23.4以降、24系の24.22.1以降、26系の26.12.1以降です。動画フォルダーでターミナルを開き、次を実行します。

```sh
npx virelo --here
```

サーバーを起動した端末で `localhost` を開き、最初の管理者アカウントを作ります。セルフホスト版では、ライブラリを共有したり、ユーザーごとにアクセスを設定したりできます。映画やシリーズの作品情報・ポスターは必要に応じて取得できます。インターネットに直接公開せず、信頼できるネットワーク内で使ってください。

登録済みのライブラリを使う場合は、`--here` を付けずに `npx virelo` で起動します。

[セルフホストの手順](https://virelo.dev/ja/setup) · [サーバーとCLIのリファレンス（英語）](../../apps/server/README.md) · [Web版のドキュメント（英語）](../../apps/web/README.md)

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

個別にビルドする場合は、Web版は `npm run build -w apps/web`、セルフホスト版は `npm run build -w apps/server` です。

[構成](../workspace.md) · [コントリビュート](../../CONTRIBUTING.md) · [リリース手順](../releasing.md)（いずれも英語）

</details>

---

Vireloのプレイヤーとサーバーは [AGPL-3.0-only](../../LICENSE) です。第三者のコードや画像には各素材のライセンスが適用されます。[スクリーンショットの出典](../images/readme/README.md)を参照してください。[公式サイト](https://virelo.dev/ja)は別リポジトリで管理しています。Web版とセルフホスト版では、保存先、権限、リリース時期がそれぞれ異なります。
