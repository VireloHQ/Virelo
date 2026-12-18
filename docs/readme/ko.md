<div align="center">
  <img src="../../apps/web/web/public/virelo-icon-512.png" alt="" width="64" height="64" />
  <h1>Virelo</h1>
  <p><strong>내 동영상 폴더를 나만의 라이브러리로.</strong></p>
  <p>이미 가지고 있는 동영상을 브라우저나 내 서버에서 정리하고 볼 수 있습니다.<br />무료 오픈소스 프로젝트이며, Virelo에 파일을 업로드할 필요가 없습니다.</p>
  <p>
    <a href="https://www.npmjs.com/package/virelo"><img src="https://img.shields.io/npm/v/virelo?style=flat&amp;logo=npm&amp;logoColor=white&amp;color=cb3837" alt="npm 버전" height="20" /></a>
    <a href="https://www.npmjs.com/package/virelo"><img src="https://img.shields.io/npm/dm/virelo?style=flat&amp;logo=npm&amp;logoColor=white&amp;color=cb3837&amp;label=npm%20downloads" alt="npm 월간 다운로드 수" height="20" /></a>
    <a href="../../LICENSE"><img src="https://img.shields.io/npm/l/virelo?style=flat&amp;color=7c3aed" alt="라이선스: AGPL-3.0-only" height="20" /></a>
    <a href="https://github.com/VireloHQ/Virelo/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/VireloHQ/Virelo/ci.yml?branch=main&amp;event=push&amp;style=flat&amp;logo=githubactions&amp;logoColor=white&amp;label=CI" alt="main 브랜치의 CI 상태" height="20" /></a>
  </p>
  <p><a href="https://www.producthunt.com/products/virelo/launches/virelo-3">Product Hunt 출시에서 64점</a> · 2026년 11월</p>
  <p><strong><a href="https://app.virelo.dev/">웹 앱 열기</a> · <a href="https://virelo.dev/ko/setup">내 서버에 설치하기</a></strong></p>
  <p><a href="https://virelo.dev/ko">공식 사이트</a> · <a href="https://virelo.dev/ko/blog">업데이트</a> · <a href="https://github.com/VireloHQ/Virelo/issues">의견 보내기</a></p>
  <p><a href="../../README.md">English</a> · <a href="ja.md">日本語</a> · <a href="zh-CN.md">简体中文</a> · <strong>한국어</strong> · <a href="ru.md">Русский</a></p>
</div>

<a href="https://app.virelo.dev/"><img src="../images/readme/library.webp" alt="영화 포스터와 이어 보기 목록이 표시된 셀프 호스팅 라이브러리" width="1440" /></a>

<p align="center">셀프 호스팅 라이브러리의 예시입니다. 동영상은 포함되어 있지 않습니다. <a href="../images/readme/README.md">이미지 및 영상 출처</a></p>

## 두 가지 시작 방법

| | 웹 앱 | 셀프 호스팅 |
| --- | --- | --- |
| 동영상 저장 위치 | 지금 쓰는 기기의 폴더 | 서버의 폴더 |
| 시청할 수 있는 곳 | 지금 쓰는 기기 | 신뢰할 수 있는 네트워크의 기기 |
| 계정 | 필요 없음 | 관리자 및 사용자 계정 |
| 영화·시리즈 이미지 | 기기에서 만든 썸네일 | 필요할 때 온라인에서 제목과 포스터 검색 |

### 브라우저로 보기

앱을 설치하거나 가입할 필요가 없습니다.

1. **[app.virelo.dev](https://app.virelo.dev/)**를 엽니다.
2. ‘폴더 선택’에서 동영상 폴더를 고르고 읽기 권한을 허용합니다.
3. 라이브러리에서 동영상을 재생하거나 재생목록을 만듭니다.

파일은 기기에 그대로 남습니다. 폴더 접근 방식과 재생 가능한 형식은 브라우저마다 다릅니다. 이 방식으로는 다른 기기에 폴더가 공유되지 않습니다. 공개 웹 앱은 기기에서 만든 썸네일을 사용합니다. 온라인에서 제목과 포스터를 찾으려면 해당 기능을 설정한 웹 배포 환경이 필요합니다.

### 내 서버로 보기

Node.js 22 계열의 22.23.4 이상, 24 계열의 24.22.1 이상 또는 26 계열의 26.12.1 이상이 필요합니다. 동영상 폴더에서 터미널을 열고 실행합니다.

```sh
npx virelo --here
```

서버를 실행한 기기에서 `localhost`로 접속해 첫 관리자 계정을 만듭니다. 라이브러리를 공유하고 사용자별 접근 권한을 지정할 수 있으며, 필요한 경우 영화와 시리즈의 정보나 포스터도 가져올 수 있습니다. 인터넷에 직접 공개하지 말고 신뢰할 수 있는 네트워크에서 사용하세요.

이미 등록한 라이브러리를 사용하려면 `--here` 없이 `npx virelo`를 실행하세요.

[셀프 호스팅 안내](https://virelo.dev/ko/setup) · [서버와 CLI 문서(영어)](../../apps/server/README.md) · [웹 앱 문서(영어)](../../apps/web/README.md)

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

개별 빌드 명령은 웹 앱의 경우 `npm run build -w apps/web`, 셀프 호스팅의 경우 `npm run build -w apps/server`입니다.

[저장소 구조](../workspace.md) · [기여 안내](../../CONTRIBUTING.md) · [릴리스 문서](../releasing.md) (영어)

</details>

---

Virelo 플레이어와 서버에는 [AGPL-3.0-only](../../LICENSE) 라이선스가 적용됩니다. 외부 코드와 이미지는 각자의 라이선스를 따릅니다. [스크린샷 출처](../images/readme/README.md)를 참고하세요. [공식 사이트](https://virelo.dev/ko)는 별도로 관리합니다. 웹 앱과 셀프 호스팅 버전은 데이터 저장 위치, 접근 권한, 출시 일정이 서로 다릅니다.
