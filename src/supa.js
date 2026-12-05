// Supabase와 주고받는 함수들 (2차 로그인 · 2단계, ?beta일 때만).
// api.js(시트용)와 똑같은 모양으로 답해요 — 화면 코드는 어느 쪽인지 몰라도 돼요.
// 서버 규칙은 supabase/schema.sql 참고. 라이브러리(supabase-js) 없이 fetch로 직접 불러요:
// 빌드 없이 쓰는 앱이라 파일이 작고, 필요한 기능(보이지 않는 계정·함수 부르기·사진 올리기)이 3가지뿐이라서요.
import { SUPABASE_URL, SUPABASE_KEY } from './config.js';

const TIMEOUT_MS = 20000;
const AUTH_KEY = 'hgb.auth'; // 이 휴대폰의 보이지 않는 계정 (지우면 자리를 다시 골라야 해요)

function apiError(code, message, data) {
  const e = new Error(message);
  e.code = code;
  e.data = data;
  return e;
}

async function request(path, opts = {}) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    return await fetch(SUPABASE_URL + path, { ...opts, signal: ctrl.signal });
  } catch (e) {
    throw apiError('network', '인터넷 연결을 확인해 주세요.');
  } finally {
    clearTimeout(timer);
  }
}

// ───────── 보이지 않는 계정 (익명 로그인) ─────────

function readSession() {
  try { return JSON.parse(localStorage.getItem(AUTH_KEY)) || null; } catch (e) { return null; }
}
function writeSession(s) {
  try { localStorage.setItem(AUTH_KEY, JSON.stringify(s)); } catch (e) { /* 저장 공간 없음 */ }
}

async function authCall(path, body) {
  const res = await request('/auth/v1/' + path, {
    method: 'POST',
    headers: { apikey: SUPABASE_KEY, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok || !json.access_token) {
    throw apiError(res.status === 400 || res.status === 401 ? 'auth_invalid' : 'auth_failed', '잠시 후 다시 시도해 주세요. (로그인 준비 중)');
  }
  const s = {
    access_token: json.access_token,
    refresh_token: json.refresh_token,
    expires_at: json.expires_at || Math.floor(Date.now() / 1000) + (json.expires_in || 3600),
    user_id: json.user && json.user.id,
  };
  writeSession(s);
  return s;
}

let pending = null; // 동시에 여러 번 불러도 계정은 하나만 만들어요
/** 쓸 수 있는 출입증(토큰). 없으면 보이지 않는 계정을 만들고, 곧 만료면 새로 받아요. */
function session(forceRefresh = false) {
  if (pending) return pending;
  const s = readSession();
  const fresh = s && s.expires_at - 60 > Date.now() / 1000;
  if (s && fresh && !forceRefresh) return Promise.resolve(s);
  pending = (async () => {
    if (!s) return authCall('signup', { data: {} });
    try {
      return await authCall('token?grant_type=refresh_token', { refresh_token: s.refresh_token });
    } catch (e) {
      // 출입증이 무효가 됐을 때만 새 계정 (인터넷 문제면 그대로 실패)
      if (e.code === 'auth_invalid') return authCall('signup', { data: {} });
      throw e;
    }
  })().finally(() => { pending = null; });
  return pending;
}

// ───────── 서버 함수 부르기 ─────────

async function rpc(fn, args, retried = false) {
  const s = await session();
  const res = await request('/rest/v1/rpc/' + fn, {
    method: 'POST',
    headers: { apikey: SUPABASE_KEY, Authorization: 'Bearer ' + s.access_token, 'Content-Type': 'application/json' },
    body: JSON.stringify(args || {}),
  });
  if (res.status === 401 && !retried) {
    await session(true);
    return rpc(fn, args, true);
  }
  let json;
  try {
    json = await res.json();
  } catch (e) {
    throw apiError('bad_response', '서버 응답을 읽지 못했어요.');
  }
  if (!res.ok) throw apiError('server_error', '잠시 후 다시 시도해 주세요.', json);
  if (!json.ok) throw apiError(json.error, json.message, json);
  return json;
}

// 사진 폴더가 여행 id별이라, 초대 코드 → 여행 id를 기억해 둬요
const tripIds = {};
function remember(code, trip) {
  if (code && trip && trip.id) tripIds[code] = trip.id;
}

async function upload({ code, data, mimeType, name }) {
  let tripId = tripIds[code];
  if (!tripId) {
    const res = await rpc('load_trip', { p_code: code });
    remember(code, res.trip);
    tripId = res.trip.id;
  }
  const blob = await (await fetch(data)).blob(); // data:… 주소 → 파일
  const ext = (name || '').split('.').pop() || 'jpg';
  const path = tripId + '/' + Date.now() + '-' + Math.random().toString(36).slice(2, 8) + '.' + ext;
  const send = async (s) => request('/storage/v1/object/photos/' + path, {
    method: 'POST',
    headers: { apikey: SUPABASE_KEY, Authorization: 'Bearer ' + s.access_token, 'Content-Type': mimeType || 'image/jpeg' },
    body: blob,
  });
  let res = await send(await session());
  if (res.status === 401) res = await send(await session(true));
  if (!res.ok) {
    if (res.status === 413) throw apiError('too_large', '사진이 너무 커요. 8MB 이하로 올려 주세요.');
    throw apiError('upload_failed', '사진을 올리지 못했어요. 다시 시도해 주세요.');
  }
  return { ok: true, url: SUPABASE_URL + '/storage/v1/object/public/photos/' + path, warning: '' };
}

export const supaApi = {
  ping: async () => { await session(); return { ok: true, message: '함께 가요! 연결 성공 (beta)' }; },
  // 이 계정이 자리를 가진 여행들 (예전처럼 휴대폰에 기억한 코드를 보낼 필요가 없어요)
  trips: async () => {
    const res = await rpc('my_trips');
    res.trips.forEach((t) => remember(t.code, t.trip));
    return { ...res, missing: [] };
  },
  load: async (code) => {
    const res = await rpc('load_trip', { p_code: code });
    remember(code, res.trip);
    return res;
  },
  createTrip: async ({ trip, members }) => {
    const res = await rpc('create_trip', { p_trip: trip, p_members: members });
    remember(res.code, res.trip);
    return res;
  },
  save: ({ code, table, row, baseUpdatedAt, force }) =>
    rpc('save_row', { p_code: code, p_table: table, p_row: row, p_base: baseUpdatedAt || null, p_force: !!force }),
  remove: ({ code, table, id }) => rpc('set_deleted', { p_code: code, p_table: table, p_id: id, p_deleted: true }),
  restore: ({ code, table, id }) => rpc('set_deleted', { p_code: code, p_table: table, p_id: id, p_deleted: false }),
  toggleDone: ({ code, id, done }) => rpc('toggle_done', { p_code: code, p_id: id, p_done: !!done }),
  reorder: ({ code, table, ids, day }) =>
    rpc('reorder', { p_code: code, p_table: table, p_ids: ids, p_day: day ? Number(day) : null }),
  upload,
  // 3단계 · 들어오기 (B1 자리 고르기 · B2 새 멤버 · B5 새 폰에서 예전 자리 다시 고르기)
  preview: (code) => rpc('trip_preview', { p_code: code }),
  claim: ({ code, memberId, takeover }) => rpc('claim_seat', { p_code: code, p_member_id: memberId, p_takeover: !!takeover }),
  joinNew: ({ code, member }) => rpc('join_as_new', { p_code: code, p_member: member }),
};
