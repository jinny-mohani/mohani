// 08 일정 – Day별 코스 (11.28: 시간 없이 순서 번호만 — 시간은 다음 버전) · 08-4 편집(순서 변경 · 일정 제외) · 08-1 일정 추가/수정 · 08-2 장소 선택
import { html, useEffect, useRef, useState } from '../vendor/preact-htm.js';
import {
  Button, ChipField, ChipGroup, Choice, Empty, Icon, Modal, Sheet, StatusLabel, TextArea, TextField,
  FormError,
  Fab, FieldLabel } from '../ui/components.js';
import { go, replace } from '../router.js';
import { openOverlay, closeOverlay, replaceOverlay } from '../overlay.js';
import { getState, refresh, myName, newId, applyLocal, markDeleted, syncing } from '../store.js';
import { api } from '../api.js';
import { saveLater, deleteWithUndo } from '../save.js';
import { tripDays, dayDate, datePart, formatDay, formatTime, rangeText } from '../date.js';
import { TYPE_ICON, OTHER_ICON, firstPhoto, sized } from '../reservation-util.js';
import { toast } from '../ui/toast.js';
import { FlightSheet } from './home-res.js';

const PLACE_CATEGORIES = ['음식점', '즐길거리', '쇼핑', '디저트'];

const byOrder = (a, b) => (Number(a.order) || 0) - (Number(b.order) || 0);

/** 숙소·기타 예약을 일정 줄에서 장소처럼 쓰기 위한 모양 (11.22: 일정 추가에서 예약도 고르기) */
function resAsPlace(r) {
  return { id: r.id, name: r.title || r.type, category: r.type === '기타' ? r.subType || '기타 예약' : r.type, photos: r.photos, isRes: true, r };
}
/** 일정의 placeId → 장소, 또는 숙소·기타 예약 (같은 칸에 예약 id를 넣어요) */
function placeOf(data, s) {
  if (!s.placeId) return null;
  const p = data.places.find((x) => x.id === s.placeId && !x.deleted);
  if (p) return p;
  const r = data.reservations.find((x) => x.id === s.placeId && !x.deleted);
  return r ? resAsPlace(r) : null;
}

/** 12.01 사용성 점검 2번: 장소·예약을 지우면 그 일정 줄도 같이 숨겨요 (일정 줄은 그대로 두니, 되살리면 같이 돌아와요) */
export function targetGone(data, s) {
  if (!s.placeId) return false;
  const t = data.places.find((x) => x.id === s.placeId) || data.reservations.find((x) => x.id === s.placeId);
  return !!(t && t.deleted);
}

/** 장소 한 줄 설명: 음식점 · 운영 07:00 – 20:00 (브레이크타임이 있으면 그걸) */
export function placeLine(p) {
  if (!p) return '';
  if (p.isRes) return [p.category, p.r.startAt && rangeText(p.r.startAt, p.r.endAt)].filter(Boolean).join(' · ');
  // 브레이크타임 시간이 있으면 그걸, 아니면 운영시간
  const hours = /\d/.test(p.breakTime || '') ? '브레이크타임 ' + p.breakTime : p.hours ? '운영 ' + p.hours : '';
  return [p.category, hours].filter(Boolean).join(' · ');
}

