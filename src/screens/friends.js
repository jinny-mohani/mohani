// 11 친구들 · 11-1 내 프로필 수정 · 11-2 프로필 사진 선택 · 11-3 멤버 추가
import { html, useState } from '../vendor/preact-htm.js';
import { Avatar, Button, Icon, Modal, TextArea, TextField, FormError } from '../ui/components.js';
import { openOverlay, closeOverlay } from '../overlay.js';
import { getState, saveRow, uploadPhoto } from '../store.js';
import { saveLater } from '../save.js';
import { activeMembers, randomCharacter } from '../members.js';
import { inviteUrl, copyText } from '../share.js';
import { toast } from '../ui/toast.js';
import { MemberAddSheet, ProfilePicker, usedProfiles } from './member-add.js';
import { FriendProfile } from './home.js';
import { BETA } from '../config.js';
import { MeModal } from '../link.js';
import { cachedUser } from '../supa.js';

/** C4 내 카드 안 '계정 연결' 줄 (beta) — 늘 보는 친구들 탭에서도 내 정보로 (닐슨 7번 · 유연성) */
function AccountRow() {
  const u = cachedUser();
  const names = (u.providers || []).map((p) => ({ google: 'Google', kakao: '카카오' }[p] || p)).join(' · ');
  return html`<button class="friend__account" onClick=${() => openOverlay(html`<${MeModal} />`)}>
    <${Icon} name=${u.linked ? 'circle-check' : 'lock'} size=${18} />
    <b>${u.linked ? names + ' 연결됨' : '계정 연결'}</b>
    <span>${u.linked ? '' : '이 폰에만 저장돼 있어요'}</span>
    <${Icon} name="select-right" size=${18} stroke=${1.8} />
  </button>`;
}

function FriendRow({ m, isMe }) {
  const rel = [m.isOwner && '개설자', m.relation && m.relation !== '개설자' && m.relation].filter(Boolean).join(' · ');
  // 카드를 누르면 03-8 프로필 팝업 (나도 같음). 내 정보 수정은 연필 버튼만 (11.28)
  const open = () => openOverlay(html`<${FriendProfile} member=${m} />`);
  // 피그마 11.22 '친구글-목록': 흰 카드 · 큰 프로필(80) 옆에 이름·소개, 아래에 긴 소개
  return html`<li class="friend">
    <button class="friend__open" aria-label=${(isMe ? '내' : m.name) + ' 프로필 보기'} onClick=${open}></button>
    <div class="friend__top">
      <${Avatar} member=${m} size=${80} />
      <div class="friend__body">
        <div class="friend__name"><b>${m.name}</b>${isMe && html`<span class="me-label">나</span>`}</div>
        ${rel && html`<p class="friend__rel">${rel}</p>`}
      </div>
    </div>
    ${m.intro && html`<p class="friend__intro clamp-2">${m.intro}</p>`}
    ${isMe && BETA && html`<${AccountRow} />`}
    ${isMe && html`<button class="icon-btn friend__edit" aria-label="내 프로필 수정" onClick=${() => openOverlay(html`<${ProfileEdit} />`)}>
      <${Icon} name="pencil" size=${16} /></button>`}
  </li>`;
}

export function Friends({ data, me }) {
  const members = activeMembers(data);
  // 나를 맨 위로
  const sorted = [...members.filter((m) => m.id === me), ...members.filter((m) => m.id !== me)];
  const addMember = () => openOverlay(html`<${MemberAddSheet}
    profile=${randomCharacter(members.map((m) => m.profile))}
    usedBy=${usedProfiles(data)}
    onAdd=${(m) => { saveLater('members', m); toast(`${m.name}님을 추가했어요. 초대 링크를 보내 주세요`); }} />`);

  return html`<main class="screen screen--tint">
    <header class="big-title friends-title">
      <h1>친구들</h1>
      <span>
        <button class="round-btn" aria-label="멤버 추가" onClick=${addMember}><${Icon} name="user-plus" size=${22} /></button>
      </span>
    </header>
    <div class="page">
      <ul class="friends">${sorted.map((m) => html`<${FriendRow} key=${m.id} m=${m} isMe=${m.id === me} />`)}</ul>
      ${/* 12.03 사용성 점검 13번: 멤버 추가(머리 아이콘)와 초대(링크 보내기)를 나눠 보여 줘요 */ ''}
      <section class="invite-card" aria-labelledby="invite-title">
        <h2 id="invite-title">친구 초대</h2>
        <p>링크를 받은 친구는 자기 프로필을 골라 들어와요.</p>
        <button class="btn btn--secondary invite-card__btn" onClick=${() => copyText(inviteUrl(getState().current))}><${Icon} name="link" size=${18} stroke=${2} />초대 링크 복사</button>
      </section>
    </div>
  </main>`;
}

/** 11-1 내 프로필 수정 (전체 화면 팝업) */
function ProfileEdit() {
  const { data, me } = getState();
  const mine = data.members.find((m) => m.id === me);
  const [f, setF] = useState({ name: mine.name || '', relation: mine.relation || '', intro: mine.intro || '', profile: mine.profile || '' });
  const [photo, setPhoto] = useState(null); // 새로 고른 사진 { dataUrl }
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const set = (k) => (v) => setF((x) => ({ ...x, [k]: v && v.currentTarget ? v.currentTarget.value : v }));

  const pick = () => openOverlay(html`<${ProfilePicker} current=${f.profile} photo=${photo} usedBy=${usedProfiles(data, me)}
    onPick=${(v) => { if (typeof v === 'string') { setPhoto(null); set('profile')(v); } else { setPhoto(v); } }} />`);

  const save = async () => {
    if (!f.name.trim()) return setError('이름을 입력해 주세요.');
    setBusy(true);
    try {
      const profile = photo ? await uploadPhoto(photo.dataUrl, photo.mimeType) : f.profile;
      saveLater('members', { id: me, name: f.name.trim(), relation: f.relation.trim(), intro: f.intro.trim(), profile }, mine.updatedAt);
      closeOverlay();
      toast('프로필을 저장했어요');
    } catch (e) {
      setError((e.message || '저장 안 됨') + ' · 다시 시도해 주세요');
      setBusy(false);
    }
  };

  const preview = photo ? { name: f.name, profile: '' } : { name: f.name, profile: f.profile };
  return html`<${Modal} title="내 프로필" footer=${html`<${Button} onClick=${save} disabled=${busy}>${busy ? '저장 중…' : '저장하기'}<//>`}>
    <div class="form">
      <button class="profile-pick" aria-label="프로필 사진 바꾸기" onClick=${pick}>
        ${photo ? html`<span class="avatar" style="width:88px;height:88px"><img src=${photo.dataUrl} alt="" /></span>` : html`<${Avatar} member=${preview} size=${88} />`}
        <span class="member-add__pencil"><${Icon} name="pencil" size=${14} /></span>
      </button>
      <${TextField} title="이름" value=${f.name} maxLength="20" onInput=${set('name')} />
      <${TextField} title="간단 소개" placeholder="예) 지니의 대학 동기" value=${f.relation} maxLength="30" onInput=${set('relation')} />
      <${TextArea} title="소개" maxLines=${3} placeholder=${'예) 사진 담당이에요.\n가고 싶은 곳 있으면 장소에 올려주세요!'} value=${f.intro} onInput=${set('intro')} />
      <${FormError} error=${error} />
    </div>
  <//>`;
}

