# Virelo WebRTC の実機ベンチマーク

Windows PC の Chrome または Edge でホストし、Android の Chrome から視聴する。PC 視聴も同じコマンドで測れる。通常の Virelo と公開済みのシグナリングを使う。測定用 Node.js スクリプトの実行にアプリの改修、再ビルド、npm パッケージの追加は不要。

## 最初の1回

### 1. 動画を用意する

FFmpeg の `libx264` が使える環境で、リポジトリのルートから実行する。各クリップは36秒、24 fps、H.264 8-bit 4:2:0 / AAC。1080p は既存の監査と同じ生成条件。4K は同じパターンで解像度と目標ビットレートを変えた新しい素材。

```powershell
New-Item -ItemType Directory -Force bench-media | Out-Null
ffmpeg -hide_banner -nostdin -f lavfi -i testsrc2=size=1920x1080:rate=24 -f lavfi -i sine=frequency=440:sample_rate=48000 -t 36 -c:v libx264 -preset ultrafast -g 48 -b:v 8M -pix_fmt yuv420p -c:a aac -movflags +faststart bench-media/bench-1080p.mp4
ffmpeg -hide_banner -nostdin -f lavfi -i testsrc2=size=3840x2160:rate=24 -f lavfi -i sine=frequency=440:sample_rate=48000 -t 36 -c:v libx264 -threads 8 -preset ultrafast -g 48 -b:v 20M -pix_fmt yuv420p -c:a aac -movflags +faststart bench-media/bench-4k.mp4
Get-FileHash bench-media/*.mp4 -Algorithm SHA256
Get-ChildItem bench-media/*.mp4 | Select-Object Name, Length
ffprobe -v error -show_entries stream=codec_name,width,height,avg_frame_rate:format=duration,size,bit_rate -of json bench-media/bench-4k.mp4
```

同じファイルを全条件で使う。ファイル名、SHA-256、元ファイルのバイト数と `ffmpeg -version` の先頭行を結果と一緒に保存する。Auto の480p開始を測る場合は `ffprobe` の `bit_rate` が 4,000,000 bps より大きいことを確認する。FFmpeg のビルド差でファイルサイズやハッシュは変わり得る。

### 2. ホスト用のブラウザを開く

Node.js 22 以上を用意する。PowerShell で通常利用と分けた Edge プロファイルを起動する。Chrome を使う場合は `$vireloBenchBrowser` を Chrome の実行ファイルに変更する。

```powershell
$vireloBenchBrowser = Join-Path ${env:ProgramFiles(x86)} 'Microsoft/Edge/Application/msedge.exe'
& $vireloBenchBrowser --remote-debugging-address=127.0.0.1 --remote-debugging-port=9222 "--user-data-dir=$env:TEMP/virelo-bench-host" https://app.virelo.dev/app/settings
```

1. ライブラリに `bench-media` を追加し、フォルダの共有をオンにする。Settings → Sharing から管理者を作成し、Account Manager で素材にアクセスできる視聴用アカウントを端末ごとに作る。
2. Settings → Playback → Queue advance を **Manual next only** にする。Start hosting を選び、共有リンクかホストコードを控える。
3. ホストのタブを開いたままにし、ほかのタブは閉じる。同じ Windows PC で視聴するときは下記の別ブラウザプロファイルを使う。

全端末で同じ HTTPS オリジンを使う。公開版なら測定日と配信されたビルドの識別子を控える。特定コミットの結果として公開するなら、そのコミットをデプロイした HTTPS プレビューで `--origin https://…` を指定する。静的 Vite サーバー単体には WebRTC のシグナリングがない。

### 3. 視聴端末をつなぐ

**Android** は Chrome と Android SDK Platform-Tools（`adb`）を使う。開発者向けオプションで USB デバッグをオンにして PC を承認する。USB テザリングはオフにする。同じ Virelo オリジンのタブは1つにする。

```powershell
adb devices
adb forward tcp:9223 localabstract:chrome_devtools_remote
Invoke-RestMethod http://127.0.0.1:9223/json/list | Select-Object type,title
```

Android を追加する場合は `adb -s SERIAL forward tcp:9225 localabstract:chrome_devtools_remote` のように端末ごとにポートを割り当てる。シリアル番号は `adb devices` で確認する。USB は計測の操作に使い、動画は Wi-Fi または携帯回線を通る。

**PC視聴** では別ポートと別プロファイルを使う。2つ目のPC視聴ウィンドウが必要なら別のポートとプロファイル名で同じコマンドを実行する。Windows が同じでもホストのブラウザ CPU 集計には含まれない。端末能力や回線ごとの性能を主張するときは、別端末を優先する。

```powershell
& $vireloBenchBrowser --remote-debugging-address=127.0.0.1 --remote-debugging-port=9224 "--user-data-dir=$env:TEMP/virelo-bench-viewer" https://app.virelo.dev/app
```

## 1回の測定

