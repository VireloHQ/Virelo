<div align="center">
  <img src="../../apps/web/web/public/virelo-icon-512.png" alt="" width="64" height="64" />
  <h1>Virelo</h1>
  <p><strong>내 동영상 폴더를 나만의 라이브러리로.</strong></p>
  <p>브라우저나 데스크톱 앱에서 내 동영상을 재생하거나 직접 운영하는 서버에서 시청하세요.<br />무료 오픈 소스이며 Virelo에 동영상을 업로드할 필요가 없습니다.</p>
  <p>
    <a href="https://www.npmjs.com/package/virelo"><img src="https://img.shields.io/npm/v/virelo?style=flat&amp;logo=npm&amp;logoColor=white&amp;color=cb3837" alt="npm 버전" height="20" /></a>
    <a href="https://www.npmjs.com/package/virelo"><img src="https://img.shields.io/npm/dm/virelo?style=flat&amp;logo=npm&amp;logoColor=white&amp;color=cb3837&amp;label=npm%20downloads" alt="npm 월간 다운로드 수" height="20" /></a>
    <a href="../../LICENSE"><img src="https://img.shields.io/npm/l/virelo?style=flat&amp;color=7c3aed" alt="라이선스: AGPL-3.0-only" height="20" /></a>
    <a href="https://github.com/VireloHQ/Virelo/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/VireloHQ/Virelo/ci.yml?branch=main&amp;event=push&amp;style=flat&amp;logo=githubactions&amp;logoColor=white&amp;label=CI" alt="main 브랜치의 CI 상태" height="20" /></a>
  </p>
  <p><a href="https://www.producthunt.com/products/virelo/launches/virelo-3">Product Hunt 출시에서 64점</a> · 2026년 11월</p>
  <p><strong><a href="https://app.virelo.dev/">웹 앱 열기</a> · <a href="https://virelo.dev/ko/desktop#downloads">Desktop 다운로드</a> · <a href="https://virelo.dev/ko/setup">npm · 내 서버에 설치하기</a></strong></p>
  <p><a href="https://virelo.dev/ko">공식 사이트</a> · <a href="https://virelo.dev/ko/blog">업데이트</a> · <a href="https://github.com/VireloHQ/Virelo/issues">의견 보내기</a></p>
  <p><a href="../../README.md">English</a> · <a href="ja.md">日本語</a> · <a href="zh-CN.md">简体中文</a> · <strong>한국어</strong> · <a href="ru.md">Русский</a></p>
</div>

<a href="https://virelo.dev/ko/setup"><img src="../images/readme/library.webp" alt="영화 포스터와 이어 보기 목록이 표시된 셀프 호스팅 라이브러리" width="1440" /></a>

<p align="center">셀프 호스팅 라이브러리의 예시입니다. 동영상은 포함되어 있지 않습니다. <a href="../images/readme/README.md">이미지 및 영상 출처</a></p>

## 사용 목적에 맞는 버전 선택

| 버전 | 추천 용도 | 계정과 서버 |
| --- | --- | --- |
| **Web** | 설치 없이 폴더의 동영상을 바로 시청 | 로컬 재생에는 둘 다 필요 없습니다. 공유할 때는 계정을 설정하고 탭을 열어 두세요. |
| **Desktop** | PC에서 MKV 등을 네이티브 플레이어로 재생하고 개인 라이브러리 관리 | 로컬 재생에는 둘 다 필요 없습니다. 공유 라이브러리에 접속할 때는 로그인하세요. |
| **npm** | 브라우저를 닫아도 여러 기기에서 같은 라이브러리 이용 | 직접 서버를 실행하고 관리자 계정을 만드세요. 시청자별로 계정과 폴더 권한을 설정합니다. |

### Web에서 폴더 열기

