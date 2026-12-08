// 앱 상태: 휴대폰에 기억할 것(여행 코드·내 프로필·마지막 데이터)과 시트 동기화.
import { useEffect, useState } from './vendor/preact-htm.js';
import { api } from './api.js';
import { SYNC_INTERVAL_MS, SUPA, STORE_PREFIX } from './config.js';

// ?beta(Supabase 시험)는 저장 칸 이름을 hgb.로 따로 써요 — 진짜 여행과 섞이지 않게
const P = STORE_PREFIX;
const KEY = {
  codes: P + 'codes',       // 참여한 여행들의 초대코드
  current: P + 'current',   // 지금 보고 있는 여행
  cache: (c) => P + 'cache.' + c, // 마지막으로 불러온 데이터 (오프라인 보기용)
  me: (c) => P + 'me.' + c,       // 이 여행에서 고른 내 프로필
  tripList: P + 'tripList',
  reclaimed: P + 'reclaimed', // 6단계: 자리를 다시 묶어 본 여행들
};

// 브라우저 저장소는 사생활 보호 모드 등에서 막힐 수 있어서 항상 try로 감싸요
const store = {
  get(k, fallback) {
    try {
      const v = localStorage.getItem(k);
      return v == null ? fallback : JSON.parse(v);
    } catch (e) {
      return fallback;
    }
  },
  set(k, v) {
    try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* 저장 공간 없음 */ }
  },
};

const initialCode = store.get(KEY.current, null);
const initialCache = initialCode ? store.get(KEY.cache(initialCode), null) : null;

const state = {
  codes: store.get(KEY.codes, []),
  current: initialCode,
  data: initialCache ? initialCache.data : null,
  lastSync: initialCache ? initialCache.savedAt : null,
  me: initialCode ? store.get(KEY.me(initialCode), null) : null,
  tripList: store.get(KEY.tripList, []), // 02 여행 목록용 요약 [{ code, trip, members }]
  // idle | loading(처음) | syncing(새로고침) | ok | offline | error | not_found
  status: 'idle',
  error: '',
  tripDeleted: false, // 지금 여행을 만든 친구가 삭제했음 (not_found와 함께)
  needSeat: false, // Supabase: 이 여행에 내 자리가 없음 → 자리 고르기(B1)
};

const listeners = new Set();
let version = 0; // 바뀔 때마다 1씩 증가
function set(patch) {
  Object.assign(state, patch);
  version++;
  listeners.forEach((fn) => fn());
}
export function getState() {
  return state;
}
/** 화면에서 상태를 쓰는 훅. 상태가 바뀌면 화면을 다시 그려요. */
export function useStore() {
  const [, force] = useState(0);
  const seen = version;
  useEffect(() => {
    const fn = () => force((n) => n + 1);
    listeners.add(fn);
    // 화면을 그린 뒤 듣기 시작하기 전에 바뀐 것이 있으면 다시 그려요
    if (version !== seen) fn();
    return () => listeners.delete(fn);
  }, []);
  return state;
}

/**
 * 초대 링크(?t=코드)로 들어오면 그 여행을 기억해요.
 * 코드 없이 열었으면 기억해 둔 여행 코드를 주소에 다시 붙여요.
 * (아이폰은 '홈 화면에 추가'할 때 지금 주소를 그대로 쓰므로, 주소에 코드가 있어야 이어져요)
 */
export function enterFromUrl() {
  const url = new URL(location.href);
  const code = (url.searchParams.get('t') || '').trim();
  if (code) {
    selectTrip(code);
  } else if (state.current) {
    url.searchParams.set('t', state.current);
    history.replaceState(history.state, '', url);
  }
}

export function selectTrip(code) {
  const codes = state.codes.includes(code) ? state.codes : [code, ...state.codes];
  store.set(KEY.codes, codes);
  store.set(KEY.current, code);
  const cache = store.get(KEY.cache(code), null);
  set({
    codes,
    current: code,
    data: cache ? cache.data : null,
    lastSync: cache ? cache.savedAt : null,
    me: store.get(KEY.me(code), null),
    status: 'idle',
    tripDeleted: false,
    needSeat: false,
  });
}

