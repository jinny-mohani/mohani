// 07-1 항공권 · 07-2 숙소 · 07-3 기타 — 새로 쓰기와 수정이 같은 화면을 써요 (전체 화면 팝업)
// 07-1-1 추가 정보 펼침 · 07-3-1 종류 직접 입력
import { html, useState } from '../vendor/preact-htm.js';
import { Button, ChipField, Collapsible, Modal, PhotoField, TextArea, TextField, FormError, FieldLabel } from '../ui/components.js';
import { closeOverlay, openOverlay } from '../overlay.js';
import { getState, uploadPhoto } from '../store.js';
import { saveLater, deleteWithUndo } from '../save.js';
import { back } from '../router.js';
import { datePart, timePart, joinDateTime } from '../date.js';
import { activeMembers } from '../members.js';
import { toast } from '../ui/toast.js';
import { OTHER_KINDS, SEATS, STATUSES, TERMINALS, normTerminal, photoList, parseFlight, withSqm, formatCost } from '../reservation-util.js';
import { AIRPORTS, AIRLINES, airlineCode } from '../airports.js';
import { SelectField, OptionSheet, DateField, TimeField, DateRangeField, PeriodField, SlotField } from '../ui/pickers.js';

function initial(type, row) {
  const r = row || {};
  return {
    title: r.title || '',
    airline: r.airline || parseFlight(r.title).airline || '',
    flightNum: String(r.flightNo || parseFlight(r.title).flightNo || '').replace(/^[A-Za-z0-9]{2}(?=\d)/, ''),
    direction: r.direction || '가는 편',
    fromAirport: r.fromAirport || '',
    toAirport: r.toAirport || '',
    date: datePart(r.startAt),
    startTime: timePart(r.startAt),
    endTime: timePart(r.endAt),
    startDate: datePart(r.startAt),
    endDate: datePart(r.endAt),
    bookingNo: r.bookingNo || '',
    status: r.status || '예약 전',
    assignee: r.assignee || (getState().me || ''),
    vendor: r.vendor || '',
    fromTerminal: normTerminal(r.fromTerminal),
    toTerminal: normTerminal(r.toTerminal),
    seat: r.seat || '',
    memo: r.memo || '',
    mapUrl: r.mapUrl || '',
    address: r.address || '',
    cost: r.cost || '',
    roomType: r.roomType || '',
    roomSize: withSqm(r.roomSize),
    subType: r.subType || (type === '기타' ? '렌터카' : ''),
    people: r.people || '',
    photos: photoList(r), // 문자열(이미 올린 주소) 또는 { dataUrl } (새로 고른 사진)
  };
}

/** 입력값 → 시트 한 줄 */
function toRow(type, f) {
  const base = {
    type,
    bookingNo: f.bookingNo.trim(),
    status: f.status,
    assignee: f.assignee,
    vendor: f.vendor.trim(),
    memo: f.memo.trim(),
    cost: formatCost(String(f.cost).trim()),
  };
  if (type !== '기타') delete base.status; // 11.29: 항공권·숙소는 예약 상태를 쓰지 않아요 (예전 값은 시트에 그대로)
  if (type === '항공권') {
    const code = airlineCode(f.airline);
    const flightNo = f.flightNum ? (code || '') + String(f.flightNum).trim() : '';
    return {
      ...base,
      title: [f.airline, flightNo].filter(Boolean).join(' '),
      airline: f.airline,
      flightNo,
      direction: f.direction,
      fromAirport: f.fromAirport.trim(),
      toAirport: f.toAirport.trim(),
      startAt: joinDateTime(f.date, f.startTime),
      endAt: f.endTime ? joinDateTime(f.date, f.endTime) : '',
      fromTerminal: f.fromTerminal,
      toTerminal: f.toTerminal,
      seat: f.seat,
    };
  }
  if (type === '숙소') {
    return {
      ...base,
      title: f.title.trim(),
      startAt: joinDateTime(f.startDate, f.startTime),
      endAt: joinDateTime(f.endDate, f.endTime),
      checkInTime: f.startTime,
      mapUrl: f.mapUrl.trim(),
      address: f.address.trim(),
      roomType: f.roomType.trim(),
      roomSize: withSqm(f.roomSize),
    };
  }
  // 기타 (11.29): 숙소처럼 지도 링크 · 주소를 따로. 주소 칸에 링크를 붙여 넣으면 지도 링크로 옮겨요
  const place = f.address.trim();
  const isLink = /^https?:\/\//.test(place);
  return {
    ...base,
    title: f.title.trim(),
    subType: f.subType.trim(),
    startAt: joinDateTime(f.startDate, f.startTime),
    endAt: joinDateTime(f.endDate, f.endTime),
    address: isLink ? '' : place,
    mapUrl: (isLink && !f.mapUrl.trim() ? place : f.mapUrl).trim(),
    people: String(f.people).trim(),
  };
}

