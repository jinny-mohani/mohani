// 13-2 새 여행 › 멤버 추가 · 11-3 친구들 › 멤버 추가 (전체 화면 팝업 — 입력 3칸 + 키보드라 시트는 비좁음, Nov 17)
// 11-2 프로필 사진 선택도 여기 (내 프로필 수정과 멤버 추가가 같이 써요)
import { html, useState } from '../vendor/preact-htm.js';
import { Avatar, Button, Icon, Modal, Sheet, TextField, FormError } from '../ui/components.js';
import { openOverlay, closeOverlay } from '../overlay.js';
import { activeMembers, profileSrc, CHARACTER_COUNT } from '../members.js';
import { resizeImage } from '../image.js';
import { toast } from '../ui/toast.js';

/** 이 여행에서 쓰는 캐릭터 { 번호: 이름 } (exceptId는 빼요 — 내 것) */
export function usedProfiles(data, exceptId) {
  const used = {};
  activeMembers(data).forEach((m) => { if (m.id !== exceptId && m.profile) used[String(m.profile)] = m.name; });
  return used;
}

/**
 * onAdd({ name, relation, profile }) 를 부르고, 성공하면 닫혀요.
 * onAdd가 Promise를 돌려주면 저장이 끝날 때까지 버튼을 막아요.
 */
export function MemberAddSheet({ onAdd, profile: initialProfile, usedBy = {}, title = '멤버 추가', button = '추가하기', lead = '추가하면 이 친구도 초대 링크로 들어와서 자기 프로필을 고를 수 있어요' }) {
  const [profile, setProfile] = useState(initialProfile);
  const [name, setName] = useState('');
  const [relation, setRelation] = useState('');
  const [intro, setIntro] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const submit = async (e) => {
    if (e) e.preventDefault();
    if (!name.trim()) {
      setError('이름을 입력해 주세요.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      await onAdd({ name: name.trim(), relation: relation.trim(), intro: intro.trim(), profile });
      closeOverlay();
    } catch (err) {
      setError(err.message || '저장하지 못했어요. 다시 시도해 주세요.');
      setBusy(false);
    }
  };

  // 연필을 누르면 11-2 캐릭터 고르기 (12.05 사용자 보고: 눌러도 아무 일 없었음)
  const pickProfile = () => openOverlay(html`<${ProfilePicker} current=${profile} usedBy=${usedBy} allowPhoto=${false} currentLabel="지금 캐릭터"
    onPick=${(v) => { if (typeof v === 'string') setProfile(v); }} />`);

  return html`<${Modal} title=${title} footer=${html`<${Button} onClick=${submit} disabled=${busy}>${busy ? '저장 중…' : button}<//>`}>
    <p class="lead" style="margin-top:0">${lead}</p>
    <form class="form" style="margin-top:20px" onSubmit=${submit}>
      <button type="button" class="member-add__avatar" aria-label="프로필 캐릭터 바꾸기" onClick=${pickProfile}>
        <${Avatar} member=${{ name: name || ' ', profile }} size=${72} />
        <span class="member-add__pencil" aria-hidden="true"><${Icon} name="pencil" size=${14} /></span>
      </button>
      <${TextField}
        title="이름"
        placeholder="예) 도윤"
        value=${name}
        maxLength="20"
        onInput=${(e) => setName(e.currentTarget.value)}
      />
      <${TextField}
        title="간단 소개"
        placeholder="예) 지니의 사촌"
        value=${relation}
        maxLength="30"
        onInput=${(e) => setRelation(e.currentTarget.value)}
      />
      <${TextField}
        title="소개 (선택)"
        placeholder="예) 운전 가능해요"
        value=${intro}
        maxLength="40"
        onInput=${(e) => setIntro(e.currentTarget.value)}
        help="한 줄 · 친구들 목록에 보여요"
      />
      <${FormError} error=${error} />
    </form>
  <//>`;
}

/** 11-2 프로필 사진 선택 — 직접 등록 + 캐릭터 6종, 다른 친구가 쓰는 캐릭터는 고를 수 없어요 (피그마) */
// usedBy: { 캐릭터 번호: 쓰는 사람 이름 } · allowPhoto: '직접 등록' 칸 보이기 (멤버 추가는 캐릭터만 — 사진은 친구가 직접)
export function ProfilePicker({ current, photo, onPick, usedBy = {}, allowPhoto = true, currentLabel = '지금 내 사진' }) {
  const [sel, setSel] = useState(photo || String(current || ''));

  const upload = async (e) => {
    const file = e.currentTarget.files && e.currentTarget.files[0];
    if (!file) return;
    try { setSel(await resizeImage(file, 600, 0.8, { keepAlpha: true })); } catch (err) { toast(err.message); }
  };
  const isPhoto = sel && typeof sel === 'object';
  const ownPhoto = isPhoto ? sel.dataUrl : /^https?:/.test(String(sel)) ? sel : '';

  return html`<${Sheet} title="프로필 사진 선택" footer=${html`<${Button} disabled=${!sel} onClick=${() => { onPick(sel); closeOverlay(); }}>선택 완료<//>`}>
    <p class="lead" style="margin-top:-8px">다른 친구가 쓰고 있는 캐릭터는 고를 수 없어요</p>
    <div class="char-grid">
      ${Array.from({ length: CHARACTER_COUNT }, (_, i) => String(i + 1)).map((n) => {
        const taken = usedBy[n];
        const on = sel === n;
        return html`<button class=${'char' + (on ? ' char--on' : '') + (taken ? ' char--taken' : '')} disabled=${!!taken}
          aria-pressed=${on ? 'true' : 'false'} key=${n} onClick=${() => setSel(n)}
          aria-label=${'캐릭터 ' + n + (taken ? ', ' + taken + ' 사용 중' : '')}>
          <span class="char__img"><img src=${profileSrc(n)} alt="" />
            ${taken && html`<span class="char__lock"><${Icon} name="lock" size=${12} stroke=${2} /></span>`}
            ${on && html`<span class="char__check"><${Icon} name="check" size=${12} stroke=${2.5} /></span>`}
          </span>
          ${taken ? html`<span class="char__taken">${taken} · 사용 중</span>` : on ? html`<b class="char__label">${String(current) === n ? currentLabel : '고른 사진'}</b>` : null /* '선택 가능' 글자는 뺌 (12.01) */}
        </button>`;
      })}
      ${allowPhoto && html`<label class=${'char' + (ownPhoto ? ' char--on' : '')}>
        <span class="char__img char__img--upload">
          ${ownPhoto ? html`<img src=${ownPhoto} alt="" style="border-radius:50%;object-fit:cover" />` : html`<${Icon} name="image-plus" size=${24} />`}
        </span>
        ${ownPhoto ? html`<b class="char__label">고른 사진</b>` : html`<b>직접 등록</b>`}
        <input type="file" accept="image/*" class="sr-only" onChange=${upload} />
      </label>`}
    </div>
  <//>`;
}
