// 구글 시트(Apps Script 웹 앱) 주소. Code.gs를 고친 뒤 '배포 관리 → 새 버전'으로 배포하면 주소는 그대로예요.
export const API_URL =
  'https://script.google.com/macros/s/AKfycbzXVqNMwsIEPAPvVAfIsIbdZeNuDtKjWHRUc85ob7zmmnaBBdsLGDBKW__JrUGqjUIaAA/exec';

// 화면을 보고 있을 때 다른 사람의 변경을 불러오는 간격 (기획안 '동기화 규칙')
export const SYNC_INTERVAL_MS = 30 * 1000;

// Supabase (2차 로그인, 12.05) — 앱에 들어가 공개돼도 되는 값만 (비밀 키는 절대 여기 넣지 않기)
// 주소에 ?beta가 있을 때만 사용 (2단계 · 시험용). 6단계에서 모두 옮긴 뒤 기본으로 바꿔요
export const SUPABASE_URL = 'https://syrmuomgxwdljhrvqwux.supabase.co';
export const SUPABASE_KEY = 'sb_publishable_xR-6QAuXAtcR6jDZNrRoxg_yQnpBREP';

// ?beta로 열었나? — 시트 대신 Supabase를 쓰고, 휴대폰 저장 칸도 따로 써요(hgb.) — 진짜 여행과 섞이지 않게
export const BETA = typeof location !== 'undefined' && new URLSearchParams(location.search).has('beta');
