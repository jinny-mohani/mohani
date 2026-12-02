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

// 전체 음량: 아이패드 볼륨 50%에서도 크게 들려서 절반 정도로 낮춘다 (1 = 원래 크기)
const VOLUME = 0.45;
let master = null;
function out(){
  if (!master || master.context !== ctx){ master = ctx.createGain(); master.gain.value = VOLUME; master.connect(ctx.destination); }
  return master;
}
function env(g, t, peak, a, d){ g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(peak, t + a); g.gain.exponentialRampToValueAtTime(0.0001, t + a + d); }
// 잡음을 걸러 만든 '스치는' 소리
function hiss(t, dur, type, f0, f1, q, peak, a){
  const src = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
  src.buffer = noise; f.type = type; f.Q.value = q;
  f.frequency.setValueAtTime(f0, t); f.frequency.exponentialRampToValueAtTime(f1, t + dur);
  env(g, t, peak, a, Math.max(0.01, dur - a));
  src.connect(f).connect(g).connect(out()); src.start(t, Math.random() * 0.2); src.stop(t + dur + 0.03);
}
// 음높이가 f0 → f1로 미끄러지는 음. a = 소리가 커지는 시간(길수록 둥글고 부드럽다)
function tone(t, f0, f1, dur, peak, type = "sine", a = 0.012){
  const o = ctx.createOscillator(), g = ctx.createGain();
  o.type = type; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f1, t + dur);
  env(g, t, peak, a, dur);
  o.connect(g).connect(out()); o.start(t); o.stop(t + a + dur + 0.03);
}
// 작은 종소리 '띵': 기본음 + 한 옥타브 위 배음이 천천히 사라진다
function bell(t, f, dur, peak){
  tone(t, f, f, dur, peak, "sine", 0.006);
  tone(t, f * 2, f * 2, dur * 0.6, peak * 0.3, "sine", 0.006);
}
const now = () => ctx.currentTime + 0.005;

// 음 이름 → 주파수(Hz): 귀엽게 들리도록 높은 음(레·미·솔·라)을 쓴다
const D6 = 1175, E6 = 1319, G6 = 1568, A5 = 880;

export const sfx = {
  // 쪽 넘김 '사라락~ 띵': 부드러운 두 번의 스침 + 끝에 작은 종소리
  flip(){ if (!ac()) return; const t = now();
    hiss(t, 0.32, "bandpass", 600, 2000, 0.8, 0.4, 0.08);
    hiss(t + 0.16, 0.28, "bandpass", 1500, 3500, 1.0, 0.18, 0.06);
    bell(t + 0.24, G6, 0.4, 0.07); },
  // 스티커 붙임 '뽀-롱': 물방울처럼 올라가는 음 + 맑은 음 하나
  stick(){ if (!ac()) return; const t = now();
    tone(t, 380, 880, 0.15, 0.3);
    bell(t + 0.1, E6, 0.28, 0.1); },
  // 스티커 뗌 '뾰로롱↓': 위에서 아래로 내려가는 음 + 살짝 떼어지는 소리
  peel(){ if (!ac()) return; const t = now();
    hiss(t, 0.16, "bandpass", 2000, 4500, 1.4, 0.15, 0.05);
    tone(t + 0.02, D6, 450, 0.24, 0.22);
    bell(t + 0.2, A5, 0.22, 0.05); },
  // 메뉴 이동 '톡'
  tap(){ if (!ac()) return; const t = now();
    tone(t, 1100, 800, 0.07, 0.12, "triangle", 0.006); },
  // 스티커 팝업 열림 '퐁'
  pop(){ if (!ac()) return; const t = now();
    tone(t, 440, 820, 0.13, 0.15); },
  // 더 넘길 쪽이 없을 때 '툭'
  bump(){ if (!ac()) return; const t = now();
    tone(t, 180, 110, 0.13, 0.3, "sine", 0.006);
    hiss(t, 0.06, "lowpass", 600, 300, 0.7, 0.08, 0.006); },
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
