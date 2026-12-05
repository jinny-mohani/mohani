// 03 홈 — 항공권 · 숙소 · 기타 예약 (11.28 확정: 프로토타입 '수정파일-1123')
// 항공권은 하늘 카드(11.29 피그마), 누르면 아래에서 '항공권 시트'(11.29 A안). 숙소는 사진 위 흰 정보 판 카드, 숙소는 누르면 아래로 펼쳐져요. 기타 예약은 사진 카드를 옆으로 (11.28 피그마 '홈_기타예약').
import { html, useState } from '../vendor/preact-htm.js';
import { Icon, Sheet, StatusLabel, Choice } from '../ui/components.js';
import { go } from '../router.js';
import { openOverlay, replaceOverlay, closeAllOverlays } from '../overlay.js';
import { useStore } from '../store.js';
import { deleteWithUndo } from '../save.js';
import { copyText } from '../share.js';
import { toast } from '../ui/toast.js';
import { formatDay, formatTime, durationText, nightsBetween, rangeText, parseDate, datePart } from '../date.js';
import { memberName } from '../members.js';
import { OTHER_ICON, parseAirport, parseFlight, firstPhoto, sortReservations, sized, withSqm } from '../reservation-util.js';
import { ReservationForm } from './reservation-form.js';
import { ScheduleBoxes } from './schedule.js';

const DONE = '예약 완료';

/** 섹션 제목: 이름 + 개수(초록) + › */
function Head({ title, count, to }) {
  return html`<button class="home-section__head" onClick=${() => go(to)}>
    <h2>${title}${count > 0 && html`<em class="home-section__count">${count}</em>`}</h2>
    <${Icon} name="select-right" size=${18} stroke=${1.4} label=${title + ' 전체 보기'} />
  </button>`;
}

/** 옆으로 넘기는 줄 + 아래 점 (카드가 2장 이상일 때만 점) */
function Swipe({ items }) {
  const [i, setI] = useState(0);
  const n = items.length;
  const onScroll = (e) => {
    const row = e.currentTarget;
    const w = row.firstElementChild ? row.firstElementChild.getBoundingClientRect().width + 12 : 1;
    setI(Math.round(row.scrollLeft / w));
  };
  return html`<div>
    <div class=${'tk-row' + (n === 1 ? ' tk-row--one' : '')} onScroll=${onScroll}>${items}</div>
    ${n > 1 && html`<div class="tk-dots" aria-hidden="true">${items.map((_, k) => html`<i class=${k === Math.min(i, n - 1) ? 'on' : ''}></i>`)}</div>`}
  </div>`;
}




/** 터미널 짧게: '국제선 T2' → 'T2' */
const shortTerm = (t) => String(t || '').replace(/^국제선\s*/, '').replace(/^국내선$/, '국내선');
const DIR_SHORT = { '가는 편': '가는편', '오는 편': '오는편' };

/** 하늘 카드 윗부분 (11.29 피그마 '홈_항공권'): 노란 곡선 + 종이비행기 + 소요 시간, 큰 출발·도착 시간 */
function SkyRoute({ r }) {
  const from = parseAirport(r.fromAirport);
  const to = parseAirport(r.toAirport);
  // 피그마처럼 짧게 '2h 10m' — 곡선 아래 좁은 자리에 들어가게
  const dur = durationText(r.startAt, r.endAt).replace(/(\d+)시간/, '$1h').replace(/(\d+)분/, '$1m');
  return html`<span class="sky__top" aria-hidden="true">
      <span class="sky__arc">
        <svg width="186" height="30" viewBox="0 0 186 30">
          <path d="M 0 30 C 56.8 -11.9 140.8 -8.1 186 30" fill="none" stroke="rgba(255,255,255,.4)" stroke-width="1" stroke-dasharray="4 3" />
          <path d="M 0 30 C 28.3 9.3 63.3 -0.3 97 0" fill="none" stroke="var(--color-sun)" stroke-width="1.4" />
        </svg>
        <span class="sky__dot sky__dot--from"><i></i></span><span class="sky__dot sky__dot--to"><i></i></span>
        <svg class="sky__plane" viewBox="0 0 26 18"><path d="M1 9 L25 1 L17 17 L13 11 Z" fill="#fff" /><path d="M13 11 L25 1 L10 10 Z" fill="#dbe9f3" /></svg>
        ${dur && html`<span class="sky__dur">${dur}</span>`}
      </span>
    </span>
    <span class="sky__ends">
      <span class="sky__end"><small>${from.code || ''}</small><b>${formatTime(r.startAt) || '--:--'}</b><span>${[from.name || from.code || '출발', shortTerm(r.fromTerminal)].filter(Boolean).join(' ')}</span></span>
      <span class="sky__end sky__end--to"><small>${to.code || ''}</small><b>${formatTime(r.endAt) || '--:--'}</b><span>${[to.name || to.code || '도착', shortTerm(r.toTerminal)].filter(Boolean).join(' ')}</span></span>
    </span>`;
}