export function setMe(memberId) {
  if (!state.current) return;
  store.set(KEY.me(state.current), memberId);
  set({ me: memberId });
}

let inFlight = null;
// 화면에 먼저 반영한 내 변경(체크·삭제·저장)의 횟수. 불러오는 동안 바뀌었으면 그 결과는 버려요 —
// 옛 시트 내용이 방금 한 체크를 덮어써서 잠깐 풀려 보이지 않게 (11.28 코드 검수)
let localEdits = 0;
/** 시트에서 지금 여행을 다시 불러와요. 실패하면 마지막 데이터로 '보기만' 해요. */
export function refresh() {
  if (!state.current) return Promise.resolve();
  if (syncing.count > 0) return Promise.resolve(); // 저장이 끝난 뒤 다음 주기에 불러와요
  if (inFlight) return inFlight;
  const code = state.current;
  const editsAtStart = localEdits;
  set({ status: state.data ? 'syncing' : 'loading' });
  inFlight = api
    .load(code)
    .then((res) => {
      if (code !== state.current) return; // 그사이 다른 여행으로 바꿈
      if (localEdits !== editsAtStart && state.data) { set({ status: 'ok' }); return; } // 불러오는 사이 내가 바꿈 → 다음 주기에 다시
      const savedAt = Date.now();
      store.set(KEY.cache(code), { data: res, savedAt });
      // Supabase는 서버가 '내 자리'를 알려 줘요 (계정에 묶인 자리)
      if (res.me && res.me !== state.me) store.set(KEY.me(code), res.me);
      set({ data: res, lastSync: savedAt, status: 'ok', error: '', needSeat: false, ...(res.me ? { me: res.me } : {}) });
    })
    .catch((e) => {
      if (e.code === 'trip_not_found' || e.code === 'trip_deleted') set({ status: 'not_found', error: e.message, tripDeleted: e.code === 'trip_deleted' });
      // beta: 이 계정에 아직 자리가 없어요 (처음 온 친구 · 새 폰 · 다른 폰이 자리를 가져감) → 자리 고르기(B1)
      // (needSeat는 따로 둬요 — 30초마다 불러올 때 화면이 '불러오는 중'으로 깜빡이지 않게)
      else if (e.code === 'not_member') set({ needSeat: true, status: 'ok', error: '' });
      else set({ status: state.data ? 'offline' : 'error', error: e.message });
    })
    .finally(() => {
      inFlight = null;
    });
  return inFlight;
}

/** 화면을 보고 있을 때만 30초마다 불러오고, 앱을 다시 열면 즉시 1회 불러와요. */
export function startSync() {
  refresh();
  setInterval(() => {
    if (document.visibilityState === 'visible') refresh();
  }, SYNC_INTERVAL_MS);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') refresh();
  });
  window.addEventListener('online', refresh);
}

// 다시 묶기에서 '그만 시도'할 답: 자리가 이미 다른 계정에 있거나, 여행·자리가 없음 → 그 여행을 열 때 자리 고르기에 맡겨요
const RECLAIM_FINAL = ['seat_taken', 'seat_locked', 'not_found', 'trip_not_found', 'trip_deleted', 'no_code'];

/**
 * 6단계 자동 다시 묶기: 시트 시절에 이 폰이 고른 '내 프로필'(hg.me.코드)이 있으면
 * 그 자리를 이 폰의 보이지 않는 계정에 묶어요. 그래서 친구들은 아무것도 안 해도 돼요.
 * 여행마다 한 번만 해요 (인터넷 문제로 못 했으면 다음에 열 때 다시).
 */
export async function reclaimSeats() {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
  const done = store.get(KEY.reclaimed, []);
  const todo = state.codes.filter((c) => !done.includes(c) && store.get(KEY.me(c), null));
  for (const code of todo) {
    try {
      await api.claim({ code, memberId: store.get(KEY.me(code), null), takeover: false });
      done.push(code);
    } catch (e) {
      if (RECLAIM_FINAL.includes(e.code)) done.push(code);
    }
  }
  if (todo.length) store.set(KEY.reclaimed, done);
}