対象の各視聴タブで共有リンクを開いて、サインイン画面で待つ。「Remember this device」はオフにする。

```powershell
node apps/web/scripts/bench-peer-quality.mjs --id wifi-1080-auto-01 --clip 1080p@36s --network same-wifi --quality auto --viewer Android=9223
```

1. スクリプトがサインインを案内したら、各端末で視聴用アカウントにサインインし、クリップの詳細ページを開く。タブを移動せず **Play** の手前で待つ。毎回、接続前の状態から開始する。前回の視聴ブラウザを離脱するにはサインアウトして共有リンクを開き直す。
2. 8秒間のホスト待機CPU計測が終わって `START` が表示されたら、各端末で **Play** を5秒以内に押す。スクリプトが視聴側の画質設定を指定値にしている。最後まで1×のまま再生し、操作、画質変更、シーク、タブ切替を避ける。端末の画面を点灯し続け、ホストと視聴画面を前面に置く。複数のPCウィンドウは横に並べる。
3. `virelo-bench-results/<id>.json` を確認する。接続や再生が失敗したときも保存される。前回の途中終了で再開位置が残った場合は、新しい視聴用アカウントを使う。冒頭から始まった試行を採用し、新しい `--id` で反復する。

Original は `--quality source`、4K は `--clip 4k@36s` に変更する。画質を固定した比較や切り分けでは `--quality 480` も使える。

同じPCをホストにした2視聴者の例。Android は携帯回線、PC視聴はホストと同じ Wi-Fi として記録する。

```powershell
node apps/web/scripts/bench-peer-quality.mjs --id mixed-4k-auto-01 --clip 4k@36s --network android-cellular-plus-pc-wifi --quality auto --viewer Android=9223 --viewer PC=9224
node apps/web/scripts/bench-peer-quality.mjs --compare virelo-bench-results > virelo-bench-results.csv
```

既定のセットアップ制限は120秒。再生は START から180秒。失敗や操作条件を満たさない試行の終了コードは1。Windows PowerShell 5.1 で CSV を UTF-8 にする場合は `> virelo-bench-results.csv` を `| Out-File -Encoding utf8 virelo-bench-results.csv` に変更する。終了後は測定用ブラウザを閉じ、Android のポート転送を `adb forward --remove tcp:9223` で解除する。

## 比較する条件

| 目的 | 同じWi-Fi | Androidの携帯回線 |
| --- | --- | --- |
| PC視聴の対照 | PC視聴1台、1080p / 4K、Original / Auto | PC視聴の条件を固定 |
| Android 実機 | Android 1台、1080p / 4K、Original / Auto | Android 1台、1080p / 4K、Original / Auto |
| 同時視聴 | 2人と3人で1080p / 4K、Original / Auto | 2人と3人で同じ素材と画質。端末ごとの回線を明記 |
| 過負荷時の挙動 | 3人目の画質、変換エラー、元画質への切り替えを確認 | 直結できる組み合わせで同じ確認 |

- 簡易確認は同じ Wi-Fi の Android 1台で1080pの Original と Auto を1回ずつ。比較を公開するなら各条件を5回以上、Original → Auto と Auto → Original の順を交互にする。接続できなかった試行も母数に含め、接続成功と完走を別に集計する。継続的な待ちや発熱を評価する場合は同じ設定で120秒以上の素材を追加し、実際の秒数を `--clip` に指定する。
- Wi-Fi と携帯回線を比べるときは同じ Android、ホスト、場所、素材を使う。携帯回線の試行では Android の Wi-Fi を切り、4G/5G、キャリア、電波状態、測定時刻を控える。ホストの回線は固定。Android をテザリング親機にしてホストをつなぐと別ネットワークのテスト条件が変わる。
- 同時視聴では同じ画質、同じ素材、同じ開始位置で開始する。ホストの Activity で測定対象だけが接続していることを確認する。3人試行では変換枠を取る端末が開始順で変わるので、順番を回す。2視聴者は変換枠の上限と同じで、3人目は Auto で Original にフォールバックする場合がある。視聴者数の上限は変換枠とは別。
- ホストの CPU 型番、論理CPU数、GPU、ブラウザのバージョン、電源状態、ハードウェアアクセラレーション設定、Android 機種とOS・Chrome版を記録する。比較中は電源条件を固定する。端末ごとの通信条件が異なる試行は `--network` で区別する。

## 指標と読み方

