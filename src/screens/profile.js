// 01 초대 진입 – 프로필 선택 · 01-1 선택됨
import { html, useState } from '../vendor/preact-htm.js';
import { Avatar, Button, Icon, Modal, Sheet } from '../ui/components.js';
import { openOverlay, closeOverlay, closeAllOverlays, replaceOverlay } from '../overlay.js';
import { setMe, saveRow, getState } from '../store.js';
import { activeMembers, randomCharacter, usedMemberIds, josa } from '../members.js';
import { toast } from '../ui/toast.js';
import { formatDay } from '../date.js';
import { MemberAddSheet } from './member-add.js';

function shortDate(s) {
  return formatDay(s).replace(/ \(.\)$/, ''); // 12.19
}

export function ProfileSelect({ data }) {
  const [picked, setPicked] = useState(null);
  const members = activeMembers(data);
  const owner = members.find((m) => m.isOwner);
  const { trip } = data;

  const addMe = () =>
    openOverlay(html`<${MemberAddSheet}
      title="목록에 나를 추가"
      button="추가하고 입장하기"
      profile=${randomCharacter(members.map((m) => m.profile))}
      onAdd=${async (m) => {
        const row = await saveRow('members', m, { by: m.name });
        setMe(row.id);
      }}
    />`);

  return html`<main class="full screen--tint">
    <h1 class="page-title">${trip.title}에<br />초대받았어요</h1>
    <p class="page-sub">
      ${owner ? owner.name + '님이 초대했어요 · ' : ''}${shortDate(trip.startDate)} – ${shortDate(trip.endDate)}
    </p>

    <h2 style="font-size:var(--fs-heading);font-weight:700;margin-top:40px">나는 누구인가요?</h2>
    <p class="muted" style="font-size:var(--fs-small);margin:4px 0 20px">
      ${picked ? '다시 누르면 선택이 취소돼요' : '내 프로필을 선택해 주세요'}
    </p>

    <${MemberGrid} members=${members} picked=${picked} onPick=${setPicked} used=${usedMemberIds(data)} />
    <button class="link-center" style="margin-top:20px" onClick=${addMe}>목록에 내가 없어요</button>
    <div class="full__spacer"></div>
    <${Button} disabled=${!picked} onClick=${() => setMe(picked)}>입장하기<//>
  </main>`;
}

/**
 * 프로필 카드 고르기 (01 · 프로필 다시 고르기 같이 씀).
 * used: 시트 기록상 누가 이미 쓰는 프로필 → '사용 중' 회색 글자 + 고르면 안내 (잠그지 않음, 12.01)
 * nowId: 지금 내 프로필 → '지금 나' · 흐리게 · 고를 수 없음
 */
function MemberGrid({ members, picked, onPick, used, nowId }) {
  const warn = picked && used.has(picked) && members.find((m) => m.id === picked);
  return html`<div class="member-grid" role="radiogroup" aria-label="내 프로필">
      ${members.map((m) => {
        const now = m.id === nowId;
        const tag = now ? '지금 나' : used.has(m.id) ? '사용 중' : '';
        return html`<button
          class=${'member-card' + (now ? ' member-card--now' : '')}
          role="radio"
          aria-checked=${picked === m.id ? 'true' : 'false'}
          aria-disabled=${now ? 'true' : null}
          key=${m.id}
          onClick=${() => !now && onPick(picked === m.id ? null : m.id)}
        >
          ${tag && html`<span class=${'member-card__tag' + (now ? ' member-card__tag--now' : '')}>${tag}</span>`}
          ${!now && html`<span class="member-card__check" aria-hidden="true">
            ${picked === m.id && html`<${Icon} name="check" size=${14} stroke=${2.5} />`}
          </span>`}
          <${Avatar} member=${m} size=${80} />
          <span class="member-card__name">${m.name}</span>
          <span class="member-card__rel">${m.relation || ' '}</span>
        </button>`;
      })}
    </div>
    ${warn && html`<p class="member-warn" role="status">${warn.name}님은 다른 폰에서 쓰고 있어요. 그래도 내가 ${josa(warn.name, '이', '')}면 골라도 돼요 (폰을 바꾼 경우 등).</p>`}`;
}

/** 프로필 다시 고르기 ① 확인 시트 (친구들 → 내 프로필 팝업 → '내가 아니에요', 12.01) */
export function RepickConfirm() {
  const { data, me } = getState();
  const mine = activeMembers(data).find((m) => m.id === me);
  const name = mine ? mine.name : '';
  return html`<${Sheet} title=${`지금 ${josa(name, '이', '가')} 아니에요?`} footer=${html`<div class="modal__foot--split">
      <${Button} variant="secondary" onClick=${() => closeOverlay()}>취소<//>
      <${Button} onClick=${() => replaceOverlay(html`<${ProfileRepick} />`)}>다시 고르기<//>
    </div>`}>
    <p class="lead" style="margin-top:-8px">이 여행에서 쓸 내 프로필을 다시 골라요.</p>
    <ul class="repick-notes">
      <li><${Icon} name="check" size=${18} stroke=${2} /><span>이 폰에서만 바뀌어요. 친구들 폰은 그대로예요.</span></li>
      <li><${Icon} name="check" size=${18} stroke=${2} /><span>지금까지 쓴 글·체크는 <b>${name}</b> 이름으로 남아요.</span></li>
    </ul>
  <//>`;
}

/** 프로필 다시 고르기 ② 고르기 (전체 화면, 01과 같은 카드) */
function ProfileRepick() {
  const { data, me } = getState();
  const [picked, setPicked] = useState(null);
  const members = activeMembers(data);
  const used = usedMemberIds(data);
  used.delete(me); // 내가 남긴 기록 때문에 다른 사람이 '사용 중'이 되는 건 어쩔 수 없지만, 지금 나는 '지금 나'로
  const target = members.find((m) => m.id === picked);
  const done = () => {
    setMe(picked);
    closeAllOverlays();
    toast(toRo(target.name) + ' 바꿨어요');
  };
  return html`<${Modal} title="프로필 다시 고르기" footer=${html`<${Button} disabled=${!picked} onClick=${done}>${target ? toRo(target.name) + ' 바꾸기' : '바꾸기'}<//>`}>
    <h2 class="repick-title">나는 누구인가요?</h2>
    <p class="muted" style="font-size:var(--fs-small);margin:4px 0 20px">${picked ? '다시 누르면 선택이 취소돼요' : '이 여행에서 쓸 내 프로필을 골라 주세요'}</p>
    <${MemberGrid} members=${members} picked=${picked} onPick=${setPicked} used=${used} nowId=${me} />
  <//>`;
}

/** '으로/로': 받침이 없거나 ㄹ 받침이면 '로' (지니로 · 하늘로 · 친구1로), 그 밖에는 '으로' (도윤으로) */
function toRo(w) {
  const c = String(w).charCodeAt(String(w).length - 1);
  const fin = c >= 0xac00 && c <= 0xd7a3 ? (c - 0xac00) % 28 : /[1780]$/.test(w) ? (/[178]$/.test(w) ? 8 : 21) : 0;
  return w + (fin === 0 || fin === 8 ? '로' : '으로');
}
