// 멤버 도우미: 캐릭터 프로필, 이름 목록
export const CHARACTER_COUNT = 6;

/** 프로필 값 → 이미지 주소. '1'~'6'은 캐릭터, http로 시작하면 올린 사진 */
export function profileSrc(profile) {
  const p = String(profile || '').trim();
  if (/^https?:\/\//.test(p)) return p;
  const n = Number(p);
  if (n >= 1 && n <= CHARACTER_COUNT) return `images/characters/${n}.png`;
  return '';
}

/** 아직 아무도 안 쓰는 캐릭터 중 하나를 무작위로 (다 쓰면 아무거나) — 피그마 '프로필 이미지 (랜덤 사용)' */
export function randomCharacter(used = []) {
  const all = Array.from({ length: CHARACTER_COUNT }, (_, i) => String(i + 1));
  const free = all.filter((n) => !used.map(String).includes(n));
  const pool = free.length ? free : all;
  return pool[Math.floor(Math.random() * pool.length)];
}

export function activeMembers(data) {
  return (data.members || []).filter((m) => !m.deleted);
}

export function memberName(data, id) {
  const m = (data.members || []).find((x) => x.id === id);
  return m ? m.name : '';
}

/** 받침에 맞는 조사: josa('지니', '이', '가') → '지니가', josa('도윤', '이', '가') → '도윤이' */
export function josa(word, withFinal, withoutFinal) {
  const w = String(word || '');
  const code = w.charCodeAt(w.length - 1);
  let hasFinal;
  if (code >= 0xac00 && code <= 0xd7a3) hasFinal = (code - 0xac00) % 28 > 0;
  else hasFinal = /[1378lmn0]$/i.test(w); // 숫자·영문은 읽는 소리 기준 (일·삼·칠·팔·영, l·m·n)
  return w + (hasFinal ? withFinal : withoutFinal);
}

/**
 * '사용 중'인 멤버 id 목록 (12.01): 시트에 '누가 고쳤는지'(수정자·삭제자·체크한 사람) 이름이 남은 멤버.
 * 누가 어느 프로필로 들어왔는지는 각자 폰에만 있어서, 시트를 바꾸지 않고 이 기록으로 짐작해요.
 * 들어와서 아무것도 안 쓴 사람은 빠져요. 잠그지 않고 알려 주기만 해요 (폰을 바꾼 사람이 못 들어오지 않게).
 */
export function usedMemberIds(data) {
  const names = new Set();
  const add = (v) => String(v || '').split(',').forEach((n) => n.trim() && names.add(n.trim()));
  ['reservations', 'checklist', 'places', 'schedule', 'members'].forEach((t) =>
    (data[t] || []).forEach((r) => { add(r.updatedBy); add(r.deletedBy); if (t === 'checklist') add(r.doneBy); }));
  if (data.trip) add(data.trip.createdBy);
  return new Set(activeMembers(data).filter((m) => names.has(m.name)).map((m) => m.id));
}