/** beta B1: 자리 고르기. 다른 폰이 쓰던 자리는 takeover(B5 확인 후)로 가져와요 */
export async function claimSeat(memberId, takeover = false) {
  const code = state.current;
  const res = await api.claim({ code, memberId, takeover });
  store.set(KEY.me(code), res.memberId);
  set({ me: res.memberId });
  if (inFlight) await inFlight; // 고르기 전에 시작한 불러오기는 끝까지 기다렸다가
  await refresh();
  loadTripList();
}

/** beta B2: 목록에 내가 없어요 → 새 멤버로 참여 */
export async function joinAsNew(member) {
  const code = state.current;
  const res = await api.joinNew({ code, member });
  store.set(KEY.me(code), res.memberId);
  set({ me: res.memberId });
  if (inFlight) await inFlight; // 고르기 전에 시작한 불러오기는 끝까지 기다렸다가
  await refresh();
  loadTripList();
}

// 여행 삭제는 화면을 먼저 바꾸고 서버는 뒤에서 (12.08: 시트는 요청마다 3~6초라 되돌리기가 18초 걸렸음)
const tripUndo = {}; // 코드 → { 삭제 요청, 지우기 전 모습 }

/**
 * 여행 삭제 (02 ⋮ · 03-4, 개설자만). 이 폰 목록에서 바로 빼고 서버 삭제는 뒤에서 해요.
 * 돌려주는 값: 서버 삭제 약속 — 실패하면 목록을 원래대로 돌려 놓고 실패로 끝나요 (부르는 쪽이 알림)
 */
export function deleteTrip(code = state.current, by = myName()) {
  const before = { wasCurrent: state.current === code, entry: state.tripList.find((t) => t.code === code), index: state.codes.indexOf(code) };
  const req = api.deleteTrip({ code, memberId: meOf(code), by });
  tripUndo[code] = { req, before };
  forgetTrip(code, { keepCache: true }); // 되돌리기 때 바로 다시 보이게 마지막 내용은 남겨요
  return req.catch((e) => {
    if (tripUndo[code] && tripUndo[code].req === req) putTripBack(code);
    delete tripUndo[code];
    throw e;
  });
}

/** 지운 여행을 이 폰 목록·화면에 바로 다시 넣어요 (지울 때 열려 있었으면 그 여행을 다시 열어요) */
function putTripBack(code) {
  const u = tripUndo[code];
  if (!u || state.codes.includes(code)) return u ? u.before.wasCurrent : false;
  const codes = [...state.codes];
  codes.splice(Math.max(0, Math.min(u.before.index, codes.length)), 0, code);
  const tripList = u.before.entry ? [...state.tripList, u.before.entry] : state.tripList;
  store.set(KEY.codes, codes);
  store.set(KEY.tripList, tripList);
  set({ codes, tripList });
  if (u.before.wasCurrent) selectTrip(code);
  return u.before.wasCurrent;
}

/**
 * 삭제 직후 '되돌리기' — 화면은 바로 되돌리고, 서버는 삭제 요청이 끝난 뒤 되살려요.
 * 돌려주는 값: { reopened: 지울 때 열려 있던 여행이라 다시 열었나, done: 서버 되살리기 약속 }
 */
export function restoreTrip(code, by) {
  const u = tripUndo[code];
  const reopened = putTripBack(code);
  const done = (async () => {
    if (u) {
      try { await u.req; } catch (e) { return; } // 삭제가 실패했으면 되살릴 것도 없어요
    }
    await api.restoreTrip({ code, memberId: meOf(code), by });
    delete tripUndo[code];
    if (state.current === code) refresh();
    loadTripList();
  })();
  return { reopened, done };
}

/** 그 여행에서 이 폰이 고른 내 자리 id (02 목록의 ⋮ 메뉴용) */
export function meOf(code) {
  return code === state.current && state.me ? state.me : store.get(KEY.me(code), null);
}

