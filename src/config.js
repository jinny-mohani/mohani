// 구글 시트(Apps Script 웹 앱) 주소. Code.gs를 고친 뒤 '배포 관리 → 새 버전'으로 배포하면 주소는 그대로예요.
export const API_URL =
  'https://script.google.com/macros/s/AKfycbzXVqNMwsIEPAPvVAfIsIbdZeNuDtKjWHRUc85ob7zmmnaBBdsLGDBKW__JrUGqjUIaAA/exec';

// 화면을 보고 있을 때 다른 사람의 변경을 불러오는 간격 (기획안 '동기화 규칙')
export const SYNC_INTERVAL_MS = 30 * 1000;

// Supabase (2차 로그인, 12.05) — 앱에 들어가 공개돼도 되는 값만 (비밀 키는 절대 여기 넣지 않기)
export const SUPABASE_URL = 'https://syrmuomgxwdljhrvqwux.supabase.co';
export const SUPABASE_KEY = 'sb_publishable_xR-6QAuXAtcR6jDZNrRoxg_yQnpBREP';

// ★ 6단계 갈아타기 스위치 ★ 옮기는 날 true로 바꿔 배포해요 → 모두 Supabase.
// 문제가 생기면 false로 되돌려 배포하면 다시 시트를 써요 (그사이 Supabase에 쓴 내용은 시트에 없어요).
export const SUPABASE_ON = false;

// ?beta로 열었나? — 시험 주소. Supabase를 쓰고, 휴대폰 저장 칸도 따로 써요(hgb.) — 진짜 여행과 섞이지 않게
export const BETA = typeof location !== 'undefined' && new URLSearchParams(location.search).has('beta');
// Supabase를 쓰나? (갈아탄 뒤 또는 시험 주소)
export const SUPA = SUPABASE_ON || BETA;
// 휴대폰 저장 칸 이름 앞부분. 갈아탄 뒤에도 진짜 여행은 예전과 같은 hg. — 그래야 기억해 둔 '내 프로필'로 자리를 다시 묶어요
export const STORE_PREFIX = BETA ? 'hgb.' : 'hg.';
// 새로 열 때 붙일 주소 (시험 주소면 ?beta 유지)
export const HOME_QUERY = BETA ? '?beta' : '';