function validate(type, f) {
  if (type === '항공권') return f.airline ? '' : '항공사를 골라 주세요.';
  if (!f.title.trim()) return type === '숙소' ? '숙소 이름을 입력해 주세요.' : '예약명을 입력해 주세요.';
  if (type === '기타' && !f.subType.trim()) return '종류를 골라 주세요.';
  return '';
}

/** 날짜 + 시간 한 쌍 */
export function ReservationForm({ type, row }) {
  const isEdit = !!(row && row.id);
  const data = getState().data;
  const members = activeMembers(data);
  const [f, setF] = useState(() => initial(type, row));
  const [more, setMore] = useState(isEdit && type === '숙소'); // 수정 화면(07-2)은 추가 정보가 펼쳐진 상태
  const [customKind, setCustomKind] = useState(type === '기타' && f.subType && !OTHER_KINDS.includes(f.subType));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const set = (k) => (v) => setF((x) => ({ ...x, [k]: v && v.currentTarget ? v.currentTarget.value : v }));

  // 예전에 직접 입력한 종류는 다음부터 칩으로 (07-3-1)
  const usedKinds = [...new Set(data.reservations.map((r) => r.subType).filter((k) => k && !OTHER_KINDS.includes(k)))];
  const kindOptions = [...OTHER_KINDS, ...usedKinds, '직접 입력'];

  const save = async () => {
    const msg = validate(type, f);
    if (msg) return setError(msg);
    setBusy(true);
    setError('');
    try {
      // 새로 고른 사진만 올리고(이건 기다려요), 저장은 뒤에서
      const out = toRow(type, f);
      if (isEdit) out.id = row.id;
      saveLater('reservations', out, isEdit ? row.updatedAt : undefined, type === '항공권' && !f.photos.length ? undefined : f.photos);
      closeOverlay();
      toast(isEdit ? '저장했어요' : '예약을 추가했어요');
    } catch (err) {
      setError((err.message || '저장 안 됨') + ' · 다시 시도해 주세요');
      setBusy(false);
    }
  };

  const remove = () => {
    closeOverlay(() => {
      deleteWithUndo('reservations', row.id, row.title).catch(() => toast('삭제하지 못했어요 · 다시 시도해 주세요'));
      back('/reservations');
    });
  };

  const memberChips = members.map((m) => ({ value: m.id, label: m.name }));
  const status = html`<${ChipField} title="상태" options=${STATUSES} value=${f.status} onChange=${set('status')} />`;
  const assignee = html`<${ChipField} title="담당" options=${memberChips} value=${f.assignee} onChange=${set('assignee')} />`;
  const memo = html`<${TextArea} title="메모" value=${f.memo} onInput=${set('memo')}
    placeholder=${type === '항공권' ? '예) 수하물 15kg 포함\n2시간 전 공항 도착' : '예) 주차 가능\n체크인할 때 신분증 필요'} />`;
  const bookingNo = html`<${TextField} title="예약번호" placeholder=${type === '숙소' ? '예) HT-20381' : '예) AB12CD'} value=${f.bookingNo} onInput=${set('bookingNo')} />`;
  const vendor = html`<${TextField} title="예약처" placeholder="예) 트립닷컴, 네이버 항공" value=${f.vendor} onInput=${set('vendor')} />`;
  const cost = html`<${TextField} title="비용" placeholder="예) 320,000" value=${formatCost(f.cost)} inputmode="numeric"
    onInput=${(e) => { const v = formatCost(e.currentTarget.value); e.currentTarget.value = v; set('cost')(v); }} />`;
  const photos = html`<${PhotoField} photos=${f.photos} onChange=${set('photos')} />`;

  let body;
  if (type === '항공권') {
    body = html`
      <${ChipField} title="구분" options=${['가는 편', '오는 편']} value=${f.direction} onChange=${set('direction')} />
      <div class="field">
        <${FieldLabel}>항공편<//>
        <div class="field-pair">
          <${SelectField} label="항공사" value=${f.airline} placeholder="항공사"
            onClick=${() => openOverlay(html`<${OptionSheet} title="항공사" options=${AIRLINES} value=${f.airline} onPick=${set('airline')} />`)} />
          <input class="input" style="flex:0 0 120px" inputmode="numeric" placeholder=${'편명 ' + (airlineCode(f.airline) || '')} aria-label="편명 숫자"
            value=${f.flightNum} onInput=${(e) => set('flightNum')(e.currentTarget.value.replace(/[^0-9]/g, ''))} />
        </div>
        <span class="field__help">편명은 숫자만 · 예) 7C<b>101</b> 이면 101</span>
      </div>
      <div class="field">
        <${FieldLabel}>출발 도착<//>
        <div class="field-pair">
          <${SelectField} label="출발 공항" value=${f.fromAirport} placeholder="출발 공항"
            onClick=${() => openOverlay(html`<${OptionSheet} title="출발 공항" options=${AIRPORTS} groups=${['국내', '일본', '중화권', '동남아', '그 외']} value=${f.fromAirport} onPick=${set('fromAirport')} />`)} />
          <${SelectField} label="도착 공항" value=${f.toAirport} placeholder="도착 공항"
            onClick=${() => openOverlay(html`<${OptionSheet} title="도착 공항" options=${AIRPORTS} groups=${['국내', '일본', '중화권', '동남아', '그 외']} value=${f.toAirport} onPick=${set('toAirport')} />`)} />
        </div>
      </div>
      <div class="field">
        <${FieldLabel}>날짜 시간<//>
        <${DateField} label="날짜" value=${f.date} onChange=${set('date')} trip=${getState().data.trip} />
        <div class="field-pair">
          <${TimeField} label="출발 시간" value=${f.startTime} onChange=${set('startTime')} placeholder="출발 시간" />
          <span class="field-pair__dash">–</span>
          <${TimeField} label="도착 시간" value=${f.endTime} onChange=${set('endTime')} placeholder="도착 시간" />
        </div>
      </div>
      ${bookingNo}${assignee}
      <${Collapsible} title="추가 정보" sub="예약처 · 터미널 · 좌석 · 메모" open=${more} onToggle=${() => setMore(!more)}>
        ${vendor}
        <${ChipField} title=${'출발 터미널' + (f.fromAirport ? ' · ' + f.fromAirport : '')} options=${TERMINALS.map((t) => ({ value: t, label: t, toggle: true }))} value=${f.fromTerminal} onChange=${set('fromTerminal')} />
        <${ChipField} title=${'도착 터미널' + (f.toAirport ? ' · ' + f.toAirport : '')} options=${TERMINALS.map((t) => ({ value: t, label: t, toggle: true }))} value=${f.toTerminal} onChange=${set('toTerminal')} />
        <${ChipField} title="좌석" options=${SEATS.map((t) => ({ value: t, label: t, toggle: true }))} value=${f.seat} onChange=${set('seat')} />
        ${memo}
      <//>`;
  } else if (type === '숙소') {
    body = html`
      <${TextField} title="숙소 이름" placeholder="예) 성산 오션뷰 펜션" value=${f.title} onInput=${set('title')} />
      <div class="field">
        <${FieldLabel}>체크인 체크아웃<//>
        <${DateRangeField} label="체크인 · 체크아웃" placeholder="체크인 – 체크아웃" start=${f.startDate} end=${f.endDate} labels=${['체크인', '체크아웃']} trip=${data.trip}
          onChange=${(a, b) => setF((x) => ({ ...x, startDate: a, endDate: b }))} />
        <div class="field-pair">
          <${SlotField} label="체크인 시간" value=${f.startTime} onChange=${set('startTime')} placeholder="체크인 시간" from="12:00" to="22:00" />
          <span class="field-pair__dash">–</span>
          <${SlotField} label="체크아웃 시간" value=${f.endTime} onChange=${set('endTime')} placeholder="체크아웃 시간" from="06:00" to="13:00" />
        </div>
      </div>
      <${TextField} title="지도 링크" placeholder="https://maps.app.goo.gl/…" value=${f.mapUrl} onInput=${set('mapUrl')}
        help="구글 지도 앱에서 공유 → 링크 복사로 붙여 넣어요" />
      <${TextField} title="주소" placeholder="예) 제주 서귀포시 성산읍 일출로 00" value=${f.address} onInput=${set('address')} />
      ${bookingNo}${assignee}${photos}
      <${Collapsible} title="추가 정보" sub="예약처 · 비용 · 객실 · 메모" open=${more} onToggle=${() => setMore(!more)}>
        ${vendor}${cost}
        <${TextField} title="객실 형태" placeholder="예) 오션뷰 디럭스 2인실" value=${f.roomType} onInput=${set('roomType')} />
        <${TextField} title="방 크기" placeholder="예) 32㎡" inputMode="decimal" value=${f.roomSize} onInput=${set('roomSize')}
          onBlur=${() => setF((x) => ({ ...x, roomSize: withSqm(x.roomSize) }))} />
        ${memo}
      <//>`;
  } else {
    body = html`
      <${ChipField}
        title="종류"
        scroll=${true}
        options=${kindOptions}
        value=${customKind ? '직접 입력' : f.subType}
        onChange=${(v) => {
          if (v === '직접 입력') {
            setCustomKind(true);
            setF((x) => ({ ...x, subType: '' }));
          } else {
            setCustomKind(false);
            setF((x) => ({ ...x, subType: v }));
          }
        }}
      />
      ${customKind && html`<${TextField} title="종류 이름" placeholder="예) 스노클링" value=${f.subType} onInput=${set('subType')}
        help="목록에 없는 종류를 적어요. 다음부터 칩으로 보여요" />`}
      <${TextField} title="예약명" placeholder="예) 렌터카 (4인승 SUV)" value=${f.title} onInput=${set('title')} />
      <div class="field">
        <${FieldLabel}>날짜 시간<//>
        <${PeriodField} trip=${data.trip} start=${{ date: f.startDate, time: f.startTime }} end=${{ date: f.endDate, time: f.endTime }}
          onChange=${(a, b) => setF((x) => ({ ...x, startDate: a.date, startTime: a.time, endDate: b.date, endTime: b.time }))} />
      </div>
      <${TextField} title="지도 링크" placeholder="https://maps.app.goo.gl/…" value=${f.mapUrl} onInput=${set('mapUrl')}
        help="구글 지도 앱에서 공유 → 링크 복사로 붙여 넣어요" />
      <${TextField} title="주소" placeholder="예) 간사이공항 1터미널 렌터카 카운터" value=${f.address} onInput=${set('address')} />
      ${bookingNo}${status}${assignee}${photos}
      <${Collapsible} title="추가 정보" sub="예약처 · 비용 · 인원 · 메모" open=${more} onToggle=${() => setMore(!more)}>
        ${vendor}${cost}
        <${TextField} title="인원" placeholder="예) 4명" value=${f.people} onInput=${set('people')} />
        ${memo}
      <//>`;
  }

  const title = (type === '기타' ? '기타 예약' : type) + (isEdit ? ' 수정' : ' 추가');
  const footer = isEdit
    ? html`<div class="modal__foot--split">
        <${Button} variant="delete" onClick=${remove} disabled=${busy}>삭제<//>
        <${Button} onClick=${save} disabled=${busy}>저장하기<//>
      </div>`
    : html`<${Button} onClick=${save} disabled=${busy}>저장하기<//>`;

  return html`<${Modal} title=${title} footer=${footer}>
    <div class="form">
      ${body}
      <${FormError} error=${error} />
    </div>
  <//>`;
}
