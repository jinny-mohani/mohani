// 01 초대 진입 – 프로필 선택 · 01-1 선택됨
import { html, useState, useEffect } from '../vendor/preact-htm.js';
import { Avatar, Button, Icon, Sheet } from '../ui/components.js';
import { openOverlay, closeOverlay } from '../overlay.js';
import { setMe, saveRow, getState, claimSeat, joinAsNew } from '../store.js';
import { api } from '../api.js';
import { toast } from '../ui/toast.js';
import { Loading, LoadError } from './entry.js';
import { activeMembers, randomCharacter, usedMemberIds, josa } from '../members.js';
import { formatDay } from '../date.js';
import { MemberAddSheet, usedProfiles } from './member-add.js';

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
      usedBy=${usedProfiles(data)}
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
 */
function MemberGrid({ members, picked, onPick, used }) {
  const warn = picked && used.has(picked) && members.find((m) => m.id === picked);
  return html`<div class="member-grid" role="radiogroup" aria-label="내 프로필">
      ${members.map((m) => {
        return html`<button
          class="member-card"
          role="radio"
          aria-checked=${picked === m.id ? 'true' : 'false'}
          key=${m.id}
          onClick=${() => onPick(picked === m.id ? null : m.id)}
        >
          ${used.has(m.id) && html`<span class="member-card__tag">사용 중</span>`}
          <span class="member-card__check" aria-hidden="true">
            ${picked === m.id && html`<${Icon} name="check" size=${14} stroke=${2.5} />`}
          </span>
          <${Avatar} member=${m} size=${80} />
          <span class="member-card__name">${m.name}</span>
          <span class="member-card__rel">${m.relation || ' '}</span>
        </button>`;
      })}
    </div>
    ${warn && html`<p class="member-warn" role="status">${warn.name}님은 다른 폰에서 쓰고 있어요. 그래도 내가 ${josa(warn.name, '이', '')}면 골라도 돼요 (폰을 바꾼 경우 등).</p>`}`;
}

/* ───── beta (Supabase) · 3단계: 보이지 않는 계정으로 자리 고르기 ─────
 * B1 링크 열기 · 나는 누구? — 빈 자리를 골라 '○○로 참여하기'
 * B5 새 폰 — 연결 안 한 계정이 쓰던 자리는 확인 후 가져오고, 계정을 연결한 자리는 잠겨요
 * B2 목록에 내가 없어요 → 새 멤버로 참여
 * '사용 중' 짐작 표시(시트 기록 이름으로 추측) 대신 서버가 알려 주는 진짜 상태(taken · locked)를 써요 */

/** '하늘로' · '민지로' · '지율로'(ㄹ 받침) · '수안으로' */
function withRo(word) {
  const w = String(word || '');
  const c = w.charCodeAt(w.length - 1);
  if (c >= 0xac00 && c <= 0xd7a3) {
    const jong = (c - 0xac00) % 28;
    return w + (jong === 0 || jong === 8 ? '로' : '으로');
  }
  return w + '로';
}