/** 날짜 줄: 12월 19일 (토) */
function longDay(ymd) {
  const m = String(ymd || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return '';
  const d = new Date(+m[1], +m[2] - 1, +m[3]);
  return `${+m[2]}월 ${+m[3]}일 (${'일월화수목금토'[d.getDay()]})`;
}

/** 그날 일정 + 그날 예약을 시간에 맞춰 사이사이에 끼워 넣어요 */
function timeline(data, day) {
  const items = data.schedule.filter((s) => !s.deleted && Number(s.day) === day && !targetGone(data, s)).sort(byOrder);
  const date = dayDate(data.trip, day);
  // 일정에 한 번이라도 직접 넣은 예약(옮겼거나, 일정에서 뺀 것 포함)은 자동으로 다시 넣지 않아요.
  // 11.29: '일정에서 빼기' 한 예약이 자동 줄로 되살아나던 문제 — 사용자가 직접 정한 걸 앱이 덮지 않게
  const added = new Set(data.schedule.map((s) => s.placeId).filter(Boolean));
  const res = data.reservations
    .filter((r) => !r.deleted && r.startAt && datePart(r.startAt) === date && !added.has(r.id))
    .sort((a, b) => a.startAt.localeCompare(b.startAt));
  const rows = items.map((s) => ({ kind: 'item', s }));
  const timed = items.some((s) => s.time); // 예전에 시간을 적어 둔 일정이 있으면 그 시간에 맞춰요
  let morning = 0;
  res.forEach((r) => {
    const t = formatTime(r.startAt);
    const row = { kind: 'res', r };
    if (!timed) {
      // 11.28: 일정에 시간을 안 적어요 → 오전 예약(비행기 등)은 맨 앞, 오후 예약(체크인 등)은 맨 뒤
      if (t && t < '12:00') rows.splice(morning++, 0, row);
      else rows.push(row);
      return;
    }
    const at = t ? rows.findIndex((x) => x.kind === 'item' && x.s.time && x.s.time > t) : -1;
    if (at < 0) rows.push(row);
    else rows.splice(at, 0, row);
  });
  return { rows, items };
}

export function Schedule({ data, query }) {
  const days = tripDays(data.trip);
  const day = Math.min(Math.max(Number(query.day) || 1, 1), days);
  const { rows } = timeline(data, day);

  const add = () => openOverlay(html`<${ScheduleForm} day=${day} />`);
  // 12.03: '편집' → 순서 변경 / 일정 제외를 먼저 고르기 (두 버튼이 붙어 있으면 잘못 누르기 쉬워서 화면을 나눔)
  const [edit, setEdit] = useState(null); // { day, kind: 'order' | 'out' }
  const editing = edit && edit.day === day ? edit.kind : '';
  const [canUndo, setCanUndo] = useState(false);
  const ctl = useRef(null);
  const done = () => {
    if (ctl.current) ctl.current.commit();
    setEdit(null);
    setCanUndo(false);
  };
  const pick = (kind) => closeOverlay(() => { setCanUndo(false); setEdit({ day, kind }); });
  // 편집 중에 다른 탭으로 가면 바꾼 내용이 말없이 사라졌어요 → 화면이 사라질 때 '완료'처럼 저장 (12.03 코드 검사)
  const editingRef = useRef('');
  editingRef.current = editing;
  useEffect(() => () => { if (editingRef.current && ctl.current) ctl.current.commit(); }, []);
  const openEdit = () => openOverlay(html`<${Sheet} title="일정 편집">
    <div class="choice-list">
      <${Choice} icon="arrow-up-down" label=${html`<span class="choice__text">순서 변경<small>손잡이를 잡고 끌어서 순서를 바꿔요</small></span>`} onClick=${() => pick('order')} />
      <${Choice} icon="minus-circle" danger label=${html`<span class="choice__text">일정 제외<small>장소·예약은 그대로 남아요</small></span>`} onClick=${() => pick('out')} />
    </div>
  <//>`);

  return html`<main class="screen">
    <header class="big-title"><h1>일정</h1></header>
    ${!editing && html`<${Fab} label="일정 추가" onClick=${add} />`}
    <div class="page">
      <div class="day-bar">
        <${ChipGroup}
          label="Day"
          value=${day}
          options=${Array.from({ length: days }, (_, i) => ({ value: i + 1, label: 'Day ' + (i + 1) }))}
          onChange=${(v) => { if (editing) done(); replace('/schedule?day=' + v); }}
        />
      </div>
      <div class="day-head">
        <h2>${longDay(dayDate(data.trip, day))}</h2>
        ${editing
          ? html`<span class="day-head__btns">
              <button class="day-head__act day-head__act--undo" disabled=${!canUndo} onClick=${() => ctl.current && ctl.current.undo()}>되돌리기</button>
              <button class="day-head__act day-head__act--done" onClick=${done}>완료</button>
            </span>`
          : rows.length > 0 && html`<button class="day-head__act" onClick=${openEdit}>편집</button>`}
      </div>
      ${editing && html`<p class="day-head__hint">
        ${editing === 'out'
          ? html`<${Icon} name="minus-circle" size=${16} />를 누르면 일정에서 제외돼요`
          : html`<${Icon} name="grip-vertical" size=${16} />손잡이를 잡고 위아래로 끌어요`}
      </p>`}
      ${rows.length
        ? html`<${Timeline} key=${day} data=${data} day=${day} rows=${rows} editing=${editing} ctl=${ctl} onUndoable=${setCanUndo} />`
        : html`<${Empty} icon="calendar-days" title=${`Day ${day} 일정이 없어요`} text="가고 싶은 곳을 순서대로 넣어 봐요."
            action=${html`<${Button} onClick=${add}>일정 추가<//>`} />`}
    </div>
  </main>`;
}

/** 08 일정 목록. 줄을 누르면 상세 화면 (장소 → 장소 상세, 예약 → 예약 상세·항공권 시트, 직접 입력 → 일정 수정).
 *  12.03 '편집': 순서 변경(☰ 손잡이) 또는 일정 제외(⊖) — 화면에서 먼저 바꾸고, 위의 '되돌리기'로 한 단계씩 되돌리고, '완료'를 누르면 한 번에 저장.
 *  예약에서 자동으로 들어온 줄도 옮기거나 제외할 수 있어요 (그러면 일정 항목으로 저장돼 자동으로 다시 들어오지 않아요) */
const rowKey = (x) => (x.kind === 'item' ? x.s.id : 'res:' + x.r.id);
function Timeline({ data, day, rows, editing, ctl, onUndoable }) {
  const fresh = () => rows.map((x) => ({ key: rowKey(x), s: x.kind === 'item' ? x.s : null, r: x.kind === 'res' ? x.r : null }));
  const sig = rows.map((x) => rowKey(x) + (x.s ? x.s.updatedAt || '' : '')).join();
  const [list, setList] = useState(fresh);
  const [dragId, setDragId] = useState(null);
  const listRef = useRef(null);
  const latest = useRef(list); // 끌기가 끝날 때 최신 순서를 쓰려고
  latest.current = list;
  const dragging = useRef(false);
  const startList = useRef(list); // '편집'을 시작할 때의 목록
  const steps = useRef([]); // 되돌리기용: 바꾸기 전 목록들
  const dragFrom = useRef(null);
  // 시트에서 새로 불러오면 목록도 새로 (편집 중이 아닐 때)
  useEffect(() => {
    if (!dragging.current && !editing) setList(fresh());
  }, [sig]);
  useEffect(() => {
    if (editing) { startList.current = latest.current; steps.current = []; }
  }, [editing]);

  const push = (prev) => { steps.current.push(prev); onUndoable && onUndoable(true); };
  const undo = () => {
    const prev = steps.current.pop();
    if (prev) setList(prev);
    onUndoable && onUndoable(steps.current.length > 0);
  };

  const start = (id) => (e) => {
    e.preventDefault();
    dragging.current = true;
    dragFrom.current = latest.current;
    setDragId(id);
    e.currentTarget.setPointerCapture && e.currentTarget.setPointerCapture(e.pointerId);
  };
  const move = (e) => {
    if (!dragId || !listRef.current) return;
    const els = Array.from(listRef.current.children);
    const y = e.clientY;
    const from = list.findIndex((x) => x.key === dragId);
    let to = els.findIndex((el) => {
      const r = el.getBoundingClientRect();
      return y < r.top + r.height / 2;
    });
    if (to < 0) to = els.length - 1;
    if (to !== from) {
      const next = [...list];
      const [it] = next.splice(from, 1);
      next.splice(to, 0, it);
      setList(next);
    }
  };
  const end = () => {
    if (!dragging.current) return;
    dragging.current = false;
    setDragId(null);
    const from = dragFrom.current;
    if (from && from.map((x) => x.key).join() !== latest.current.map((x) => x.key).join()) push(from);
  };
  const keyMove = (i) => (e) => {
    // 키보드: 위/아래 화살표로 한 칸씩
    const k = e.key === 'ArrowUp' ? -1 : e.key === 'ArrowDown' ? 1 : 0;
    if (!k) return;
    e.preventDefault();
    const j = i + k;
    if (j < 0 || j >= list.length) return;
    const next = [...list];
    [next[i], next[j]] = [next[j], next[i]];
    push(list);
    setList(next);
    latest.current = next;
  };
  const exclude = (x) => {
    push(list);
    const next = list.filter((y) => y.key !== x.key);
    setList(next);
    latest.current = next;
  };

  // '완료': 화면에 먼저 반영하고 저장은 뒤에서. 알림은 결과만 (편집 중엔 위의 '되돌리기'가 있어서)
  const commit = () => {
    const now = latest.current;
    const start = startList.current;
    const kept = new Set(now.map((x) => x.key));
    const removed = start.filter((x) => !kept.has(x.key));
    const ordered = now.map((x) => x.key).join() !== start.filter((x) => kept.has(x.key)).map((x) => x.key).join();
    if (!removed.length && !ordered) return;
    const code = getState().current;
    const by = myName();
    // 제외: 일정 항목은 삭제(최근 삭제에서 되살릴 수 있음), 자동 예약 줄은 일정 항목으로 만든 뒤 삭제 → 다시 자동으로 들어오지 않아요
    const made = [];
    removed.forEach((x) => {
      if (x.s) return;
      const id = newId('schedule');
      const row = { id, day, placeId: x.r.id, placeName: '', memo: '' };
      applyLocal('schedule', row);
      made.push(row);
    });
    removed.forEach((x) => x.s && markDeleted('schedule', x.s.id));
    made.forEach((row) => markDeleted('schedule', row.id));
    syncing.count++; // 저장이 끝나기 전에 자동 새로고침이 옛 시트 내용으로 덮지 않게 (12.03 코드 검사)
    const saving = (async () => {
      for (const x of removed) if (x.s) await api.remove({ code, table: 'schedule', id: x.s.id, by });
      for (const row of made) {
        await api.save({ code, table: 'schedule', row, by });
        await api.remove({ code, table: 'schedule', id: row.id, by });
      }
      if (ordered) {
        // 자동 예약 줄은 일정 항목으로 저장한 뒤 순서를 매겨요
        const ids = [];
        for (const x of now) {
          if (x.s) { ids.push(x.s.id); continue; }
          const id = newId('schedule');
          await api.save({ code, table: 'schedule', row: { id, day, placeId: x.r.id, placeName: '', memo: '' }, by });
          x.s = { id, placeId: x.r.id };
          ids.push(id);
        }
        await api.reorder({ code, table: 'schedule', ids, day, by });
      }
    })();
    const settle = () => { syncing.count = Math.max(0, syncing.count - 1); };
    saving.then(() => { settle(); refresh(); }, () => { settle(); toast('저장하지 못했어요 · 다시 시도해 주세요'); refresh(); });
    toast(removed.length ? `일정 ${removed.length}개를 제외했어요` : '순서를 바꿨어요');
  };
  if (ctl) ctl.current = { commit, undo };

  const side = (x, i, name) => editing === 'order'
    ? html`<button class="reorder__handle" aria-label=${name + ' 순서 변경'} onPointerDown=${start(x.key)} onKeyDown=${keyMove(i)}>
        <${Icon} name="grip-vertical" size=${20} /></button>`
    : editing === 'out'
      ? html`<button class="reorder__handle tl__out" aria-label=${name + ' 일정 제외'} onClick=${() => exclude(x)}>
          <${Icon} name="minus-circle" size=${22} /></button>`
      : null;

  let num = 0;
  return html`<ol class=${'timeline' + (editing ? ' timeline--editing' : '')} ref=${listRef} onPointerMove=${move} onPointerUp=${end} onPointerCancel=${end}>
    ${list.map((x, i) => {
      const last = i === list.length - 1;
      const drag = dragId === x.key ? ' tl--drag' : '';
      if (x.r && !x.s) {
        const rr = x.r;
        return html`<li class=${'tl tl--res' + drag} key=${x.key}>
          <span class="tl__time" aria-hidden="true"></span>
          <span class=${'tl__rail' + (last ? ' tl__rail--last' : '')}><i></i></span>
          <button class="tl__res" onClick=${() => (rr.type === '항공권' ? openOverlay(html`<${FlightSheet} id=${rr.id} />`) : go('/reservations/' + rr.id))}>
            <span class="tl__res-title">
              <${Icon} name=${rr.type === '기타' ? OTHER_ICON[rr.subType] || 'ticket' : TYPE_ICON[rr.type]} size=${16} />
              <b>${rr.title}</b>${rr.type === '기타' && html`<${StatusLabel} status=${rr.status} />`}
            </span>
            <span class="tl__sub">${placeLine(resAsPlace(rr))}</span>
          </button>
          ${side(x, i, rr.title)}
        </li>`;
      }
      const it = x.s;
      const p = placeOf(data, it);
      const name = p ? p.name : it.placeName || '일정';
      const sub = p ? placeLine(p) : (it.memo && it.memo.split('\n')[0]) || '';
      num++;
      return html`<li class=${'tl' + drag} key=${x.key}>
        <span class="tl__time">${num}</span>
        <span class=${'tl__rail' + (last ? ' tl__rail--last' : '')}><i></i></span>
        <div class="tl__body">
          <button class="tl__edit" aria-label=${p ? name + ' 자세히 보기' : name + ' 수정'}
            onClick=${() => (p && p.isRes && p.r.type === '항공권' ? openOverlay(html`<${FlightSheet} id=${p.id} />`) : p ? go((p.isRes ? '/reservations/' : '/places/') + p.id) : openOverlay(html`<${ScheduleForm} day=${day} row=${it} />`))}></button>
          <span class="tl__title">${name}</span>
          ${sub && html`<span class="tl__sub">${sub}</span>`}
        </div>
        ${side(x, i, name)}
      </li>`;
    })}
  </ol>`;
}

export function ScheduleForm({ day, row, placeId }) {
  const isEdit = !!(row && row.id);
  const { data } = getState();
  const days = tripDays(data.trip);
  // 이미 일정에 들어 있는 장소면 그 장소가 없는 첫 날로 (같은 날에 두 번 들어가지 않게, 12.01)
  const daysWith = (pid) => new Set(data.schedule.filter((s) => !s.deleted && pid && s.placeId === pid && (!row || s.id !== row.id)).map((s) => Number(s.day)));
  const startDay = (() => {
    const d = Number(row ? row.day : day) || 1;
    if (row || !placeId) return d;
    const used = daysWith(placeId);
    if (!used.has(d)) return d;
    for (let i = 1; i <= days; i++) if (!used.has(i)) return i;
    return d;
  })();
  const [f, setF] = useState({
    day: startDay,
    time: (row && row.time) || '',
    placeId: (row && row.placeId) || placeId || '',
    placeName: (row && row.placeName) || '',
    memo: (row && row.memo) || '',
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const set = (k) => (v) => setF((x) => ({ ...x, [k]: v && v.currentTarget ? v.currentTarget.value : v }));
  const place = placeOf(data, f);
  const kindOf = (p) => (!p || !p.isRes ? 'place' : p.r.type === '숙소' ? '숙소' : '기타');
  const pickPlace = (kind = kindOf(place)) =>
    openOverlay(html`<${PlacePicker} kind=${kind} selected=${f.placeId} onPick=${(id) => setF((x) => ({ ...x, placeId: id, placeName: '' }))} />`);

  const save = async () => {
    if (!f.placeId && !f.placeName.trim()) return setError('장소를 고르거나 직접 입력해 주세요.');
    {
      const out = { ...f, placeName: f.placeId ? '' : f.placeName.trim(), memo: f.memo.trim() };
      if (isEdit) out.id = row.id;
      // 다른 Day로 옮기면 그 Day 맨 아래로
      if (!isEdit || Number(row.day) !== f.day) {
        out.order = data.schedule.filter((s) => !s.deleted && Number(s.day) === f.day).reduce((m, s) => Math.max(m, Number(s.order) || 0), 0) + 1;
      }
      saveLater('schedule', out, isEdit ? row.updatedAt : undefined);
      closeOverlay();
      if (!isEdit) toast(`Day ${f.day}에 추가했어요`);
    }
  };
  const remove = () =>
    closeOverlay(() => deleteWithUndo('schedule', row.id, place ? place.name : row.placeName).catch(() => toast('삭제하지 못했어요')));

  const footer = isEdit
    ? html`<div class="modal__foot--split">
        <${Button} variant="delete" onClick=${remove} disabled=${busy}>삭제<//>
        <${Button} onClick=${save} disabled=${busy}>${busy ? '저장 중…' : '저장하기'}<//>
      </div>`
    : html`<${Button} onClick=${save} disabled=${busy}>${busy ? '저장 중…' : '저장하기'}<//>`;

  return html`<${Modal} title=${isEdit ? '일정 수정' : '일정 추가'} footer=${footer}>
    <div class="form">
      <${ChipField} title="날짜" value=${f.day} onChange=${set('day')}
        options=${Array.from({ length: days }, (_, i) => ({ value: i + 1, label: 'Day ' + (i + 1) }))}
        help=${formatDay(dayDate(data.trip, f.day)) + (daysWith(f.placeId).has(Number(f.day)) ? ' · 이 날에 이미 들어 있어요' : '')} />
      <div class="field">
        <${FieldLabel}>장소<//>
        ${place
          ? html`<div class="place-pick">
              <span class="place-pick__img">${firstPhoto(place) ? html`<img src=${sized(firstPhoto(place), 200)} alt="" />` : html`<${Icon} name="image" size=${18} />`}</span>
              <span class="place-pick__text"><b>${place.name}</b><small>${placeLine(place)}</small></span>
              <button class="place-pick__change" onClick=${() => pickPlace()}>변경</button>
            </div>`
          : html`<div class="pick-kinds">
              <button class="btn-outline" onClick=${() => pickPlace('place')}><${Icon} name="map-pin" size=${18} />장소</button>
              <button class="btn-outline" onClick=${() => pickPlace('숙소')}><${Icon} name="bed-double" size=${18} />숙소</button>
              <button class="btn-outline" onClick=${() => pickPlace('기타')}><${Icon} name="ticket" size=${18} />기타 예약</button>
            </div>`}
        <div class="or-line"><span>또는</span></div>
        <input class="input" placeholder="직접 입력  예) 숙소 출발, 휴식" aria-label="장소 직접 입력" value=${f.placeId ? '' : f.placeName}
          onInput=${(e) => setF((x) => ({ ...x, placeName: e.currentTarget.value, placeId: '' }))} />
        <span class="field__help">장소·예약 목록에 없는 일정(이동, 휴식 등)은 직접 입력해요</span>
      </div>
      <${TextArea} title="메모" placeholder=${'예) 일출 보려면 6시 출발\n입장료 5,000원'} value=${f.memo} onInput=${set('memo')} />
      <${FormError} error=${error} />
    </div>
  <//>`;
}

/** 08-2 장소 선택 (바텀시트) */
function PlacePicker({ kind = 'place', selected, onPick }) {
  const { data } = getState();
  const [q, setQ] = useState('');
  const [cat, setCat] = useState('전체');
  const [pick, setPick] = useState(selected || '');
  const isRes = kind !== 'place';
  const t = q.trim();
  const list = isRes
    ? data.reservations
        .filter((r) => !r.deleted && r.type === kind)
        .sort((a, b) => String(a.startAt || '').localeCompare(String(b.startAt || '')))
        .map(resAsPlace)
        .filter((p) => !t || String(p.name).includes(t))
    : data.places
        .filter((p) => !p.deleted)
        .filter((p) => cat === '전체' || p.category === cat)
        .filter((p) => !t || String(p.name).includes(t));
  const what = { place: '장소', 숙소: '숙소', 기타: '기타 예약' }[kind];

  const newPlace = async () => {
    const { PlaceForm } = await import('./places.js');
    replaceOverlay(html`<${PlaceForm} onSaved=${onPick} />`);
  };

  return html`<${Sheet} title=${what + ' 선택'} footer=${html`<${Button} disabled=${!pick} onClick=${() => { onPick(pick); closeOverlay(); }}>선택 완료<//>`}>
    <div class="search">
      <${Icon} name="search" size=${18} />
      <input placeholder=${what + ' 이름 검색'} aria-label=${what + ' 이름 검색'} value=${q} onInput=${(e) => setQ(e.currentTarget.value)} />
    </div>
    ${!isRes && html`<div style="margin:12px 0">
      <${ChipGroup} label="카테고리" value=${cat} onChange=${setCat} options=${['전체', ...PLACE_CATEGORIES].map((v) => ({ value: v, label: v }))} />
    </div>`}
    ${!isRes && html`<button class="pick-row" onClick=${newPlace}>
      <span class="pick-row__img pick-row__img--new"><${Icon} name="plus" size=${20} /></span>
      <span class="pick-row__text"><b>새 장소 등록하기</b></span>
    </button>`}
    <ul style=${isRes ? 'margin-top:12px' : ''}>
      ${list.map((p) => html`<li key=${p.id}>
        <button class=${'pick-row' + (pick === p.id ? ' pick-row--on' : '')} aria-pressed=${pick === p.id ? 'true' : 'false'} onClick=${() => setPick(pick === p.id ? '' : p.id)}>
          <span class="pick-row__img">${firstPhoto(p) ? html`<img src=${sized(firstPhoto(p), 200)} alt="" />` : html`<${Icon} name=${isRes ? (kind === '숙소' ? 'bed-double' : 'ticket') : 'image'} size=${16} />`}</span>
          <span class="pick-row__text"><b>${p.name}</b><small>${placeLine(p)}</small></span>
          ${pick === p.id && html`<span class="pick-row__check"><${Icon} name="check" size=${14} stroke=${2.5} /></span>`}
        </button>
      </li>`)}
    </ul>
    ${!list.length && html`<p class="muted" style="padding:12px 0">${q ? '찾는 결과가 없어요' : isRes ? `아직 등록한 ${what} 정보가 없어요 · 예약 탭에서 추가해요` : '아직 등록한 장소가 없어요'}</p>`}
  <//>`;
}

/**
 * 장소·예약 상세 안의 '일정 정보' 상자 (11.29 B안): 이 장소(예약)가 일정에 들어 있으면 'Day 1 · 2번째 일정 / 메모'와 '고치기'.
 * 일정 목록에서 연필을 없앤 대신, 일정에서 빼기·메모·다른 날로 옮기기를 여기서 해요
 */
export function ScheduleBoxes({ data, targetId, name }) {
  const mine = data.schedule.filter((s) => !s.deleted && s.placeId === targetId).sort((a, b) => Number(a.day) - Number(b.day) || byOrder(a, b));
  if (!mine.length) return null;
  return html`<div class="sbox-list">${mine.map((s) => {
    const day = Number(s.day) || 1;
    const items = timeline(data, day).rows.filter((x) => x.kind === 'item');
    const nth = items.findIndex((x) => x.s.id === s.id) + 1;
    const sub = s.memo && s.memo.split('\n')[0];
    return html`<div class="sbox" key=${s.id}>
      <${Icon} name="calendar-days" size=${20} />
      <div><b>Day ${day}${nth > 0 ? ` · ${nth}번째 일정` : ''}</b>${sub && html`<small>${sub}</small>`}</div>
      <button onClick=${() => openOverlay(html`<${ScheduleItemSheet} id=${s.id} name=${name} />`)}>고치기</button>
    </div>`;
  })}</div>`;
}

/** 일정 한 줄 고치기 시트: 날짜 · 메모, 아래에 '일정에서 빼기' + 저장 */
function ScheduleItemSheet({ id, name }) {
  const { data } = getState();
  const row = data.schedule.find((x) => x.id === id);
  const days = tripDays(data.trip);
  const [f, setF] = useState({ day: Number(row && row.day) || 1, memo: (row && row.memo) || '' });
  if (!row) return html`<${Sheet} title="일정"><p class="muted" style="padding:8px 0 24px">지워진 일정이에요.</p><//>`;
  const save = () => {
    const out = { id, memo: f.memo.trim(), day: f.day };
    if (Number(row.day) !== f.day) { // 다른 Day로 옮기면 그 Day 맨 아래로
      out.order = data.schedule.filter((x) => !x.deleted && Number(x.day) === f.day).reduce((m, x) => Math.max(m, Number(x.order) || 0), 0) + 1;
    }
    saveLater('schedule', out, row.updatedAt);
    closeOverlay();
    toast('일정을 고쳤어요');
  };
  const out = () => closeOverlay(() => deleteWithUndo('schedule', id, `Day ${row.day} ${name || '일정'}`).catch(() => toast('빼지 못했어요 · 다시 시도해 주세요')));
  return html`<${Sheet} title="일정 고치기" footer=${html`<div class="modal__foot--split">
      <${Button} variant="delete" class="btn btn--delete btn--wide" onClick=${out}>일정 제외<//>
      <${Button} onClick=${save}>저장하기<//>
    </div>`}>
    <div class="form">
      <${ChipField} title="날짜" value=${f.day} onChange=${(v) => setF((x) => ({ ...x, day: v }))}
        options=${Array.from({ length: days }, (_, i) => ({ value: i + 1, label: 'Day ' + (i + 1) }))}
        help=${formatDay(dayDate(data.trip, f.day))} />
      <${TextArea} title="메모" placeholder=${'예) 오픈 30분 전 도착'} value=${f.memo} onInput=${(e) => setF((x) => ({ ...x, memo: e.currentTarget.value }))} />
    </div>
  <//>`;
}
