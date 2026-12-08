// 화면 아래 잠깐 뜨는 알림 ('링크를 복사했어요', '삭제했어요 · 되돌리기')
import { html, useEffect, useState } from '../vendor/preact-htm.js';

let current = null;
let timer = null;
let lockUntil = 0; // 중요한 알림(앱이 새 버전으로 바뀜)이 떠 있는 동안은 다른 알림으로 덮지 않아요
const listeners = new Set();
let version = 0; // 알림이 바뀔 때마다 +1
const emit = () => { version++; listeners.forEach((fn) => fn()); };

/** toast('링크를 복사했어요') 또는 toast('삭제했어요', { action: '되돌리기', onAction }) */
export function toast(text, opts = {}) {
  if (Date.now() < lockUntil && !opts.important) return;
  if (opts.important) lockUntil = Date.now() + (opts.duration || 3000);
  current = { text, ...opts, key: Date.now() };
  emit();
  clearTimeout(timer);
  timer = setTimeout(() => {
    current = null;
    emit();
  }, opts.duration || 3000);
}

export function ToastHost() {
  const [, force] = useState(0);
  const seen = version;
  useEffect(() => {
    const fn = () => force((n) => n + 1);
    listeners.add(fn);
    // 화면이 바뀌는 순간(그렸지만 아직 듣기 전)에 온 알림도 놓치지 않게 (12.08: 여행 삭제 실패 알림이 안 보였음)
    if (version !== seen) fn();
    return () => listeners.delete(fn);
  }, []);
  if (!current) return null;
  const t = current;
  return html`<div class="toast" role="status" key=${t.key}>
    <span>${t.text}</span>
    ${t.action &&
    html`<button
      class="toast__action"
      onClick=${() => {
        current = null;
        emit();
        t.onAction && t.onAction();
      }}
    >
      ${t.action}
    </button>`}
  </div>`;
}
