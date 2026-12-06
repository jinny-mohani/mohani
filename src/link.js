// 계정 연결 화면들 (2차 로그인 · 4단계, ?beta에서만) — 와이어프레임 3판 A4 · A6 · B4 · B6 · C1 · C2 · C4
// 연결은 선택이에요(C안). 보이지 않는 계정에 카카오·구글을 붙여 두면 폰을 바꿔도 여행·내 자리·나만 보는 목록이 이어져요.
import { html, useState, useEffect } from './vendor/preact-htm.js';
import { Button, CheckRow, Icon, Modal, Sheet } from './ui/components.js';
import { openOverlay, closeOverlay } from './overlay.js';
import { toast } from './ui/toast.js';
import { SUPA, STORE_PREFIX, HOME_QUERY } from './config.js';
import { startOAuth, finishOAuth, fetchUser, cachedUser, clearLocal, deletePreview, deleteMe } from './supa.js';

const PROVIDER_NAME = { google: 'Google', kakao: '카카오' };
const AFTER = STORE_PREFIX + 'after'; // 새로 연 뒤 보여 줄 알림 한 줄 (sessionStorage)
const NUDGED = (kind) => STORE_PREFIX + 'nudged.' + kind; // 권하기는 종류마다 딱 한 번 ('나중에'면 다시 안 물음)

/** 구글 'G' 표시 (구글 로그인 버튼 안내에 맞춘 4색) */
const GoogleMark = () => html`<svg width="20" height="20" viewBox="0 0 48 48" aria-hidden="true">
  <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"/>
  <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"/>
  <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"/>
  <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"/>
</svg>`;

/** 카카오 말풍선 표시 (카카오 로그인 디자인 안내: 노란 바탕 #FEE500 + 검은 말풍선) */
const KakaoMark = () => html`<svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true">
  <path fill="#000" d="M12 3C6.48 3 2 6.5 2 10.82c0 2.8 1.86 5.25 4.66 6.63-.2.75-.74 2.72-.85 3.14-.13.52.19.51.4.37.17-.11 2.62-1.78 3.68-2.5.69.1 1.39.15 2.11.15 5.52 0 10-3.5 10-7.8S17.52 3 12 3z"/>
</svg>`;

/** 연결 버튼들. mode: link(지금 계정에 붙이기) | signin(연결해 둔 계정으로 불러오기) */
export function LinkButtons({ mode = 'link' }) {
  const [busy, setBusy] = useState('');
  const go = async (provider) => {
    setBusy(provider);
    try {
      await startOAuth(provider, mode); // 카카오·구글 화면으로 이동해요
    } catch (e) {
      setBusy('');
      toast(e.message || '연결을 시작하지 못했어요');
    }
  };
  const verb = mode === 'signin' ? '불러오기' : '연결';
  const label = (p) => busy === p ? PROVIDER_NAME[p] + '로 이동 중…' : PROVIDER_NAME[p] + '로 ' + verb;
  // 순서: 카카오 → Google (한국에서 더 많이 쓰는 쪽을 위에)
  return html`<div class="link-btns">
    <button class="link-btn link-btn--kakao" disabled=${!!busy} onClick=${() => go('kakao')}>
      <${KakaoMark} />${label('kakao')}
    </button>
    <button class="link-btn link-btn--google" disabled=${!!busy} onClick=${() => go('google')}>
      <${GoogleMark} />${label('google')}
    </button>
  </div>`;
}

/** A4(만든 직후) · B4(나만 보는 목록 첫 저장) 연결 권하기 */
function NudgeSheet({ kind }) {
  const t = kind === 'create'
    ? { title: '만든 여행을 지켜 주세요', body: '계정을 연결하면 폰을 바꾸거나 앱을 지워도 이 여행을 다시 열 수 있어요.' }
    : { title: '나만 보는 목록, 다른 폰에서도 볼까요?', body: '지금은 이 폰에서만 열려요. 계정을 연결하면 폰을 바꿔도 그대로 이어져요.' };
  return html`<${Sheet} title=${t.title}>
    <p class="lead" style="margin-top:-4px">${t.body}</p>
    <div style="margin-top:20px"><${LinkButtons} /></div>
    <button class="link-center" style="display:block;margin:12px auto 0" onClick=${() => closeOverlay()}>나중에 할게요</button>
    <p class="link-note">내 정보에서 언제든 연결할 수 있어요</p>
  <//>`;
}

/** 권하기: 연결 안 했고, 이 종류를 아직 안 물었을 때 한 번만 */
export function maybeNudge(kind, delay = 400) {
  if (!SUPA || cachedUser().linked) return;
  try {
    if (localStorage.getItem(NUDGED(kind))) return;
    localStorage.setItem(NUDGED(kind), '1');
  } catch (e) { return; }
  setTimeout(() => openOverlay(html`<${NudgeSheet} kind=${kind} />`), delay);
}

// B4: 개인 체크 리스트를 처음 저장했을 때 (store.js가 알려 줘요)
if (SUPA) window.addEventListener('hg:personal-saved', () => maybeNudge('personal'));

