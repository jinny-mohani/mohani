// 03-4 홈 › 여행 설정 (전체 화면 팝업) — 멤버 누구나 고칠 수 있어요. 맨 아래 '여행 삭제'는 만든 사람만 (12.07)
import { html, useState } from '../vendor/preact-htm.js';
import { Button, CheckRow, Icon, Modal, Sheet, TextField, FormError, FieldLabel } from '../ui/components.js';
import { closeOverlay, closeAllOverlays, openOverlay } from '../overlay.js';
import { getState, saveRow, uploadPhoto, refresh, getMe, myName, deleteTrip, restoreTrip, forgetTrip, meOf } from '../store.js';
import { go, replace } from '../router.js';
import { tripDays } from '../date.js';
import { isPersonal } from '../checklist.js';
import { resizeImage } from '../image.js';
import { inviteUrl, copyText } from '../share.js';
import { toast } from '../ui/toast.js';
import { DateRangeField } from '../ui/pickers.js';

export function TripSettings() {
  const { data, current } = getState();
  const trip = data.trip;
  const [title, setTitle] = useState(trip.title || '');
  const [destination, setDestination] = useState(trip.destination || '');
  const [startDate, setStartDate] = useState(trip.startDate || '');
  const [endDate, setEndDate] = useState(trip.endDate || '');
  const [cover, setCover] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const deletedCount = ['reservations', 'checklist', 'places', 'schedule', 'members']
    .reduce((n, t) => n + data[t].filter((r) => r.deleted && !(t === 'checklist' && isPersonal(r) && r.assignee !== getState().me)).length, 0);
  const preview = { startDate, endDate };
  const days = tripDays(preview);
  const oldDays = tripDays(trip);
  // 고친 게 있는데 '최근 삭제한 항목'으로 가면 묻고 가기 (12.01 사용성 점검: 고치던 내용이 그냥 사라졌음)
  const dirty = !!cover || title !== (trip.title || '') || destination !== (trip.destination || '') || startDate !== (trip.startDate || '') || endDate !== (trip.endDate || '');
  const toDeleted = () => {
    if (!dirty) return closeOverlay(() => go('/home/deleted'));
    openOverlay(html`<${Sheet} title="고친 내용을 저장하지 않았어요" footer=${html`<div class="modal__foot--split">
        <${Button} variant="secondary" class="btn btn--secondary btn--wide" onClick=${() => closeAllOverlays(() => go('/home/deleted'))}>그냥 이동하기<//>
        <${Button} onClick=${() => closeOverlay()}>계속 고치기<//>
      </div>`}>
      <p class="lead" style="margin-top:-8px">최근 삭제한 항목으로 가면 여행 설정에서 고친 내용이 사라져요.</p>
    <//>`);
  };

  const pickCover = async (e) => {
    const file = e.currentTarget.files && e.currentTarget.files[0];
    if (!file) return;
    try {
      setCover(await resizeImage(file));
    } catch (err) {
      toast(err.message);
    }
  };

  const save = async () => {
    if (!title.trim() || !startDate || !endDate) {
      setError('여행 이름과 날짜를 입력해 주세요.');
      return;
    }
    if (endDate < startDate) {
      setError('도착일이 출발일보다 빨라요.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const row = { title: title.trim(), destination: destination.trim(), startDate, endDate };
      if (cover) row.coverImage = await uploadPhoto(cover.dataUrl, cover.mimeType);
      await saveRow('trips', row, { baseUpdatedAt: trip.updatedAt });
      if (days < oldDays) refresh(); // 빠진 Day의 일정이 마지막 Day로 옮겨졌으니 다시 불러오기
      closeOverlay();
      toast('여행 정보를 저장했어요');
    } catch (err) {
      if (err.code === 'conflict') {
        setError(err.message + ' 닫고 다시 열어 바뀐 내용을 확인해 주세요.');
        refresh();
      } else {
        setError(err.message || '저장 안 됨 · 다시 시도해 주세요');
      }
      setBusy(false);
    }
  };

  return html`<${Modal}
    title="여행 설정"
    footer=${html`<${Button} onClick=${save} disabled=${busy}>${busy ? '저장 중…' : '저장하기'}<//>`}
  >
    <div class="form">
      <${TextField} title="여행 이름" value=${title} maxLength="30" onInput=${(e) => setTitle(e.currentTarget.value)} />
      <${TextField} title="목적지" value=${destination} maxLength="30" onInput=${(e) => setDestination(e.currentTarget.value)} />
      <div class="field">
        <${FieldLabel} id="set-date">날짜<//>
        <div class="field-pair" role="group" aria-labelledby="set-date">
          <${DateRangeField} label="여행 날짜" start=${startDate} end=${endDate} onChange=${(a, b) => { setStartDate(a); setEndDate(b); }} />
        </div>
        ${/* 11.22: 평소 설명은 지우고, 날짜를 줄여 일정이 옮겨질 때만 알려줘요 */ days < oldDays && html`<p class="info-box">
          <${Icon} name="info" size=${16} />
          <span><strong>Day ${days + 1}~${oldDays}의 일정은 Day ${days}로 옮겨져요</strong></span>
        </p>`}
      </div>
      <div class="field">
        <${FieldLabel}>대표 이미지<//>
        <label class="photo-pick">
          ${cover || trip.coverImage
            ? html`<img src=${cover ? cover.dataUrl : trip.coverImage} alt="대표 이미지" />`
            : html`<${Icon} name="image-plus" /><span>이미지 변경</span>`}
          <input type="file" accept="image/*" onChange=${pickCover} aria-label="대표 이미지 바꾸기" />
        </label>
      </div>
      <div class="field">
        <span class="field__help">멤버 관리는 친구들 메뉴에서 할 수 있어요</span>
        <div class="list-gap">
          <button class="setting-row" onClick=${() => copyText(inviteUrl(current))}>
            <${Icon} name="link" size=${20} /><span>초대 링크 복사</span><${Icon} name="copy" size=${18} />
          </button>
          <button class="setting-row" onClick=${toDeleted}>
            <${Icon} name="trash-2" size=${20} /><span>최근 삭제한 항목</span>
            <em>${deletedCount}</em><${Icon} name="chevron-right" size=${18} />
          </button>
        </div>
      </div>
      <${FormError} error=${error} />
      ${getMe() && getMe().isOwner && html`<div class="trip-delete">
        <button class="link-center" onClick=${() => openOverlay(html`<${DeleteTripModal} code=${current} title=${trip.title} />`)}>여행 삭제</button>
      </div>`}
    </div>
  <//>`;
}

/**
 * 여행 삭제 확인 (12.07) — 내 정보 지우기(C3)와 같은 모양: 사라지는 것을 먼저 보여 주고 확인 체크를 해야 버튼이 켜져요(닐슨 5번 오류 예방).
 * 지운 뒤 몇 초 동안은 '되돌리기'로 살릴 수 있어요(닐슨 3번 사용자 통제와 자유).
 */
export function DeleteTripModal({ code, title: rawTitle, members }) {
  // 지금 열린 여행이면 사라질 개수를 세어 보여 주고, 목록(02)에서 연 다른 여행이면 묶어서 말해요
  const { data, current } = getState();
  const me = meOf(code);
  const d = code === current ? data : null;
  const title = rawTitle || '이 여행';
  const live = (t) => d[t].filter((r) => !r.deleted && !(t === 'checklist' && isPersonal(r) && r.assignee !== me)).length;
  const counts = d && [['예약', live('reservations')], ['일정', live('schedule')], ['장소', live('places')], ['체크 리스트', live('checklist')]]
    .filter(([, n]) => n > 0).map(([k, n]) => k + ' ' + n + '개').join(' · ');
  const friends = (d ? d.members : members || []).filter((m) => !m.deleted && m.id !== me).length;
  const myNameHere = ((d ? d.members : members || []).find((m) => m.id === me) || {}).name || '';
  const [ok, setOk] = useState(false);
  const [busy, setBusy] = useState(false);
  const run = async () => {
    setBusy(true);
    const by = myNameHere || myName();
    try {
      await deleteTrip(code, by);
    } catch (e) {
      setBusy(false);
      toast((e.message || '삭제하지 못했어요') + ' 다시 시도해 주세요.');
      return;
    }
    closeAllOverlays(() => {
      forgetTrip(code);
      if (getState().codes.length) { if (location.hash !== '#/trips') replace('/trips'); } else replace('/home');
      toast(`'${title}' 여행을 삭제했어요`, {
        action: '되돌리기',
        duration: 8000,
        onAction: () => restoreTrip(code, by)
          .then(() => { replace('/home'); toast('여행을 되살렸어요'); })
          .catch(() => toast('되살리지 못했어요. 다시 시도해 주세요')),
      });
    });
  };
  return html`<${Modal} title="여행 삭제" footer=${html`<div class="sheet-actions">
      <${Button} variant="delete" disabled=${!ok || busy} onClick=${run}>${busy ? '삭제하는 중…' : '여행 삭제'}<//>
      <button class="link-center" onClick=${() => closeOverlay()}>취소</button>
    </div>`}>
    <h2 class="del-title">이 여행을 삭제할까요?</h2>
    <p class="lead" style="margin-top:4px">${title}</p>
    <div class="del-box">
      <b>함께 사라져요</b>
      <ul>
        <li>${counts || '이 여행에 쓴 예약·일정·장소·체크 리스트 모두'}</li>
        ${friends > 0 && html`<li>친구 ${friends}명의 화면에서도 사라져요</li>`}
      </ul>
      <b class="del-box__next">되돌리기</b>
      <ul>
        <li>삭제한 뒤 잠깐 뜨는 '되돌리기'를 누르면 다시 살릴 수 있어요</li>
      </ul>
    </div>
    <div class="del-confirm" style="margin-top:16px"><${CheckRow} checked=${ok} label="위 내용을 확인했어요" onToggle=${() => setOk(!ok)} /></div>
  <//>`;
}