| 指標 | 取得方法 |
| --- | --- |
| 転送量 | Play クリックから終了までに視聴側が受け取った `read` と `quality` のバイナリ合計。Original と変換後を別列で出す。サムネイル、シグナリング、SCTP/DTLS/UDP/IP のオーバーヘッドや回線事業者の計上分は対象外。同一データの再リクエストは受信した回数分を含む。 |
| 再生開始 | 詳細画面の Play クリックから、再生中の動画フレームが最初に表示用に提出されるまで。`requestVideoFrameCallback` で取得。視聴セッションへの接続時間は含まない。 |
| バッファリング | 初フレーム後に発生した `waiting` から次の描画フレームまで。250 ms 以上の回数と合計を出す。再生終了やタイムアウトで解消しなかった待ちは別列。手動品質変更やシークを伴う試行は比較から外す。 |
| 実際の画質 | 最初と解像度切替時の描画フレームの短辺。Original / 480p / 360p の違いは元動画のサイズと照合する。変換要求エラー、再開要求、受信の内訳でフォールバックを確認する。 |
| ホストCPU | Chromium の DevTools `SystemInfo.getProcessInfo` で専用ホストブラウザ全体のCPU時間を約1秒ごとに採取。待機8秒と、最初のPlayから最後の再生終了までの区間内に収まるサンプルから平均とピークを出す。JSON の `*CorePct` は1論理CPUを100%とし、CSV の `*machine_pct` はマシン全体を100%とする。GPUプロセスのCPU時間は含む。GPUの処理時間は別指標。途中でプロセスが増減した区間では双方に残ったプロセスの差分を集計し、増減区間数を記録する。 |
| 接続 | ICE候補のタイプ、プロトコル、接続状態を保存。アドレスや認証情報は収集しない。シグナリング成功とメディアの直結は別で、TURNを使わないため携帯回線やNATによって接続できない場合がある。 |

- 成功率は条件ごとに `接続できた数 / 試行数` と `完走数 / 試行数` を記録する。セットアップ制限前に操作できなかった場合は接続失敗と区別する。中断や失敗はエラーとして残し、完走データの中央値には混ぜない。
- 同じ端末・素材・回線・同時視聴者数の `run_comparable=true` を比較する。転送量削減率は `1 − Autoのバイナリ転送量 / Originalのバイナリ転送量`。最初のフレーム、待ち時間、転送量は中央値と最小〜最大、CPUは各試行の平均とピークを示す。CPU値は試行単位で、視聴者ごとに複製されるので集計時は各 `run` を1行として扱う。CPUプロセス増減や大きな開始差がある回は確認する。
- `run_comparable` は完走、冒頭再生、指定した尺、画面の可視性、1×、映像バイナリ受信、全員の開始差5秒以内を検査する。実際の画質、回線、素材の同一性、操作内容は別途確認する。Auto が Original のまま完走した回も Auto の結果として残し、480pになった回数を併記する。
- 開始差とCPU区間は、各視聴端末の時刻をUSBデバッグまたはローカルDevTools経由の往復計測でPC時刻に合わせて求める。各視聴者の初フレームとバッファリングにはその端末の単調時計を使う。
- 回線全体の消費量を発表する場合は、他の通信を排除した上でルーターや端末インターフェースの受信バイト差分を別に測る。

## 既存監査と宣伝用の英文

[`audit-peer-quality.mjs`](../scripts/audit-peer-quality.mjs) はローカルの Wrangler と同じPC上の別ブラウザコンテキストを使う。390 px は画面幅のエミュレーション。1080p の合成素材を原画質の要求なしで480pに変換できること、音声、シーク、画質メニュー、共有解除などを確認する。転送チェックは再生を4×にしてバッファ末尾を待つ。バイト数にはチャンネル上のバイナリが入り、比較対象は元ファイルのサイズ。1×の開始時間、実機のバッファリング、モバイル回線、同時変換時のCPUは実機ベンチマークで測る。

シークの回帰確認では、同じ監査を自動画質と `VIRELO_TEST_ORIGINAL=1` の原画質で実行する。390 px幅で一時停止中の30秒送り、10秒戻し、連打、読み込み途中の再シークを確認し、1280 px幅で再生中の送り・戻しも確認する。位置を移動している間に再生要素がリセットされず、ホストへ意図しない0秒の進捗を送らないことを検査する。画質切替などで再読み込みが必要な場合にも、読み込み中の操作を優先する。

[PR #122](https://github.com/VireloHQ/Virelo/pull/122) の既存結果を使う短文。

> In a local Edge test, Virelo streamed a synthetic 36-second 1080p clip at Auto 480p using 6.6 MB of binary WebRTC payload, about 82% smaller than the 37.1 MB source file. Protocol overhead excluded.

実機測定後、条件と結果を埋めて使う文。

> In [N] trials on [Android model and Chrome version] over [Wi-Fi or carrier/4G/5G], Virelo’s Auto mode transferred a median of [A] MB of video payload versus [B] MB in Original mode for the same [duration] [1080p/4K] clip. [X/Y] Auto attempts connected and finished, and [Z] finished at 480p. Median time to first frame was [T] s and median time spent buffering was [U] s among completed, comparable trials. Figures exclude protocol overhead.

同様に PR はローカルの合成4K素材でも 90.8 MB の元ファイルに対して 6.6 MB のバイナリ転送を記録している。この数字を使う場合も、素材、480p、ローカル検証を明示する。「82% less mobile data」「faster startup on 5G」「4K playback uses 6.6 MB」のような表現には、それぞれに対応する計測が必要。