/** 사진을 올렸으면 그 사진, 없으면 피그마 하늘 그림 */
const skyBg = (r) => firstPhoto(r) || 'images/flight/sky-card.jpg';

/** 공유 글 (11.29 사용자 양식): 한 줄씩 기호를 붙여 카톡에서 알아보기 쉽게.
 *  제목을 따로 넘기면 카톡이 제목 + 글을 붙여 이름이 두 번 나와서, 글만 보내요 */
export function flightShareText(r) {
  const from = parseAirport(r.fromAirport);
  const to = parseAirport(r.toAirport);
  const route = [from.code || from.name, formatTime(r.startAt)].filter(Boolean).join(' ') + ' → ' + [to.code || to.name, formatTime(r.endAt)].filter(Boolean).join(' ');
  return [
    '✈️ ' + [r.direction || '항공권', formatDay(r.startAt)].filter(Boolean).join(' · '),
    '✈️ ' + r.title,
    '★ ' + route,
    r.bookingNo && '★ 예약번호 ' + r.bookingNo,
  ].filter(Boolean).join('\n');
}
const flightShare = async (r) => {
  const text = flightShareText(r);
  if (navigator.share) {
    try { await navigator.share({ text }); } catch (e) { /* 취소 */ }
  } else copyText(text, '항공권 정보를 복사했어요'); // PC는 복사
};

export function FlightTicket({ r }) {
  const { airline, flightNo } = parseFlight(r.title);
  const open = () => openOverlay(html`<${FlightSheet} id=${r.id} />`);
  // 11.29 피그마 '홈_항공권': 하늘 카드 + 아래 흰 판(구분 · 날짜 · 항공사 · 편명 · 공유)
  return html`<div class="sky sky--card" style=${`background-image:url('${sized(skyBg(r), 800)}')`}>
    <button class="sky__open" onClick=${open} aria-label=${r.title + ' 자세히 보기'}></button>
    <${SkyRoute} r=${r} />
    <span class="sky__info">
      <span class="sky__info-text">
        <span class="sky__badge">${r.direction && html`<em>${DIR_SHORT[r.direction] || r.direction}</em>`}${formatDay(r.startAt)}</span>
        <span class="sky__air"><b>${airline || r.title}</b>${flightNo && html`<i></i>${flightNo}`}</span>
      </span>
      <button class="sky__share" aria-label=${r.title + ' 공유'} onClick=${() => flightShare(r)}><${Icon} name="share-2" size=${22} stroke=${1.3} /></button>
    </span>
  </div>`;
}

/** 항공권 시트 (11.29 확정 A안): 자주 쓰는 '출발 공항 지도'·공유는 아래, 예약번호 복사는 그 줄 옆, 가끔 쓰는 수정·삭제는 위 ⋯ 안.
 *  수정·상태 변경 뒤에도 최신 내용을 보이도록 스토어에서 id로 다시 찾아요 */
