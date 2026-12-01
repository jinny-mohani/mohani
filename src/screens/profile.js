// 01 초대 진입 – 프로필 선택 · 01-1 선택됨
import { html, useState } from '../vendor/preact-htm.js';
import { Avatar, Button, Icon } from '../ui/components.js';
import { openOverlay } from '../overlay.js';
import { setMe, saveRow } from '../store.js';
import { activeMembers, randomCharacter, usedMemberIds, josa } from '../members.js';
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
 * 프로필 카드 고르기 (01).
 * used: 시트 기록상 누가 이미 쓰는 프로필 → '사용 중' 회색 글자 + 고르면 안내 (잠그지 않음, 12.01)
 * nowId: 지금 내 프로필 → '지금 나' · 흐리게 · 고를 수 없음 (다음 버전 '프로필 다시 고르기'용, 지금은 안 씀)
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