/** 이 폰의 여행 목록에서 빼요 (지운 여행). 주소의 ?t= 도 지워서 다시 열어도 안 돌아오게 */
export function forgetTrip(code, { keepCache = false } = {}) {
  const codes = state.codes.filter((c) => c !== code);
  const tripList = state.tripList.filter((t) => t.code !== code);
  store.set(KEY.codes, codes);
  store.set(KEY.tripList, tripList);
  if (!keepCache) try { localStorage.removeItem(KEY.cache(code)); } catch (e) { /* 무시 */ }
  const isCurrent = state.current === code;
  if (isCurrent) {
    try { localStorage.removeItem(KEY.current); } catch (e) { /* 무시 */ }
    const url = new URL(location.href);
    url.searchParams.delete('t');
    history.replaceState(history.state, '', url);
  }
  set({ codes, tripList, ...(isCurrent ? { current: null, data: null, me: null, status: 'idle', tripDeleted: false, needSeat: false } : {}) });
}

/** 지금 여행에서 고른 '나' (없으면 null) */
export function getMe() {
  const d = state.data;
  if (!d || !state.me) return null;
  return d.members.find((m) => m.id === state.me && !m.deleted) || null;
}

/** 수정자로 남길 이름 */
export function myName() {
  const me = getMe();
  return me ? me.name : '';
}

function cacheCurrent(data) {
  const savedAt = Date.now();
  store.set(KEY.cache(state.current), { data, savedAt });
  set({ data, lastSync: savedAt, status: 'ok', error: '' });
}

/** 02 여행 목록: 휴대폰에 기억된 초대코드들의 여행 요약을 불러와요 */
export async function loadTripList() {
  if (!state.codes.length && !SUPA) return; // Supabase는 계정에 묶인 여행을 서버가 알려 줘요
  try {
    const res = await api.trips(state.codes);
    const list = res.trips.map((t) => ({ code: t.trip.inviteCode, ...t }));
    store.set(KEY.tripList, list);
    if (SUPA) {
      // 서버에 있는 내 여행을 휴대폰 목록에도 더해요 (휴대폰 저장이 지워져도 다시 보이게)
      const codes = [...state.codes, ...list.map((t) => t.code).filter((c) => !state.codes.includes(c))];
      store.set(KEY.codes, codes);
      list.forEach((t) => { if (t.memberId) store.set(KEY.me(t.code), t.memberId); });
      set({ tripList: list, codes });
      return;
    }
    set({ tripList: list });
  } catch (e) {
    /* 오프라인이면 마지막 목록을 보여줘요 */
  }
}

/**
 * 13 새 여행 만들기. 만든 사람은 자동으로 '나'가 돼요.
 * me: { name, profile }, members: [{ name, relation, profile }]
 */
export async function createTrip({ trip, me, members }) {
  const res = await api.createTrip({
    trip,
    members: [{ ...me, relation: me.relation || '개설자', isOwner: true }, ...members],
    by: me.name,
  });
  const code = res.trip.inviteCode;
  selectTrip(code);
  const owner = res.members.find((m) => m.isOwner);
  if (owner) setMe(owner.id);
  cacheCurrent({
    trip: res.trip,
    members: res.members,
    reservations: [],
    checklist: [],
    places: [],
    schedule: [],
  });
  loadTripList();
  return res;
}

/**
 * 한 줄 저장 (추가·수정). 화면에 먼저 반영하고, 시트 저장은 뒤에서 해요.
 * 실패하면 원래대로 돌리고 에러를 던져요.
 */
export async function saveRow(table, row, opts = {}) {
  const res = await api.save({
    code: state.current,
    table,
    row,
    baseUpdatedAt: opts.baseUpdatedAt,
    force: opts.force,
    by: opts.by || myName(),
  });
  const saved = res.row;
  // beta B4: 나만 보는 목록을 처음 저장하면 계정 연결을 한 번 권해요 (link.js가 들어요)
  if (SUPA && table === 'checklist' && res.created && ['개인 짐', '개인 할 일'].includes(saved.group)) {
    window.dispatchEvent(new Event('hg:personal-saved'));
  }
  const d = state.data;
  localEdits++;
  if (d) {
    if (table === 'trips') {
      cacheCurrent({ ...d, trip: saved });
    } else {
      const list = d[table] || [];
      const exists = list.some((r) => r.id === saved.id);
      cacheCurrent({ ...d, [table]: exists ? list.map((r) => (r.id === saved.id ? saved : r)) : [...list, saved] });
    }
  }
  return saved;
}