/** C1 내 정보 · 연결 전 / C2 연결 후 */
export function MeModal() {
  const [u, setU] = useState(cachedUser());
  useEffect(() => { fetchUser().then(setU).catch(() => {}); }, []);
  const names = (u.providers || []).map((p) => PROVIDER_NAME[p] || p).join(' · ');
  return html`<${Modal} title="내 정보">
    ${u.linked
      ? html`<section class="me-box">
          <span class="me-box__icon"><${Icon} name="check" size=${20} stroke=${2.5} /></span>
          <div>
            <b>${names} 연결됨</b>
            ${u.email && html`<p>${maskEmail(u.email)}</p>`}
          </div>
        </section>
        <p class="me-help">폰을 바꾸면 시작 화면의 '내 여행 불러오기'로 다시 들어와요.<br />여행마다 쓰는 이름·사진은 그 여행의 친구들 탭에서 고쳐요.</p>
        <div class="me-actions">
          <button class="link-center" onClick=${() => openOverlay(html`<${LogoutSheet} />`)}>로그아웃</button>
        </div>`
      : html`<section class="me-warn">
          <b>이 폰에만 저장돼 있어요</b>
          <p>폰을 바꾸거나 앱을 지우면 여행과 나만 보는 목록을 다시 열 수 없어요. 계정을 연결해 두세요.</p>
        </section>
        <div style="margin-top:20px"><${LinkButtons} /></div>`}
    <nav class="me-links" aria-label="약관">
      <a href="terms.html" target="_blank" rel="noopener">이용약관<${Icon} name="chevron-right" size=${20} /></a>
      <a href="privacy.html" target="_blank" rel="noopener">개인정보처리방침<${Icon} name="chevron-right" size=${20} /></a>
    </nav>
    <div class="me-delete">
      <button class="link-center" onClick=${() => openOverlay(html`<${DeleteModal} linked=${u.linked} />`)}>${u.linked ? '계정 삭제' : '내 정보 지우기'}</button>
    </div>
  <//>`;
}

/**
 * C3 지우기 확인 — 지워지는 것과 남는 것을 먼저 보여 주고, 확인 체크를 해야 버튼이 켜져요(닐슨 5번 오류 예방).
 * 삭제 버튼은 앱 규칙대로 회색(12.03 사용성 점검 20번). 연결 전이면 '내 정보 지우기', 연결 후면 '계정 삭제'.
 */
function DeleteModal({ linked }) {
  const [pre, setPre] = useState(null);
  const [err, setErr] = useState('');
  const [ok, setOk] = useState(false);
  const [busy, setBusy] = useState(false);
  const load = () => { setErr(''); deletePreview().then(setPre).catch((e) => setErr(e.message || '불러오지 못했어요')); };
  useEffect(load, []);
  const verb = linked ? '계정 삭제' : '내 정보 지우기';
  const run = async () => {
    setBusy(true);
    try {
      await deleteMe();
    } catch (e) {
      setBusy(false);
      toast((e.message || '지우지 못했어요') + ' 다시 시도해 주세요.');
      return;
    }
    clearLocal(); // 이 폰의 계정·여행 기록도 함께
    sessionStorage.setItem(AFTER, linked ? '계정을 삭제했어요' : '내 정보를 지웠어요');
    location.replace(location.pathname + HOME_QUERY);
  };
  const solo = (pre && pre.solo) || [];
  const shared = (pre && pre.shared) || 0;
  return html`<${Modal} title=${verb} footer=${html`<div class="sheet-actions">
      <${Button} variant="delete" disabled=${!pre || !ok || busy} onClick=${run}>${busy ? '지우는 중…' : verb}<//>
      <button class="link-center" onClick=${() => closeOverlay()}>취소</button>
    </div>`}>
    <h2 class="del-title">${linked ? '계정을 삭제할까요?' : '내 정보를 지울까요?'}</h2>
    <p class="lead" style="margin-top:4px">지우면 되돌릴 수 없어요</p>
    ${err
      ? html`<div class="del-box"><p>${err}</p><button class="link-center" onClick=${load}>다시 불러오기</button></div>`
      : !pre
        ? html`<div class="del-box"><p>확인하는 중…</p></div>`
        : html`<div class="del-box">
            <b>지워져요</b>
            <ul>
              ${linked && html`<li>연결한 카카오·Google 정보와 이메일</li>`}
              <li>나만 보는 체크 리스트</li>
              ${solo.length > 0 && html`<li>나 혼자 쓰던 여행 ${solo.length}개, 사진까지 모두<small>${solo.join(', ')}</small></li>`}
              <li>이 폰에 저장된 여행 기록</li>
            </ul>
            ${shared > 0 && html`<b class="del-box__next">남아요</b>
            <ul>
              <li>친구들과 같이 쓴 예약·일정·장소 (여행 ${shared}개)</li>
              <li>그 여행의 내 자리는 '떠난 친구'로 바뀌어요</li>
            </ul>`}
          </div>
          <div class="del-confirm" style="margin-top:16px"><${CheckRow} checked=${ok} label="위 내용을 확인했어요" onToggle=${() => setOk(!ok)} /></div>`}
  <//>`;
}

