// 5단계 실제 Supabase 시험: 내 정보 지우기(C3)
// 지니가 혼자 쓰는 여행(사진 1장) + 민지가 들어온 함께 쓰는 여행을 만든 뒤, 지니가 앱 화면에서 지우기 →
// 혼자 여행·사진은 사라지고, 함께 여행은 남고 지니 자리는 '떠난 친구', 민지는 그대로 쓸 수 있는지 확인
//   python3 -m http.server 8123 --bind 127.0.0.1 &
//   NODE_USE_ENV_PROXY=1 NODE_EXTRA_CA_CERTS=/root/.ccr/ca-bundle.crt node supabase/test/beta-delete.js
const { chromium } = require('playwright');
const SUPA = 'https://syrmuomgxwdljhrvqwux.supabase.co';
const B = 'http://127.0.0.1:8123/';
const OUT = require('os').tmpdir() + '/beta-delete-';
const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

async function proxy(page) {
  await page.route('https://fonts.googleapis.com/**', (r) => r.abort());
  await page.route(SUPA + '/**', async (route) => {
    const req = route.request();
    const headers = { ...req.headers() }; delete headers.host;
    const res = await fetch(req.url(), { method: req.method(), headers, body: req.method() === 'GET' ? undefined : req.postDataBuffer() });
    const h = {}; res.headers.forEach((v, k) => { if (!['content-encoding', 'content-length', 'transfer-encoding'].includes(k)) h[k] = v; });
    h['access-control-allow-origin'] = '*';
    await route.fulfill({ status: res.status, headers: h, body: Buffer.from(await res.arrayBuffer()) });
  });
  await page.addInitScript(() => localStorage.setItem('hg.installGuide', '1'));
}

(async () => {
  const browser = await chromium.launch();
  const errors = [];
  const mk = async () => { const p = await (await browser.newContext({ viewport: { width: 360, height: 760 } })).newPage(); p.on('pageerror', (e) => errors.push(e.message)); await proxy(p); return p; };
  const jini = await mk();
  const minji = await mk();
  const r = {};

  // 지니: 혼자 여행(사진) + 함께 여행
  await jini.goto(B + '?beta'); await jini.waitForSelector('.start');
  const made = await jini.evaluate(async (png) => {
    const { createTrip, uploadPhoto, getState } = await import('/src/store.js');
    const solo = await createTrip({ trip: { title: '[시험] 혼자 여행', startDate: '2026-12-01', endDate: '2026-12-02' }, me: { name: '지니', profile: '1' }, members: [{ name: '아직 안 온 친구', profile: '2' }] });
    const url = await uploadPhoto('data:image/png;base64,' + png, 'image/png');
    const shared = await createTrip({ trip: { title: '[시험] 함께 여행', startDate: '2026-12-10', endDate: '2026-12-12' }, me: { name: '지니', profile: '1' }, members: [{ name: '민지', profile: '3' }] });
    return { solo: solo.code, shared: shared.code, url, current: getState().current };
  }, PNG);
  r.photoBefore = (await fetch(made.url)).status;

  // 민지: 함께 여행에 들어와 자리 고르기
  await minji.goto(B + '?beta&t=' + made.shared); await minji.waitForSelector('.seat-card, .char', { timeout: 15000 }).catch(() => {});
  r.minjiClaim = await minji.evaluate(async () => {
    const { getState, claimSeat } = await import('/src/store.js');
    const m = getState().data ? getState().data.members.find((x) => x.name === '민지') : null;
    const { api } = await import('/src/api.js');
    const pv = await api.preview(getState().current);
    const seat = pv.members.find((x) => x.name === '민지');
    await claimSeat(seat.id);
    return !!getState().me;
  });

  // 지니: 내 정보 → 지우기 화면
  await jini.goto(B + '?beta&t=' + made.shared + '#/friends'); await jini.waitForSelector('.friend__account');
  await jini.click('.friend__account'); await jini.waitForSelector('.modal');
  await jini.click('text=내 정보 지우기'); await jini.waitForSelector('.del-box b', { timeout: 10000 });
  await jini.waitForTimeout(400); await jini.screenshot({ path: OUT + 'C3.png' });
  r.c3 = (await jini.textContent('.del-box')).replace(/\s+/g, ' ').trim();
  r.btnLockedBeforeCheck = await jini.$eval('.btn--delete', (b) => b.disabled);
  await jini.click('.del-confirm .check-row');
  await jini.click('.btn--delete');
  await jini.waitForSelector('.start', { timeout: 20000 }).catch(() => {});
  await jini.waitForSelector('.toast', { timeout: 3000 }).catch(() => {});
  r.afterToast = await jini.textContent('.toast').catch(() => '');
  r.localCleared = await jini.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('hgb.') && k !== 'hgb.auth').length);

  // 결과 확인
  await new Promise((res) => setTimeout(res, 1500));
  r.photoAfter = (await fetch(made.url + '?t=' + Date.now())).status;
  r.soloPreviewAfter = await minji.evaluate(async (code) => { const { api } = await import('/src/api.js'); try { await api.preview(code); return 'still there'; } catch (e) { return e.code; } }, made.solo);
  r.minjiSees = await minji.evaluate(async () => {
    const { refresh, getState } = await import('/src/store.js');
    await refresh(); await refresh();
    const ms = getState().data.members.map((m) => m.name + (m.left ? '(떠남)' : ''));
    return { me: !!getState().me, members: ms };
  });

  // 정리: 민지 계정 지우기 (함께 여행은 민지 혼자 남아 같이 지워져요)
  r.cleanup = await minji.evaluate(async () => (await import('/src/supa.js')).deleteMe().then((x) => x.soloDeleted));
  console.log(JSON.stringify(r, null, 1));
  console.log('errors:', errors);
  await browser.close();
})();