export function FlightSheet({ id }) {
  const { data } = useStore();
  const r = data && data.reservations.find((x) => x.id === id && !x.deleted);
  if (!r) return html`<${Sheet} title="항공권"><p class="muted" style="padding:8px 0 24px">지워졌거나 없는 항공권이에요.</p><//>`;
  const from = parseAirport(r.fromAirport);
  const { airline, flightNo } = parseFlight(r.title);
  const who = memberName(data, r.assignee);
  const mapQuery = [from.name ? from.name + ' 공항' : from.code && from.code + ' airport', shortTerm(r.fromTerminal)].filter(Boolean).join(' ');
  const mapUrl = mapQuery && 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(mapQuery);
  const more = () => openOverlay(html`<${Sheet} title=${r.title}>
    <ul class="choice-list">
      <li><${Choice} icon="pen" label="수정" onClick=${() => replaceOverlay(html`<${ReservationForm} type="항공권" row=${r} />`)} /></li>
      <li><${Choice} icon="trash-bin-minimalistic" label="삭제" danger chevron=${false} onClick=${() => closeAllOverlays(() =>
        deleteWithUndo('reservations', r.id, r.title).catch(() => toast('삭제하지 못했어요 · 다시 시도해 주세요')))} /></li>
    </ul>
  <//>`);
  // 줄마다 뜻에 맞는 채운 아이콘 (11.29: 항공사 ✈ · 예약번호 🎫 · 담당 사람 · 예약처 가게 · 좌석 의자)
  const row = (icon, label, value, extra) => value && html`<p class="fs-row"><${Icon} name=${icon} size=${16} bold /><em>${label}</em><i></i><span>${value}</span>${extra}</p>`;
  return html`<${Sheet} title=${[r.direction || '항공권', formatDay(r.startAt)].filter(Boolean).join(' · ')} label=${r.title}
    actions=${html`<button class="icon-btn" aria-label="더 보기 (수정 · 삭제)" onClick=${more}><${Icon} name="more-vertical" /></button>`}
    footer=${html`<div class="fs-foot">
      <button class="round-btn round-btn--point" aria-label="공유" onClick=${() => flightShare(r)}><${Icon} name="share-2" size=${20} /></button>
      ${mapUrl && html`<a class="btn fs-foot__map" href=${mapUrl} target="_blank" rel="noopener"><${Icon} name="map" size=${20} />출발 공항 지도</a>`}
    </div>`}>
    <div class="sky sky--sheet" style=${`background-image:url('${sized(skyBg(r), 800)}')`}><${SkyRoute} r=${r} /></div>
    <div class="fs-sched"><${ScheduleBoxes} data=${data} targetId=${r.id} name=${r.title} /></div>
    <div class="fs-rows">
      ${row('airplane', '항공사', [airline, flightNo].filter(Boolean).join(' · ') || r.title)}
      ${row('ticket', '예약번호', r.bookingNo, html`<button class="fs-copy" onClick=${() => copyText(r.bookingNo, '예약번호를 복사했어요')}><${Icon} name="copy" size=${14} />복사</button>`)}
      ${row('user', '담당', who)}
      ${row('shop', '예약처', r.vendor)}
      ${row('armchair', '좌석', r.seat)}
      ${r.memo && html`<p class="fs-memo"><${Icon} name="memo" size=${16} /><span>${r.memo}</span></p>`}
    </div>
  <//>`;
}

/** 지도 링크, 없으면 주소로 검색 — 둘 다 없으면 버튼 없음 (이름만으로 찾으면 엉뚱한 곳이 나올 수 있어요, 11.29) */
const placeMapUrl = (r) => r.mapUrl || (r.address && 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(r.address));
const placeMapBtn = (r) => {
  const url = placeMapUrl(r);
  return url && html`<a class="sky__share" href=${url} target="_blank" rel="noopener" aria-label=${r.title + ' 지도 보기'}><${Icon} name="map" size=${20} stroke=${1.3} /></a>`;
};

/** 12.08 / 토요일 (숙소 카드의 큰 날짜·요일) */
function dayParts(v) {
  const d = parseDate(v);
  if (!d) return ['', ''];
  return [`${String(d.getMonth() + 1).padStart(2, '0')}.${String(d.getDate()).padStart(2, '0')}`, '일월화수목금토'[d.getDay()] + '요일'];
}

/** 홈 숙소 카드 (11.29 피그마 '숙박'): 숙소 사진(없으면 기본 그림) 위에 Check-in · Check-out 큰 날짜, 아래 흰 판에 이름 · N박 · 객실 · 예약번호 · 지도.
 *  누르면 지금처럼 숙소 상세 화면으로 */
