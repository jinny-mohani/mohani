// Supabase와 주고받는 함수들 (2차 로그인 · 갈아탄 뒤 또는 ?beta 주소).
// api.js(시트용)와 똑같은 모양으로 답해요 — 화면 코드는 어느 쪽인지 몰라도 돼요.
// 서버 규칙은 supabase/schema.sql 참고. 라이브러리(supabase-js) 없이 fetch로 직접 불러요:
// 빌드 없이 쓰는 앱이라 파일이 작고, 필요한 기능(보이지 않는 계정·함수 부르기·사진 올리기)이 3가지뿐이라서요.
import { SUPABASE_URL, SUPABASE_KEY, STORE_PREFIX } from './config.js';

const TIMEOUT_MS = 20000;
const AUTH_KEY = STORE_PREFIX + 'auth'; // 이 휴대폰의 보이지 않는 계정 (지우면 자리를 다시 골라야 해요)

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
  // 여행 삭제 · 되살리기 (12.07, 개설자만)
  deleteTrip: ({ code }) => rpc('set_trip_deleted', { p_code: code, p_deleted: true }),
  restoreTrip: ({ code }) => rpc('set_trip_deleted', { p_code: code, p_deleted: false }),
  // 3단계 · 들어오기 (B1 자리 고르기 · B2 새 멤버 · B5 새 폰에서 예전 자리 다시 고르기)
  preview: (code) => rpc('trip_preview', { p_code: code }),
  claim: ({ code, memberId, takeover }) => rpc('claim_seat', { p_code: code, p_member_id: memberId, p_takeover: !!takeover }),
  joinNew: ({ code, member }) => rpc('join_as_new', { p_code: code, p_member: member }),
};

// ───────── 계정 연결 (4단계 · 구글 / 카카오는 다음에) ─────────
// 바깥 로그인 화면에 다녀오는 방식(OAuth). 돌아올 때 주소에 ?code=… 가 붙고, 그걸 출입증으로 바꿔요(PKCE).
// 앱 주소의 # 뒤는 화면 이동용이라, 토큰을 #에 받는 방식 대신 ?code 방식을 써요.
const OAUTH_KEY = STORE_PREFIX + 'oauth';
const USER_KEY = STORE_PREFIX + 'user';

const b64url = (bytes) => btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
async function pkcePair() {
  const verifier = b64url(crypto.getRandomValues(new Uint8Array(48)));
  const challenge = b64url(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)));
  return { verifier, challenge };
}
/** 돌아올 주소: 지금 주소에서 # 과 지난번 code·error 는 빼고 (# 화면은 따로 기억했다가 되돌려요) */
function returnUrl() {
  const u = new URL(location.href);
  ['code', 'error', 'error_code', 'error_description'].forEach((k) => u.searchParams.delete(k));
  u.hash = '';
  return u.toString();
}

