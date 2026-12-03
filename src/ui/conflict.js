// 12 동시 수정 알림 — 같은 항목을 다른 친구가 먼저 저장했을 때
import { html } from '../vendor/preact-htm.js';
import { Button, Icon } from './components.js';
import { openOverlay, closeOverlay } from '../overlay.js';

// 12.03 사용성 점검 5번: 무엇이 다른지 보고 고를 수 있게, 바뀐 칸만 '친구 / 나'로 보여 줘요
const LABELS = {
  title: '이름', name: '이름', destination: '목적지', startDate: '출발일', endDate: '도착일',
  startAt: '시작', endAt: '끝', address: '주소', mapUrl: '지도 링크', bookingNo: '예약번호', status: '상태',
  assignee: '담당', memo: '메모', vendor: '예약처', cost: '비용', direction: '구분', fromAirport: '출발 공항',
  fromTerminal: '출발 터미널', toAirport: '도착 공항', toTerminal: '도착 터미널', duration: '소요 시간',
  airline: '항공사', flightNo: '항공편', aircraft: '기종', seat: '좌석', roomType: '객실', roomSize: '방 크기',
  checkInTime: '체크인 시간', subType: '세부 종류', people: '인원', group: '구분', dueDate: '기한',
  category: '카테고리', hours: '운영시간', breakTime: '브레이크타임', waiting: '웨이팅', subtitle: '보조 제목',
  phone: '전화번호', parking: '주차', day: 'Day', placeName: '장소', relation: '관계', intro: '소개',
  photos: '사진', coverImage: '대표 이미지', profile: '프로필 사진',
};
const PICTURE = ['photos', 'coverImage', 'profile'];
const MAX_ROWS = 3;

const show = (v) => {
  const t = String(v == null ? '' : v).replace(/^(\d{4}-\d{2}-\d{2})T(\d\d:\d\d).*$/, '$1 $2').replace(/\s+/g, ' ').trim();
  return t || '(비어 있음)';
};

/** 내 글과 상대 글에서 다른 칸만 골라요 (내가 보낸 칸만 비교) */
export function diffRows(mine, theirs, table) {
  if (!mine || !theirs) return [];
  const out = [];
  Object.keys(mine).forEach((k) => {
    if (!LABELS[k]) return;
    const a = String(theirs[k] == null ? '' : theirs[k]);
    const b = String(mine[k] == null ? '' : mine[k]);
    if (a === b) return;
    const label = k === 'title' && table === 'checklist' ? '할 일' : k === 'title' && table === 'trips' ? '여행 이름' : LABELS[k];
    out.push(PICTURE.includes(k) ? { label, picture: true } : { label, theirs: show(a), mine: show(b) });
  });
  return out;
}

/** 'theirs'(상대 글로 두기 · 기본) 또는 'mine'(내 글로 바꾸기)을 돌려줘요.
 *  compare = { table, mine, theirs } 를 주면 다른 칸을 함께 보여 줘요 */
export function askConflict(name, compare) {
  const who = name || '다른 친구';
  const diffs = compare ? diffRows(compare.mine, compare.theirs, compare.table) : [];
  const more = diffs.length - MAX_ROWS;
  return new Promise((resolve) => {
    let picked = false;
    const pick = (v) => {
      picked = true;
      closeOverlay(() => resolve(v));
    };
    // 뒤로 가기·Esc로 닫혀도 답을 줘요 (기본 = 상대 글로 두기). 답이 없으면 저장이 멈춘 채로 남아요
    const onClose = () => {
      if (!picked) resolve('theirs');
    };
    openOverlay(html`<div>
      <div class="dim"></div>
      <section class="dialog conflict" role="alertdialog" aria-modal="true" aria-labelledby="conflict-title">
        <${Icon} name="circle-alert" size=${28} />
        <h2 id="conflict-title">${who}님이 먼저 수정했어요</h2>
        <p>같은 항목을 ${who}님이 방금 저장했어요.<br />어떤 글을 남길까요?</p>
        ${diffs.length > 0 && html`<dl class="conflict__diff">
          ${diffs.slice(0, MAX_ROWS).map((d) => html`<div class="conflict__row">
            <dt>${d.label}</dt>
            ${d.picture
              ? html`<dd class="conflict__pic">서로 달라요</dd>`
              : html`<dd><span>${who}</span><b>${d.theirs}</b></dd><dd><span>나</span><b>${d.mine}</b></dd>`}
          </div>`)}
          ${more > 0 && html`<p class="conflict__more">그 밖에 ${more}칸이 더 달라요</p>`}
        </dl>`}
        <div class="stack-btns">
          <${Button} onClick=${() => pick('theirs')}>${who}님 글로 두기<//>
          <${Button} variant="secondary" onClick=${() => pick('mine')}>내 글로 바꾸기<//>
        </div>
      </section>
    </div>`, { onClose });
  });
}