export function SeatSelect() {
  const { current } = getState();
  const [preview, setPreview] = useState(null);
  const [error, setError] = useState('');
  const [picked, setPicked] = useState(null);
  const [busy, setBusy] = useState(false);

  const load = () => {
    setError('');
    api.preview(current).then(setPreview).catch((e) => setError(e.message || '불러오지 못했어요.'));
  };
  useEffect(load, [current]);

  if (error) return html`<${LoadError} message=${error} onRetry=${load} />`;
  if (!preview) return html`<${Loading} />`;

  const { trip, members } = preview;
  const owner = members.find((m) => m.isOwner);
  const free = members.filter((m) => !m.taken);
  const taken = members.filter((m) => m.taken); // 아래에 따로 (잘못 고르기 예방 · 닐슨 5번)
  const chosen = members.find((m) => m.id === picked);
  const used = {};
  members.forEach((m) => { if (m.profile) used[String(m.profile)] = m.name; });

  const enter = async (m, takeover = false) => {
    setBusy(true);
    try {
      await claimSeat(m.id, takeover);
    } catch (e) {
      setBusy(false);
      if (e.code === 'seat_taken') return openOverlay(html`<${TakeoverSheet} member=${m} onYes=${() => enter(m, true)} />`);
      toast(e.message || '들어가지 못했어요. 다시 시도해 주세요');
      if (e.code === 'seat_locked') { setPicked(null); load(); }
    }
  };
  const pick = (m) => {
    if (m.locked) return;
    if (m.taken) return openOverlay(html`<${TakeoverSheet} member=${m} onYes=${() => enter(m, true)} />`); // B5
    setPicked(picked === m.id ? null : m.id);
  };
  const addMe = () => openOverlay(html`<${MemberAddSheet}
    title="새 멤버로 참여" button="참여하기" lead="친구들에게 보일 내 프로필이에요"
    profile=${randomCharacter(members.map((m) => m.profile))} usedBy=${used}
    onAdd=${(m) => joinAsNew(m)} />`);

  return html`<main class="full screen--tint">
    <p class="page-sub" style="margin-top:0">${owner ? owner.name + '님이 초대했어요' : '초대받은 여행이에요'}</p>
    <h1 class="page-title">${trip.title}</h1>
    <p class="page-sub">${shortDate(trip.startDate)} – ${shortDate(trip.endDate)}</p>

    <h2 style="font-size:var(--fs-heading);font-weight:700;margin-top:40px">이 여행에서 나는 누구예요?</h2>
    <p class="muted" style="font-size:var(--fs-small);margin:4px 0 20px">
      ${free.length ? '내 자리를 골라 주세요' : '빈 자리가 없어요. 목록에 없으면 새 멤버로 참여해요'}
    </p>

    ${free.length > 0 && html`<div class="member-grid" role="radiogroup" aria-label="빈 자리">
      ${free.map((m) => html`<button class="member-card" role="radio" key=${m.id}
          aria-checked=${picked === m.id ? 'true' : 'false'} aria-label=${m.name} onClick=${() => pick(m)}>
          <span class="member-card__check" aria-hidden="true">
            ${picked === m.id && html`<${Icon} name="check" size=${14} stroke=${2.5} />`}
          </span>
          <${Avatar} member=${m} size=${80} />
          <span class="member-card__name">${m.name}</span>
          <span class="member-card__rel">${m.isOwner ? '만든 사람' : m.relation || ' '}</span>
        </button>`)}
    </div>`}
    <button class="link-center" style="margin-top:20px" onClick=${addMe}>목록에 내가 없어요</button>

    ${taken.length > 0 && html`<section class="seat-joined">
      <h3>이미 들어온 친구</h3>
      <p>폰을 바꿨다면 내 자리를 눌러 다시 들어올 수 있어요</p>
      <ul>
        ${taken.map((m) => html`<li key=${m.id}><button class=${'seat-joined__item' + (m.locked ? ' seat-joined__item--locked' : '')}
            aria-disabled=${m.locked ? 'true' : null} aria-label=${m.name + (m.locked ? ', 계정 연결됨' : ', 폰을 바꿨다면 다시 들어오기')} onClick=${() => pick(m)}>
          <${Avatar} member=${m} size=${40} />
          <span class="seat-joined__name">${m.name}${m.isOwner ? html`<small>만든 사람</small>` : ''}</span>
          ${m.locked ? html`<span class="seat-joined__tag"><${Icon} name="lock" size=${12} stroke=${2} />계정 연결됨</span>`
            : html`<${Icon} name="select-right" size=${18} stroke=${1.8} />`}
        </button></li>`)}
      </ul>
    </section>`}

    <div class="full__spacer"></div>
    ${free.length
      ? html`<${Button} disabled=${!chosen || busy} onClick=${() => enter(chosen)}>${busy ? '들어가는 중…' : chosen ? withRo(chosen.name) + ' 참여하기' : '내 자리를 골라 주세요'}<//>`
      : html`<${Button} onClick=${addMe}>새 멤버로 참여하기<//>`}
  </main>`;
}

/** B5 다른 폰에서 쓰던 자리 가져오기 확인 */
function TakeoverSheet({ member, onYes }) {
  return html`<${Sheet} title=${member.name + '님 자리로 들어갈까요?'} footer=${html`<div class="sheet-actions">
      <${Button} onClick=${() => { closeOverlay(); onYes(); }}>${withRo(member.name)} 들어가기<//>
      <button class="link-center" onClick=${() => closeOverlay()}>다시 고를게요</button>
    </div>`}>
    <p class="lead" style="margin-top:0">${member.name}님이 다른 폰에서 쓰고 있는 자리예요. ${member.name}님 본인이 폰을 바꿨을 때만 들어가 주세요.</p>
    <ul class="takeover-notes">
      <li>예전 폰은 이 자리에서 나가게 돼요.</li>
      <li>나만 보는 목록도 이 폰으로 옮겨 와요.</li>
      <li>계정을 연결해 두면 다른 사람이 가져갈 수 없어요.</li>
    </ul>
  <//>`;
}