[Virelo Web](https://app.virelo.dev/)에서 동영상 폴더를 선택하고 읽기를 허용하세요. 라이브러리와 미리보기 이미지는 현재 브라우저 프로필에 저장됩니다. 폴더 접근 방식과 지원 형식은 브라우저에 따라 다릅니다. 공개 웹 앱은 미리보기 이미지를 기기에서 만들며 온라인으로 포스터를 검색하지 않습니다.

다른 기기에서 시청하려면 [WebRTC 공유](../../apps/web/README.md#webrtc-hosting)를 설정하고 공유할 폴더를 선택한 뒤 시청자 계정에 접근 권한을 부여하세요. 공유를 시작한 탭을 열어 두고 다른 기기에서 초대 링크를 열어 로그인합니다.

### Desktop에서 libmpv로 재생하기

[Desktop 설치 파일](https://virelo.dev/ko/desktop#downloads)을 다운로드해 설치하세요. Windows x64, macOS(Apple Silicon 및 Intel), Ubuntu 24.04 x64를 지원합니다. 파일을 끌어 놓으면 바로 재생됩니다. **폴더 추가**로 라이브러리를 만들 수 있습니다. Node.js 설치는 필요 없습니다.

Desktop의 로컬 라이브러리는 브라우저 및 서버 라이브러리와 별개입니다. 로컬에 추가한 폴더는 자동으로 공유되지 않습니다.

- **서버 연결**에 기존 서버 주소나 WebRTC 초대 링크를 입력하세요.
- **로컬 서버 → 시작 및 연결**을 선택하면 내장 서버가 실행됩니다. 관리자를 설정하고 공유할 폴더를 서버에 따로 추가하세요. 기본적으로 이 PC에서만 접속할 수 있습니다.

### npm으로 공유 라이브러리 운영하기

Node.js 22 계열의 22.23.4 이상, 24 계열의 24.22.1 이상 또는 26 계열의 26.12.1 이상이 필요합니다. 동영상 폴더에서 터미널을 열고 다음 명령을 실행하세요.

```sh
npx virelo --here
```

`--here`는 이번 실행에만 현재 폴더를 추가합니다. 저장된 라이브러리만 불러오려면 `npx virelo`를 실행하세요.

서버 PC에서 터미널에 표시된 localhost 주소를 열고 첫 관리자 계정을 만드세요. 라이브러리를 추가하고 사용자별 권한을 설정합니다. 기본적으로 이 PC에서만 접속할 수 있습니다. 다른 기기에서 시청하려면 [설정 안내](https://virelo.dev/ko/setup)에 따라 신뢰할 수 있는 네트워크에서 접속을 허용하고 서버를 계속 실행하세요. 인터넷에 직접 공개하지 마세요.

### 개인정보 보호

원본 동영상은 기기나 서버에 남습니다. 공유 시 권한을 부여한 시청자에게 영상이 전송됩니다. 서버에서 온라인 메타데이터를 켜면 작품 정보와 포스터를 검색할 때 외부 서비스로 제목이 전송됩니다. [서버 개인정보 보호 안내(영어)](../../apps/server/PRIVACY.md)

**버전별 문서(영어)** · [Web](../../apps/web/README.md) · [Desktop](../../apps/desktop/README.md) · [npm](../../apps/server/README.md)

## 주요 기능

- 멈춘 위치에서 동영상, 재생 대기열 또는 재생목록을 이어 봅니다.
- 라이브러리 검색, 즐겨찾기, 재생목록 만들기, 대기열 무작위 재생을 지원합니다.
- ‘쇼츠’에서 내 세로 동영상을 넘기며 봅니다.
- 자막과 오디오 트랙을 바꾸고 재생 속도를 조절합니다. 지원되는 경우 음량을 일정하게 맞출 수도 있습니다.
- 다른 페이지를 둘러보는 동안 동영상이나 쇼츠를 계속 재생합니다. 미니 플레이어를 화면 모서리로 끌어 놓고, 마우스를 올리거나 화면을 터치하면 조작 버튼이 나옵니다.

언어는 **설정 → 화면 및 언어 → 언어**에서 바꿀 수 있습니다. [지원 언어 및 번역 안내(영어)](../LOCALIZATION.md)

<img src="../images/readme/player.webp" alt="Sintel을 재생 중인 Virelo 화면에 진행 바, 대기열, 음량, 전체 화면 버튼이 표시되어 있음" width="1440" />

<p align="center">재생 예시: <a href="https://durian.blender.org/">Sintel</a>, © Blender Foundation · <a href="https://creativecommons.org/licenses/by/3.0/">CC BY 3.0</a></p>

## 버그 신고 및 기능 제안

문제가 있으면 [이슈에 버그를 신고](https://github.com/VireloHQ/Virelo/issues)하거나 [토론에서 기능을 제안](https://github.com/VireloHQ/Virelo/discussions)해 주세요. Virelo가 유용했다면 [저장소에 별을 눌러](https://github.com/VireloHQ/Virelo/stargazers) 나중에 다시 찾을 수 있습니다.

<details>
<summary><strong>개발</strong></summary>

Node.js 22 계열의 22.23.4 이상, 24 계열의 24.22.1 이상 또는 26 계열의 26.12.1 이상을 사용합니다. 저장소 루트에서 실행하세요.

```sh
npm ci
npm run check
```

- Web — `npm run build -w apps/web`
- Desktop — [`npm run build:desktop`](../../apps/desktop/README.md#development)
- npm — `npm run build -w apps/server`

[저장소 구조](../workspace.md) · [기여 안내](../../CONTRIBUTING.md) · [릴리스 문서](../releasing.md) (영어)

</details>

---

Virelo 플레이어와 서버에는 [AGPL-3.0-only](../../LICENSE) 라이선스가 적용됩니다. 외부 코드와 이미지는 각자의 라이선스를 따릅니다. [스크린샷 출처](../images/readme/README.md)를 참고하세요. [공식 사이트](https://virelo.dev/ko)는 별도로 관리합니다. 버전마다 데이터 저장 위치, 접근 권한, 출시 일정이 다릅니다.
