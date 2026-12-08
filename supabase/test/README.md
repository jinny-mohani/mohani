# 데이터베이스 시험 (가짜 친구로 서버 규칙 확인)

이 작업 환경의 PostgreSQL 16으로 Supabase를 흉내 내서 `schema.sql`을 시험해요.
`stub.sql`은 Supabase에만 있는 것(auth.users · auth.uid() · storage)을 가짜로 만들어요.

```bash
pg_ctlcluster 16 main start
mkdir -p /tmp/hgdb && cp supabase/schema.sql supabase/test/*.sql /tmp/hgdb/ && chmod -R a+rX /tmp/hgdb
cd /tmp && su postgres -c "psql -qc 'drop database if exists hg' -c 'create database hg'"
su postgres -c "psql -q -v ON_ERROR_STOP=1 -d hg -f /tmp/hgdb/stub.sql -f /tmp/hgdb/schema.sql"
su postgres -c "psql -q -d hg -f /tmp/hgdb/test.sql"
su postgres -c "psql -q -d hg -f /tmp/hgdb/test-import.sql"   # 6단계 시트 옮기기
su postgres -c "psql -q -d hg -f /tmp/hgdb/test-trip-delete.sql"   # 12.07 여행 삭제
```

확인하는 것: 표 직접 접근 막힘 · 로그인 없으면 거절 · 외부인은 코드만으로 내용 못 봄 ·
남의 개인 체크 리스트 못 보고 못 고침 · 연결한 자리는 못 가져감 · 연결 안 한 자리는 확인 후 가져감 ·
동시 수정 충돌 · 날짜 줄이면 일정 이동 · 지우기(혼자 쓰던 여행은 통째로, 개인 항목 삭제, 자리는 '떠난 친구') · 지우기 미리보기 · 혼자 여행 사진 권한.

## 실제 Supabase에서 시험 (`live.mjs`)

보이지 않는 계정 3개(지니·민지·외부인)를 실제로 만들어 같은 규칙과 사진 올리기를 확인하고, 끝나면 계정을 지워요.
시험 여행 1개('[시험]'으로 시작)와 1px 사진은 남아요 — 데이터 옮기기(6단계) 때 정리.

```bash
NODE_USE_ENV_PROXY=1 NODE_EXTRA_CA_CERTS=/root/.ccr/ca-bundle.crt node supabase/test/live.mjs
```

## 앱 코드로 실제 Supabase 시험 (`beta-app.js`, 2단계)

브라우저에서 `?beta`로 앱을 열고 `src/api.js`를 그대로 불러 기능 10개와 홈 화면을 확인해요. 끝나면 시험 계정을 지워요(여행은 '[시험]'으로 남음).

```bash
python3 -m http.server 8123 --bind 127.0.0.1 &
NODE_USE_ENV_PROXY=1 NODE_EXTRA_CA_CERTS=/root/.ccr/ca-bundle.crt node supabase/test/beta-app.js
```

## 자리 고르기 흐름 (`beta-join.js`, 3단계)

브라우저 4개(지니 · 민지 · 민지 새 폰 · 하늘)로 B1 자리 고르기 → B5 새 폰에서 가져오기 → B2 새 멤버를 실제 Supabase에서 확인해요. 화면은 임시 폴더에 `beta-join-B1.png` 등으로 저장. 끝나면 시험 계정을 지워요.

```bash
NODE_USE_ENV_PROXY=1 NODE_EXTRA_CA_CERTS=/root/.ccr/ca-bundle.crt node supabase/test/beta-join.js
```

## 계정 연결 화면 (`beta-link.js`, 4단계)

권하기 시트(A4·B4), 내 정보(C1·C4), 시작 화면 불러오기(B6), 구글 화면으로 넘어가기, 돌아온 경우(이미 연결된 구글 · 잘못된 코드)를 확인해요. 실제 구글 로그인은 사람이 해야 해서 빼요.

```bash
NODE_USE_ENV_PROXY=1 NODE_EXTRA_CA_CERTS=/root/.ccr/ca-bundle.crt node supabase/test/beta-link.js
```

## 내 정보 지우기 (`beta-delete.js`, 5단계)

지니(혼자 여행 + 사진 1장, 함께 여행)와 민지(함께 여행에 들어옴)를 만들고, 지니가 C3 화면에서 지우기 → 혼자 여행·사진 삭제, 함께 여행은 남고 지니 자리는 '떠난 친구', 민지는 그대로 쓰는지 확인해요. 끝에 민지 계정도 지워요(남은 시험 데이터 없음). `patch-5-delete.sql`을 Supabase에서 실행한 뒤에 돌려요.

```bash
NODE_USE_ENV_PROXY=1 NODE_EXTRA_CA_CERTS=/root/.ccr/ca-bundle.crt node supabase/test/beta-delete.js
```

## 갈아타기 (`cutover.js`, 6단계)

앱 스위치(`SUPABASE_ON`)를 켠 날을 흉내 내요(저장 칸은 진짜 여행과 같은 `hg.`). ① 시트 시절 '내 프로필' 기억만 있는 폰 → 자리가 저절로 다시 묶여 바로 홈 ② 같은 기억의 다른 브라우저 → 자리 고르기 ③ 예전 앱이 읽기 전용 시트에 저장 → '새로 열기' 알림. 끝나면 시험 계정·여행을 지워요.

시트 쪽(`lockForMove` · `exportForSupabase`)은 `node apps-script/test/run.js`가 확인해요. `EXPORT_TO=/tmp/hgdb/export.sql`을 붙이면 만든 SQL 파일을 저장해서 로컬 DB에 넣어 볼 수 있어요.

```bash
NODE_USE_ENV_PROXY=1 NODE_EXTRA_CA_CERTS=/root/.ccr/ca-bundle.crt node supabase/test/cutover.js
```

## 여행 삭제 화면 (`tests/trip-delete.js`, 12.07)

가짜 시트로 개설자 삭제 → 확인 창 → 시작 화면 + 되돌리기, 친구에겐 버튼 없음, 지운 뒤 친구 화면('여행이 삭제됐어요')을 확인해요. `node tests/trip-delete.js [캡처 폴더]`

## 여행 삭제 실제 Supabase (`trip-delete-live.js`, 12.07)

친구는 못 지움 · 개설자 삭제 → 친구는 '여행이 삭제됐어요' · 개설자 목록에서 빠짐 · 되살리기. 끝나면 시험 계정·여행을 지워요. `patch-7-trip-delete.sql` 실행 뒤에 돌려요.
