# 뭐사지

생각날 때 적어두면, 정한 주기마다 안 산 것을 푸시로 알려주는 둘만의 장보기 목록.

- 화면, API, 예약 알림: Cloudflare Workers (무료 플랜)
- 저장소: 구글 시트
- 로그인: 공용 비밀번호 하나, 30일 유지

## 먼저 써보기

구글 키 없이 메모리 데이터로 실행한다. 비밀번호는 `demo`.

```
npm install
npm run demo
```

## 처음 설치하기

### 1. 구글 시트와 서비스 계정

1. [새 구글 시트](https://sheets.new)를 만든다.
2. [Google Cloud](https://console.cloud.google.com)에서 프로젝트를 만들고 [Google Sheets API](https://console.cloud.google.com/apis/library/sheets.googleapis.com)를 "사용"으로 바꾼다.
3. [서비스 계정](https://console.cloud.google.com/iam-admin/serviceaccounts)을 만든다. 역할은 주지 않아도 된다.
4. 만든 계정의 [키] 탭에서 JSON 키를 내려받는다. 이 폴더 밖에 보관한다.

### 2. 설정 파일과 시트 탭 만들기

```
npm run setup
```

키 파일 경로, 시트 주소, 비밀번호를 물어본다. 중간에 나오는 이메일 주소를 시트의 [공유]에 편집자로 추가한다. 끝나면 `npm run dev`로 실제 시트에 연결해 볼 수 있다.

### 3. Cloudflare에 올리기

무료 플랜은 예약 실행(Cron)이 계정 전체에 5개까지다. 이 앱이 1개를 쓴다.

```
npx wrangler login
npx wrangler deploy
npx wrangler secret bulk .dev.vars
```

### 4. GitHub Actions 자동 배포

`main`에 푸시하면 테스트를 통과한 뒤 배포한다. 저장소의 Settings → Secrets and variables → Actions에 두 값을 넣는다. 값이 없으면 테스트만 하고 배포는 건너뛴다.

| 이름 | 값 |
|---|---|
| `CLOUDFLARE_API_TOKEN` | Cloudflare [API 토큰](https://dash.cloudflare.com/profile/api-tokens), "Edit Cloudflare Workers" 템플릿 |
| `CLOUDFLARE_ACCOUNT_ID` | Cloudflare 대시보드의 계정 ID |

비밀번호와 구글 키는 Cloudflare에만 있고 GitHub에는 넣지 않는다.

### 5. 휴대폰

- **아이폰** (iOS 16.4 이상): Safari로 열기 → 공유 → 홈 화면에 추가 → **그 아이콘으로 열고** 로그인 → 종 모양 → 알림 받기
- **안드로이드**: Chrome으로 열고 로그인 → 종 모양 → 뭐사지 설치하기 → 알림 받기

마지막에 "테스트 알림 보내기"로 확인한다.

## 알아두기

- 시트의 `items` 탭은 직접 고쳐도 된다. 줄을 새로 적으면 숨겨진 `id` 열은 앱이 채운다. 탭 이름과 열 순서는 바꾸지 않는다.
- 비밀번호 바꾸기: `npx wrangler secret put APP_PASSWORD`. 모든 기기에서 다시 로그인해야 한다.
- `VAPID_PRIVATE_KEY`를 바꾸면 모든 기기에서 알림을 다시 켜야 한다.
- 알림이 안 오면 `npx wrangler tail`을 켜 두고 테스트 알림을 보내 오류를 확인한다.
