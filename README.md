# 모두의 서식 (modu_template) — GAS + GitHub Pages 버전

관리자가 **PDF나 이미지 문서**를 올리고 그 위에 **입력칸·서명칸을 드래그로 지정**해 배포하면,
사용자는 받은 주소로 접속해 **바로 문서에 글을 쓰고 서명한 뒤 제출**하는 웹앱입니다.

별도의 Node.js 서버나 유료 호스팅 없이 **Google Apps Script(GAS) + Google Drive + Google Sheets**를 백엔드로, **GitHub Pages**를 프론트엔드로 사용하여 무료로 운영할 수 있습니다.

```
프론트엔드 (GitHub Pages: public/)
  ↕ fetch (CORS Simple Request: text/plain JSON)
백엔드 (Google Apps Script: gas/code.gs)
  ├── DB: Google Spreadsheet ('모두의 서식 DB' 자동 생성)
  ├── 파일 저장소: Google Drive ('모두의 서식 데이터' 폴더 자동 생성)
  └── 알림 메일: GAS MailApp (내장 발송)
```

---

## 1단계: Google Apps Script (백엔드) 배포

1. [Google Apps Script](https://script.google.com/)에서 **새 프로젝트**를 만듭니다.
2. 기본 `code.gs` 내용을 지우고 이 저장소의 [`gas/code.gs`](gas/code.gs) 전체를 붙여넣습니다.
3. 좌측 **프로젝트 설정(⚙)** → **스크립트 속성**에서 필요 시 아래 값을 추가합니다 (모두 선택 사항):
   - `ADMIN_USERNAME` : 최초 최고 관리자 아이디 (기본값: `admin`)
   - `ADMIN_PASSWORD` : 최초 최고 관리자 비밀번호 (기본값: `changeme`)
   - `ADMIN_EMAIL` : 최초 최고 관리자 이메일
   - `APP_URL` : GitHub Pages 배포 주소 (예: `https://아이디.github.io/저장소명`) — 알림 메일의 [제출 현황 보기] 링크에 사용
   - `GOOGLE_CLIENT_ID`, `GOOGLE_API_KEY`, `GOOGLE_APP_ID` : 구글 드라이브 선택창(Picker) 사용 시
4. (선택) 상단 함수 목록에서 `setup`을 선택하고 **실행**을 눌러 구글 드라이브/스프레드시트 권한을 미리 승인합니다. (실행하지 않아도 첫 접속 시 자동 생성됩니다.)
5. 우측 상단 **배포 → 새 배포** 클릭:
   - 유형: **웹 앱**
   - 다음 사용자 권한으로 실행: **나 (본인 계정)**
   - 액세스 권한이 있는 사용자: **모든 사용자**
   - **배포** 후 발급된 **웹 앱 URL**(`https://script.google.com/macros/s/.../exec`)을 복사합니다.

> **주의:** `Code.gs`를 수정한 뒤에는 반드시 **배포 → 배포 관리 → 수정(연필 아이콘) → 새 버전**으로 다시 배포해야 반영됩니다.

---

## 2단계: 프론트엔드 연결 및 GitHub Pages 배포

### 방법 A: `config.js`에 GAS URL 고정 (권장)
1. [`public/static/js/config.js`](public/static/js/config.js) 파일을 열어 `DEFAULT_GAS_URL`에 1단계에서 복사한 웹 앱 URL을 입력합니다.
   ```js
   export const DEFAULT_GAS_URL = 'https://script.google.com/macros/s/.../exec';
   ```
2. GitHub 저장소에 push합니다.

> `DEFAULT_GAS_URL`을 비워두더라도 로그인 화면(`login.html`)에서 GAS URL을 입력해 브라우저(`localStorage`)에 저장하거나, URL 뒤에 `?gas=https://...`를 붙여 연결할 수 있습니다.

### GitHub Pages 활성화
1. GitHub 저장소의 **Settings → Pages**로 이동합니다.
2. **Source**를 **GitHub Actions**로 선택합니다.
3. `main` 브랜치에 push하면 [`.github/workflows/deploy.yml`](.github/workflows/deploy.yml)이 자동으로 `public/` 폴더를 GitHub Pages에 배포합니다.

---

## 최초 로그인

- 배포된 GitHub Pages 주소로 접속하면 `login.html`로 이동합니다.
- 기본 계정: `admin` / `changeme` (스크립트 속성에서 변경하지 않은 경우)
- 로그인 후 우측 상단 **[내 계정]**에서 비밀번호와 알림용 이메일을 변경하세요.

---

## 폴더 구조

```
gas/
  code.gs              Google Apps Script 단일 파일 백엔드 (인증, API, Sheets DB, Drive 저장소, 메일)
public/                GitHub Pages 정적 웹앱
  index.html           진입점 (로그인 여부에 따라 이동)
  login.html           관리자 로그인 (+ GAS URL 설정)
  admin.html           문서 목록 · 새 문서 만들기
  editor.html          입력칸·서명칸 드래그 편집기
  fill.html            사용자 작성 화면 (pdf-lib로 브라우저 내 PDF 생성)
  submissions.html     제출 현황 · PDF 보기/저장 · CSV 내려받기
  users.html           관리자 계정 관리 (최고 관리자 전용)
  account.html         내 계정 · 비밀번호 변경 · 테스트 메일
  static/js/config.js  GAS 웹앱 URL 설정
  static/js/common.js  GAS API 통신, pdf.js(CDN) 렌더링, 캔버스 합성
.github/workflows/
  deploy.yml           GitHub Pages 자동 배포 워크플로우
```
