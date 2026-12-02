// ---- 효과음: 파일 없이 Web Audio로 그 자리에서 만든다 (용량 0, 오프라인 OK) ----
// 원리: 소리 = 공기의 떨림.
//  · 종이 '사락' = 무작위 잡음(noise)에서 일부 높이(주파수)만 걸러 낸 것 → 스치는 소리
//  · 스티커 '뽁' = 높은음에서 낮은음으로 빠르게 떨어지는 짧은 음 → 튀어나오는 느낌
//  · 스티커 '찍' = 점점 높아지는 잡음 → 떼어지는 느낌
// iOS는 무음 스위치를 켜면 소리가 나지 않는다(ambient). 끄기 버튼 상태는 기기에 기억한다.
const KEY = "emodiary.sound";
let on = true;
try { on = localStorage.getItem(KEY) !== "off"; } catch {}
let ctx = null, noise = null;
try { if (navigator.audioSession) navigator.audioSession.type = "ambient"; } catch {}

function ac(){
  if (!on) return null;
  if (!ctx){
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    ctx = new AC();
    noise = ctx.createBuffer(1, Math.floor(ctx.sampleRate * 0.6), ctx.sampleRate);
    const d = noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  // iOS: 'suspended'(처음) 뿐 아니라 'interrupted'(화면을 껐다 켬·다른 앱 다녀옴)도 있다 → running이 아니면 깨운다
  if (ctx.state !== "running") ctx.resume().catch(() => {});
  return ctx;
}
// iOS는 '손을 뗄 때(touchend)·클릭' 순간에만 소리를 허락한다. 그 순간 무음 소리를 한 번 틀어 잠금을 확실히 푼다.
// (pointerdown/touchstart 순간은 허락이 안 돼서, 예전 코드는 잠금이 안 풀린 채로 남을 수 있었다)
function unlock(){
  if (!on) return;
  const c = ac(); if (!c) return;
  if (c.state === "running" && unlocked) return;
  try {
    const s = c.createBufferSource(); s.buffer = c.createBuffer(1, 1, 22050);
    s.connect(c.destination); s.start(0);
    unlocked = true;
  } catch {}
}
let unlocked = false;
for (const ev of ["touchend", "click", "keydown"]) addEventListener(ev, unlock, true);
document.addEventListener("visibilitychange", () => { if (document.hidden) unlocked = false; });

function env(g, t, peak, a, d){ g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(peak, t + a); g.gain.exponentialRampToValueAtTime(0.0001, t + a + d); }
function hiss(t, dur, type, f0, f1, q, peak, a){
  const src = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
  src.buffer = noise; f.type = type; f.Q.value = q;
  f.frequency.setValueAtTime(f0, t); f.frequency.exponentialRampToValueAtTime(f1, t + dur);
  env(g, t, peak, a, Math.max(0.01, dur - a));
  src.connect(f).connect(g).connect(ctx.destination); src.start(t, Math.random() * 0.2); src.stop(t + dur + 0.03);
}
function tone(t, f0, f1, dur, peak, type = "sine"){
  const o = ctx.createOscillator(), g = ctx.createGain();
  o.type = type; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f1, t + dur);
  env(g, t, peak, 0.004, dur);
  o.connect(g).connect(ctx.destination); o.start(t); o.stop(t + dur + 0.03);
}
const now = () => ctx.currentTime + 0.005;

export const sfx = {
  // 쪽 넘김 '사락': 두 번의 짧은 스침
  flip(){ if (!ac()) return; const t = now();
    hiss(t, 0.22, "bandpass", 700, 2600, 0.9, 0.6, 0.05);
    hiss(t + 0.12, 0.2, "bandpass", 2200, 5200, 1.2, 0.3, 0.03); },
  // 스티커 붙임 '뽁'
  stick(){ if (!ac()) return; const t = now();
    tone(t, 620, 170, 0.11, 0.3);
    tone(t, 1240, 900, 0.04, 0.06, "triangle");
    hiss(t, 0.03, "highpass", 3000, 3000, 0.7, 0.05, 0.003); },
  // 스티커 뗌 '찍'
  peel(){ if (!ac()) return; const t = now();
    hiss(t, 0.2, "bandpass", 1200, 6000, 1.6, 0.55, 0.15);
    tone(t + 0.17, 900, 1400, 0.05, 0.05, "triangle"); },
  // 메뉴 이동 '톡': 아주 짧고 작게
  tap(){ if (!ac()) return; const t = now();
    tone(t, 1100, 700, 0.05, 0.12, "triangle"); },
  // 스티커 팝업 열림 '퐁': 살짝 올라가는 음
  pop(){ if (!ac()) return; const t = now();
    tone(t, 420, 760, 0.09, 0.14); },
  // 더 넘길 쪽이 없을 때 '툭': 낮고 둔한 음
  bump(){ if (!ac()) return; const t = now();
    tone(t, 180, 110, 0.09, 0.3);
    hiss(t, 0.04, "lowpass", 600, 300, 0.7, 0.08, 0.004); },
};

export function soundOn(){ return on; }
export function setSound(v){
  on = !!v;
  try { localStorage.setItem(KEY, on ? "on" : "off"); } catch {}
  if (!on && ctx) ctx.suspend();
  if (on) { unlocked = false; unlock(); }   // 켜기 버튼을 누른 그 순간에 잠금도 푼다
}
// 진단용: 지금 소리 장치 상태 (running이면 정상)
export function soundState(){ return ctx ? ctx.state : "none"; }