/** 'jinny.heo@gmail.com' → 'ji***@gmail.com' (화면 너머로 보여도 괜찮게) */
function maskEmail(e) {
  const [id, host] = String(e).split('@');
  return host ? id.slice(0, 2) + '***@' + host : e;
}

function LogoutSheet() {
  const out = () => {
    clearLocal(); // 이 폰의 계정·여행 기록을 지우고 처음 화면으로 (서버의 여행은 그대로)
    location.replace(location.pathname + HOME_QUERY);
  };
  return html`<${Sheet} title="로그아웃할까요?" footer=${html`<div class="sheet-actions">
      <${Button} onClick=${out}>로그아웃<//>
      <button class="link-center" onClick=${() => closeOverlay()}>취소</button>
    </div>`}>
    <p class="lead" style="margin-top:0">이 폰에서 여행이 안 보이게 돼요. 다시 보려면 시작 화면의 '내 여행 불러오기'를 눌러요.</p>
  <//>`;
}

/** B6 시작 화면 '내 여행 불러오기' */
export function SignInSheet() {
  return html`<${Sheet} title="내 여행 불러오기">
    <p class="lead" style="margin-top:-4px">계정을 연결해 둔 여행과 내 자리, 나만 보는 목록을 그대로 불러와요.</p>
    <div style="margin-top:20px"><${LinkButtons} mode="signin" /></div>
  <//>`;
}

/** 이미 다른 폰에서 연결한 카카오·구글이면: 그 계정으로 불러올지 묻기 */
function AlreadyLinkedSheet({ provider, sameEmail }) {
  const name = PROVIDER_NAME[provider] || provider;
  const title = sameEmail ? '이미 같은 이메일로 연결된 계정이 있어요' : '이미 연결된 ' + name + ' 계정이에요';
  const body = sameEmail
    ? '이 ' + name + ' 계정의 이메일로 다른 계정(예: Google)을 이미 연결해 뒀어요. 불러오면 그 계정의 여행으로 바뀌고, 이 폰에서 지금 쓰던 자리는 놓게 돼요.'
    : '다른 폰에서 이 ' + name + ' 계정을 연결해 뒀어요. 불러오면 그 계정의 여행으로 바뀌고, 이 폰에서 지금 쓰던 자리는 놓게 돼요.';
  return html`<${Sheet} title=${title} footer=${html`<div class="sheet-actions">
      <${Button} onClick=${() => startOAuth(provider, 'signin').catch((e) => toast(e.message))}>그 계정의 여행 불러오기<//>
      <button class="link-center" onClick=${() => closeOverlay()}>취소</button>
    </div>`}>
    <p class="lead" style="margin-top:0">${body}</p>
  <//>`;
}

/**
 * 앱을 열 때 한 번: 구글에서 돌아온 길이면 마무리.
 * - 연결(link) 성공 → A6 알림 한 줄 '구글 계정을 연결했어요'
 * - 불러오기(signin) 성공 → 이 폰의 예전 기록을 비우고 '내 여행' 목록으로 (새로 열어 깨끗하게)
 * 돌려주는 값: true면 페이지를 다시 여는 중이라 나머지 시작은 건너뛰어요
 */
export async function handleAuthReturn() {
  if (!SUPA) return false;
  const after = sessionStorage.getItem(AFTER);
  if (after) {
    sessionStorage.removeItem(AFTER);
    setTimeout(() => toast(after), 300);
  }
  const r = await finishOAuth();
  if (!r) return false;
  const name = PROVIDER_NAME[r.provider] || '계정';
  if (r.ok && r.mode === 'signin') {
    clearLocal({ keepAuth: true });
    sessionStorage.setItem(AFTER, name + ' 계정으로 내 여행을 불러왔어요');
    location.replace(location.pathname + HOME_QUERY + '#/trips');
    return true;
  }
  if (r.ok) {
    setTimeout(() => toast(name + ' 계정을 연결했어요'), 300);
    return false;
  }
  // identity_already_exists: 이 카카오·구글이 이미 다른 계정에 붙어 있음
  // email_exists: 이 카카오·구글의 이메일이 이미 다른 계정에 있음 (예: 같은 지메일로 구글을 먼저 연결) — 불러오기로 들어가면 Supabase가 같은 이메일 계정에 이어 줘요
  if (r.error === 'identity_already_exists' || r.error === 'email_exists') {
    setTimeout(() => openOverlay(html`<${AlreadyLinkedSheet} provider=${r.provider || 'google'} sameEmail=${r.error === 'email_exists'} />`), 300);
  } else if (r.error !== 'access_denied') { // 카카오·구글 화면에서 '취소'는 조용히
    setTimeout(() => toast('연결하지 못했어요. 다시 시도해 주세요 (' + r.error + ')'), 300);
  }
  return false;
}