/** 대표 이미지·사진 올리기 → 주소 */
export async function uploadPhoto(dataUrl, mimeType) {
  const res = await api.upload({ code: state.current, data: dataUrl, mimeType, name: 'photo-' + Date.now() + (mimeType === 'image/png' ? '.png' : '.jpg') });
  return res.url;
}

function patchRow(table, id, patch) {
  const d = state.data;
  if (!d) return;
  localEdits++;
  cacheCurrent({ ...d, [table]: d[table].map((r) => (r.id === id ? { ...r, ...patch } : r)) });
}

/** 저장에 실패한 항목 (S-5 '저장 안 됨 · 다시 시도') — { id: 다시 시도 함수 } */
export const failed = {};

/** 체크 리스트 완료 표시. '각자' 일은 나만, 아니면 항목 전체. 화면에 먼저 반영해요 */
export async function toggleDone(item, done) {
  delete failed[item.id];
  const meId = state.me;
  const before = item.doneBy;
  let list = String(item.doneBy || '').split(',').filter(Boolean);
  if (item.assignee === '각자') {
    list = list.filter((x) => x !== meId);
    if (done) list.push(meId);
  } else {
    list = done ? [meId] : [];
  }
  patchRow('checklist', item.id, { doneBy: list.join(',') });
  try {
    const res = await api.toggleDone({ code: state.current, id: item.id, memberId: meId, done, by: myName() });
    patchRow('checklist', item.id, res.row);
  } catch (e) {
    patchRow('checklist', item.id, { doneBy: before });
    failed[item.id] = () => toggleDone({ ...item, doneBy: before }, done);
    set({}); // 화면에 '저장 안 됨' 표시
    throw e;
  }
}

/** 삭제(시트에 '삭제됨' 표시). 되돌리기는 restoreRow */
/** 화면에서만 먼저 지운 것으로 표시 (서버 저장은 부르는 쪽에서) — 12.03 일정 편집 '완료' */
export function markDeleted(table, id) {
  patchRow(table, id, { deleted: true, deletedBy: myName(), deletedAt: new Date().toISOString() });
}

export async function deleteRow(table, id) {
  patchRow(table, id, { deleted: true, deletedBy: myName(), deletedAt: new Date().toISOString() });
  try {
    const res = await api.remove({ code: state.current, table, id, by: myName() });
    patchRow(table, id, res.row);
  } catch (e) {
    patchRow(table, id, { deleted: false });
    throw e;
  }
}

export async function restoreRow(table, id) {
  patchRow(table, id, { deleted: false });
  try {
    const res = await api.restore({ code: state.current, table, id, by: myName() });
    patchRow(table, id, res.row);
  } catch (e) {
    patchRow(table, id, { deleted: true });
    throw e;
  }
}

/** 저장 중인 개수 — 저장이 끝나기 전에는 자동 새로고침을 미뤄요 (화면이 잠깐 옛 내용으로 돌아가지 않게) */
export const syncing = { count: 0 };

const PREFIX = { members: 'm_', reservations: 'r_', checklist: 'c_', places: 'p_', schedule: 's_' };
export function newId(table) {
  const chars = 'abcdefghijkmnpqrstuvwxyz23456789';
  let id = '';
  const rnd = crypto.getRandomValues(new Uint8Array(8));
  for (let i = 0; i < 8; i++) id += chars[rnd[i] % chars.length];
  return (PREFIX[table] || 'x_') + id;
}

/** 화면에 먼저 반영 (시트 저장은 뒤에서) */
export function applyLocal(table, row) {
  const d = state.data;
  if (!d) return;
  localEdits++;
  if (table === 'trips') return cacheCurrent({ ...d, trip: { ...d.trip, ...row } });
  const list = d[table] || [];
  const exists = list.some((r) => r.id === row.id);
  const maxOrder = list.reduce((m, r) => Math.max(m, Number(r.order) || 0), 0);
  const next = exists
    ? list.map((r) => (r.id === row.id ? { ...r, ...row, updatedBy: myName() } : r))
    : [...list, { order: maxOrder + 1, ...row, tripId: d.trip.id, deleted: false, updatedBy: myName() }];
  cacheCurrent({ ...d, [table]: next });
}

/** 데이터는 그대로 두고 화면만 다시 그리기 (저장 실패 표시 등) */
export function touch() {
  set({});
}