export function StayTicket({ r }) {
  const nights = nightsBetween(r.startAt, r.endAt);
  const [d1, w1] = dayParts(r.startAt);
  const [d2, w2] = dayParts(r.endAt);
  const inT = r.checkInTime || formatTime(r.startAt);
  const outT = formatTime(r.endAt);
  const photo = firstPhoto(r) || 'images/stay/default.jpg';
  const sub = [r.roomType, r.bookingNo].filter(Boolean);
  return html`<div class="stay-card" style=${`background-image:url('${sized(photo, 800)}')`}>
    <button class="sky__open" onClick=${() => go('/reservations/' + r.id)} aria-label=${r.title + ' 자세히 보기'}></button>
    ${nights > 0 && html`<span class="stay-card__nights"><${Icon} name="bed-double" size=${12} stroke=${1.8} />${nights}박</span>`}
    <span class="stay-card__ends">
      <span class="sky__end"><small>Check-in</small><b>${d1 || '--.--'}</b><span>${[w1, inT].filter(Boolean).join(' ')}</span></span>
      <span class="sky__end sky__end--to"><small>Check-out</small><b>${d2 || '--.--'}</b><span>${[w2, outT].filter(Boolean).join(' ')}</span></span>
    </span>
    <span class="sky__info">
      <span class="sky__info-text">
        <span class="stay-card__name"><b>${r.title}</b></span>
        ${sub.length > 0 && html`<span class="sky__air stay-card__sub">${sub.map((t, k) => html`${k > 0 && html`<i></i>`}${t}`)}</span>`}
      </span>
      ${placeMapBtn(r)}
    </span>
  </div>`;
}

/** 홈 기타 예약 카드 (11.29): 항공권·숙소 카드와 같은 크기·짜임 — 사진(없으면 회색 + 종류 아이콘) 위에 오른쪽 위 상태,
 *  아래 흰 판에 종류 · 이름 · 날짜. 사진 위 큰 글씨는 없음 (기타는 날짜 모양이 제각각이라). 누르면 상세 화면 */
/** 카드 한 줄에 들어가게: 하루면 '12.20 (일) 09:00', 여러 날이면 시간 없이 '12.19 (토) – 12.21 (월)' */
const etcWhen = (r) => {
  if (!r.startAt) return '날짜 미정';
  if (!r.endAt || datePart(r.startAt) === datePart(r.endAt)) return rangeText(r.startAt, r.endAt);
  return formatDay(r.startAt) + ' – ' + formatDay(r.endAt);
};

export function EtcTicket({ r }) {
  const photo = firstPhoto(r);
  return html`<div class=${'etc-card' + (photo ? '' : ' etc-card--empty')} style=${photo ? `background-image:url('${sized(photo, 800)}')` : ''}>
    <button class="sky__open" onClick=${() => go('/reservations/' + r.id)} aria-label=${r.title + ' 자세히 보기'}></button>
    ${!photo && html`<span class="etc-card__ph" aria-hidden="true"><${Icon} name=${OTHER_ICON[r.subType] || 'ticket'} size=${44} stroke=${1.2} /></span>`}
    <span class="etc-card__status"><${StatusLabel} status=${r.status} /></span>
    <span class="sky__info">
      <span class="sky__info-text">
        <span class="stay-card__name"><b>${r.title}</b></span>
        <span class="sky__air stay-card__sub">${[!String(r.title).includes(r.subType || '') && r.subType, etcWhen(r)].filter(Boolean).map((t, k) => html`${k > 0 && html`<i></i>`}${t}`)}</span>
      </span>
      ${placeMapBtn(r)}
    </span>
  </div>`;
}

/** 아직 없을 때: 바로 추가 */
const AddBox = ({ type, text }) => html`<button class="home-add" onClick=${() => openOverlay(html`<${ReservationForm} type=${type} />`)}>
  <${Icon} name="plus" size=${18} />${text}</button>`;

export function HomeReservations({ data }) {
  const all = sortReservations(data.reservations.filter((r) => !r.deleted));
  const flights = all.filter((r) => r.type === '항공권');
  const stays = all.filter((r) => r.type === '숙소');
  const others = all.filter((r) => r.type === '기타');
  return html`
    <section class="home-section home-section--wide">
      <${Head} title="항공권" count=${flights.length} to="/reservations?type=항공권" />
      ${flights.length
        ? html`<${Swipe} items=${flights.map((r) => html`<${FlightTicket} key=${r.id} r=${r} />`)} />`
        : html`<${AddBox} type="항공권" text="항공권을 등록해 보세요" />`}
    </section>
    <section class="home-section home-section--wide">
      <${Head} title="숙소" count=${stays.length} to="/reservations?type=숙소" />
      ${stays.length
        ? html`<${Swipe} items=${stays.map((r) => html`<${StayTicket} key=${r.id} r=${r} />`)} />`
        : html`<${AddBox} type="숙소" text="숙소를 등록해 보세요" />`}
    </section>
    ${others.length > 0 && html`<section class="home-section">
      <${Head} title="기타 예약" count=${others.length} to="/reservations?type=기타" />
      <${Swipe} items=${others.map((r) => html`<${EtcTicket} key=${r.id} r=${r} />`)} />
    </section>`}`;
}