/** 연결(link: 지금 계정에 구글을 붙임) 또는 불러오기(signin: 구글에 붙어 있는 계정으로 들어감) 시작 → 구글 화면으로 이동 */
export async function startOAuth(provider, mode) {
  const { verifier, challenge } = await pkcePair();
  localStorage.setItem(OAUTH_KEY, JSON.stringify({ verifier, mode, provider, hash: location.hash, at: Date.now() }));
  const q = new URLSearchParams({ provider, redirect_to: returnUrl(), code_challenge: challenge, code_challenge_method: 's256' });
  if (mode === 'signin') {
    location.assign(SUPABASE_URL + '/auth/v1/authorize?' + q);
    return;
  }
  q.set('skip_http_redirect', 'true');
  const s = await session();
  const res = await request('/auth/v1/user/identities/authorize?' + q, {
    headers: { apikey: SUPABASE_KEY, Authorization: 'Bearer ' + s.access_token },
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok || !json.url) throw apiError('link_failed', '연결을 시작하지 못했어요. 잠시 후 다시 시도해 주세요.');
  location.assign(json.url);
}

/** 앱을 열 때: 구글에서 돌아온 길이면 마무리해요. 아니면 null */
export async function finishOAuth() {
  const u = new URL(location.href);
  const hashParams = new URLSearchParams(u.hash.replace(/^#/, '').includes('error=') ? u.hash.slice(1) : '');
  const code = u.searchParams.get('code');
  const error = u.searchParams.get('error_code') || u.searchParams.get('error') || hashParams.get('error_code') || hashParams.get('error');
  if (!code && !error) return null;
  let saved = null;
  try { saved = JSON.parse(localStorage.getItem(OAUTH_KEY)); } catch (e) { /* 없음 */ }
  localStorage.removeItem(OAUTH_KEY);
  // 주소 정리: code·error 지우고, 떠날 때의 화면(#)으로
  ['code', 'error', 'error_code', 'error_description'].forEach((k) => u.searchParams.delete(k));
  u.hash = (saved && saved.hash) || '';
  history.replaceState(null, '', u);
  const mode = saved ? saved.mode : 'link';
  const provider = saved ? saved.provider : '';
  if (error) return { ok: false, mode, provider, error };
  if (!saved || !saved.verifier) return { ok: false, mode, provider, error: 'no_verifier' };
  try {
    await authCall('token?grant_type=pkce', { auth_code: code, code_verifier: saved.verifier });
  } catch (e) {
    return { ok: false, mode, provider, error: e.code || 'exchange_failed' };
  }
  await fetchUser().catch(() => {});
  return { ok: true, mode, provider };
}

/** 지금 계정 정보 (연결 여부·이메일). 휴대폰에도 기억해 둬요 */
export async function fetchUser() {
  const s = await session();
  const res = await request('/auth/v1/user', { headers: { apikey: SUPABASE_KEY, Authorization: 'Bearer ' + s.access_token } });
  const u = await res.json();
  if (!res.ok) throw apiError('user_failed', '계정 정보를 불러오지 못했어요.');
  const ids = (u.identities || []).filter((i) => i.provider !== 'anonymous');
  const first = ids[0];
  const info = {
    linked: !u.is_anonymous && ids.length > 0,
    providers: ids.map((i) => i.provider),
    email: (first && first.identity_data && first.identity_data.email) || u.email || '',
    name: (first && first.identity_data && (first.identity_data.full_name || first.identity_data.name)) || '',
  };
  try { localStorage.setItem(USER_KEY, JSON.stringify(info)); } catch (e) { /* 무시 */ }
  return info;
}
export function cachedUser() {
  try { return JSON.parse(localStorage.getItem(USER_KEY)) || { linked: false, providers: [] }; } catch (e) { return { linked: false, providers: [] }; }
}

/** 이 폰의 기록(계정·여행 목록·캐시) 지우기 — 로그아웃·다른 계정으로 불러오기 전에 */
export function clearLocal({ keepAuth = false } = {}) {
  const keep = keepAuth ? [AUTH_KEY, USER_KEY] : [];
  Object.keys(localStorage).filter((k) => k.startsWith(STORE_PREFIX) && !keep.includes(k)).forEach((k) => localStorage.removeItem(k));
}

// ───────── 지우기 (5단계 · C3) ─────────
/** 무엇이 지워지고 남는지: { solo: [혼자 쓰던 여행 이름], shared: 함께 쓰는 여행 수, photos: [지울 사진] } */
export const deletePreview = () => rpc('delete_preview');

/**
 * 내 정보 지우기: ① 혼자 쓰던 여행의 사진 → ② 계정·연결 정보·나만 보는 목록 (서버 delete_me)
 * 사진은 저장 공간 API로만 지울 수 있어서 앱이 먼저 지워요. 사진이 실패해도 계정 지우기는 계속해요.
 */
export async function deleteMe() {
  const pre = await deletePreview();
  if (pre.photos && pre.photos.length) {
    try {
      const s = await session();
      await request('/storage/v1/object/photos', {
        method: 'DELETE',
        headers: { apikey: SUPABASE_KEY, Authorization: 'Bearer ' + s.access_token, 'Content-Type': 'application/json' },
        body: JSON.stringify({ prefixes: pre.photos }),
      });
    } catch (e) { /* 사진은 다음 정리 때 */ }
  }
  return rpc('delete_me');
}
