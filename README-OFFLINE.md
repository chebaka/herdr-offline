# herdr-offline

사내망(외부 전송 금지 환경)용 [herdr](https://github.com/herdrdev/herdr) 오프라인 빌드입니다.
upstream 기준: `herdrdev/herdr@fc0f99a` (v0.9.5, 2026-12-05)

## 무엇이 바뀌었나

herdr의 **자동** 네트워크 접근은 전부 `src/noninteractive_process.rs`의 `curl_command()` 한 곳을 거칩니다.
이 빌드는 그 함수를 존재할 수 없는 프로그램으로 바꿔서, 설정·환경변수와 관계없이 **연결 시도 자체가 일어나지 않습니다.**

| 기능 | 원본 | 오프라인 빌드 |
|---|---|---|
| 새 버전 확인 (`herdr.dev/latest.json`) | 백그라운드 자동 | 차단 + 기본값 off |
| 제품 공지 (업데이트 manifest에 포함) | 자동 표시 | 차단 |
| 에이전트 감지 카탈로그 갱신 (`herdr.dev/agent-detection`) | 백그라운드 자동 | 차단 + 기본값 off |
| `herdr update` 자가 업데이트 | GitHub Release 다운로드 | 비활성화 (안내 메시지) |
| 원격(ssh) attach 시 원격에 herdr 설치 | Release 다운로드 or 로컬 바이너리 복사 | 로컬 바이너리 복사만 |
| `herdr --version` | `herdr 0.9.5` | `herdr 0.9.5 (offline build)` |

텔레메트리/분석 코드는 원본에도 없습니다(소스 grep 확인).

**그대로 둔 것 (사용자가 직접 실행할 때만 동작):**
- `herdr plugin install <github repo>` → `git clone` 사용. 사내 GitHub 접근 정책을 따름. 쓰지 않으면 접속 없음.
- 원격 attach → 사용자가 지정한 호스트로 `ssh`.
- 패인 안의 에이전트(OpenCode, Claude Code 등)는 herdr와 무관하게 각자 통신.

변경 파일: `src/noninteractive_process.rs`, `src/config/model.rs`, `src/update.rs`, `src/main.rs`, `.github/workflows/offline-release.yml` (upstream 워크플로는 삭제).

## 설치

### 1) 바이너리 (권장)
[Releases → offline-latest](../../releases/tag/offline-latest) 에서 받기
- Windows: `herdr-offline-windows-x86_64.zip` 압축 해제 → `herdr.exe`를 PATH에 (ConPTY 동봉)
- Linux: `herdr-offline-linux-x86_64` → `chmod +x` 후 `/usr/local/bin/herdr` 등으로
- macOS(Apple Silicon): `herdr-offline-macos-aarch64`

`.sha256` 파일로 무결성 확인 가능.

### 2) 소스 빌드
Rust 1.96.1 + Zig 0.16.0 필요. 주의: 첫 빌드 때 Zig가 libghostty-vt 의존성을
`deps.files.ghostty.org`에서 받습니다(빌드 시 1회, 실행 시에는 없음). 사내에서 막히면 1)을 쓰세요.

```sh
git clone https://github.com/chebaka/herdr-offline
cd herdr-offline
cargo build --release --locked
```

## 같이 들어 있는 도구

- [`tools/html-picker`](tools/html-picker): 브라우저에서 HTML 요소를 클릭하면 선택자·HTML·요청문을 복사해 주는 북마클릿. 에이전트 패인에 붙여넣어 수정을 맡기는 용도. 네트워크 요청 없음.

## 확인 방법
```sh
herdr --version          # ... (offline build)
herdr update             # self-update is disabled in the offline build ...
```
