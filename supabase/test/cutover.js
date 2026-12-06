// 6단계 시험: 갈아탄 날의 앱 (config의 SUPABASE_ON = true 를 흉내 내서, 저장 칸은 진짜 여행과 같은 hg.)
//  ① 시트 시절에 '민지'를 고른 폰 → 새 버전을 열면 자리가 저절로 다시 묶여 바로 홈 (자리 고르기 없음)
//  ② 같은 사람의 다른 브라우저(카톡 안 브라우저 등)도 '민지'를 기억 → 이미 묶인 자리라 자리 고르기(B1)로
//  ③ 예전 앱(시트)에서 저장했는데 시트가 읽기 전용 → '앱이 새 버전으로 바뀌었어요 · 새로 열기' 알림
//   python3 -m http.server 8123 --bind 127.0.0.1 &
//   NODE_USE_ENV_PROXY=1 NODE_EXTRA_CA_CERTS=/root/.ccr/ca-bundle.crt node supabase/test/cutover.js
const { chromium } = require('playwright');
const fs = require('fs');
const SUPA = 'https://syrmuomgxwdljhrvqwux.supabase.co';
const B = 'http://127.0.0.1:8123/';
const OUT = require('os').tmpdir() + '/cutover-';
const config = fs.readFileSync(__dirname + '/../../src/config.js', 'utf8');

async function phone(browser, errors, name, { cutover = true, init = null } = {}) {
  const ctx = await browser.newContext({ viewport: { width: 360, height: 760 } });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(name + ': ' + e.message));
  await page.route('https://fonts.googleapis.com/**', (r) => r.abort());
  if (cutover) {
    await page.route('**/src/config.js', (r) => r.fulfill({ contentType: 'text/javascript', body: config.replace('SUPABASE_ON = false', 'SUPABASE_ON = true') }));
    await page.route('https://script.google.com/**', (r) => { errors.push(name + ': SHEET CALLED'); r.abort(); });
  }
  await page.route(SUPA + '/**', async (route) => {
    const req = route.request();
    const headers = { ...req.headers() }; delete headers.host;
    const res = await fetch(req.url(), { method: req.method(), headers, body: req.method() === 'GET' ? undefined : req.postDataBuffer() });
    const h = {}; res.headers.forEach((v, k) => { if (!['content-encoding', 'content-length', 'transfer-encoding'].includes(k)) h[k] = v; });
    h['access-control-allow-origin'] = '*';
    await route.fulfill({ status: res.status, headers: h, body: Buffer.from(await res.arrayBuffer()) });
  });
  await page.addInitScript((init) => {
    if (sessionStorage.getItem('init')) return; // 처음 열 때만
    sessionStorage.setItem('init', '1');
    localStorage.setItem('hg.installGuide', '1');
    Object.entries(init || {}).forEach(([k, v]) => localStorage.setItem(k, JSON.stringify(v)));
  }, init);
  return page;
}
const deleteMe = (page) => page.evaluate(async () => {
  const s = JSON.parse(localStorage.getItem('hg.auth') || 'null'); if (!s) return 'no account';
  const { SUPABASE_URL, SUPABASE_KEY } = await import('/src/config.js');
  const res = await fetch(SUPABASE_URL + '/rest/v1/rpc/delete_me', { method: 'POST', headers: { apikey: SUPABASE_KEY, Authorization: 'Bearer ' + s.access_token, 'Content-Type': 'application/json' }, body: '{}' });
  return (await res.json()).ok;
});

(async () => {
  const browser = await chromium.launch();
  const errors = [];
  const r = {};
  // 옮겨 온 여행 흉내: 지니가 만들고 민지·수아 자리는 비어 있음 (옮긴 직후와 같음)
  const jinny = await phone(browser, errors, '지니');
  await jinny.goto(B); await jinny.waitForTimeout(1500);
  r.jinnyPrefix = await jinny.evaluate(async () => (await import('/src/config.js')).STORE_PREFIX);
  const t = await jinny.evaluate(async () => {
    const { createTrip } = await import('/src/store.js');
    const res = await createTrip({ trip: { title: '[시험] 갈아타기', startDate: '2026-12-19', endDate: '2026-12-21', destination: '오사카' },
      me: { name: '지니', profile: '1' }, members: [{ name: '민지', relation: '친구', profile: '2' }, { name: '수아', relation: '친구', profile: '3' }] });
    return { code: res.code, minji: res.members[1].id };
  });
  r.inviteHasBeta = (await jinny.evaluate(async (c) => (await import('/src/share.js')).inviteUrl(c), t.code)).includes('beta');

  // ① 민지 폰: 시트 시절 기억(hg.codes · hg.current · hg.me.코드)만 있는 상태로 새 버전 열기
  const memory = { 'hg.codes': [t.code], 'hg.current': t.code, ['hg.me.' + t.code]: t.minji };
  const minji = await phone(browser, errors, '민지', { init: memory });
  await minji.goto(B + '?t=' + t.code);
  await minji.waitForSelector('.home-hero', { timeout: 20000 });
  r.minjiSawPicker = await minji.locator('text=이 여행에서 나는 누구예요?').count();
  r.minjiHomeName = await minji.locator('.home-hero >> text=민지').count();
  r.minjiReclaimed = await minji.evaluate(() => localStorage.getItem('hg.reclaimed'));
  r.minjiTripList = await minji.evaluate(() => JSON.parse(localStorage.getItem('hg.tripList') || '[]').length);
  await minji.screenshot({ path: OUT + 'minji-home.png' });

  // ② 민지의 다른 브라우저: 같은 기억 → 자리가 이미 묶여 있어 자리 고르기
  const minji2 = await phone(browser, errors, '민지 다른 브라우저', { init: memory });
  await minji2.goto(B + '?t=' + t.code);
  await minji2.waitForSelector('text=이 여행에서 나는 누구예요?', { timeout: 20000 });
  r.otherBrowserJoined = await minji2.$$eval('.seat-joined__item', (els) => els.map((e) => e.getAttribute('aria-label')));
  r.otherBrowserReclaimed = await minji2.evaluate(() => localStorage.getItem('hg.reclaimed'));

  // 지니가 본 자리 (민지 ● = 묶임)
  await jinny.evaluate(async () => (await import('/src/store.js')).refresh());
  r.jinnySees = await jinny.evaluate(async () => (await import('/src/store.js')).getState().data.members.map((m) => m.name + (m.taken ? '●' : '○')).join(' '));

  // ③ 예전 앱(시트): 시트가 읽기 전용일 때 저장 → 새로 열기 알림
  const old = await phone(browser, errors, '예전 앱', { cutover: false, init: { 'hg.codes': ['OLD'], 'hg.current': 'OLD', 'hg.me.OLD': 'm_a' } });
  const fake = { ok: true, serverTime: new Date().toISOString(), trip: { id: 't_old', title: '시트 여행', inviteCode: 'OLD', startDate: '2026-12-19', endDate: '2026-12-21' },
    members: [{ id: 'm_a', tripId: 't_old', name: '민지', profile: '2', order: 1, deleted: false }], reservations: [], checklist: [], places: [], schedule: [] };
  await old.route('https://script.google.com/**', (route) => {
    const req = route.request();
    const body = req.method() === 'POST' ? { ok: false, error: 'read_only', message: '앱이 새 버전으로 바뀌었어요. 앱을 닫았다가 다시 열어 주세요.' }
      : new URL(req.url()).searchParams.get('action') === 'trips' ? { ok: true, trips: [], missing: [] } : fake;
    route.fulfill({ contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(body) });
  });
  await old.goto(B + '?t=OLD'); await old.waitForSelector('.home-hero', { timeout: 15000 });
  await old.evaluate(async () => { const { saveLater } = await import('/src/save.js'); saveLater('places', { name: '저장 시도' }); });
  await old.waitForSelector('.toast', { timeout: 10000 }); await old.waitForTimeout(800);
  r.oldToast = (await old.textContent('.toast')).replace(/\s+/g, ' ').trim();
  await old.screenshot({ path: OUT + 'old-toast.png' });

  // 정리: 민지들 먼저, 지니 마지막 (그러면 혼자 여행이 되어 여행까지 지워져요)
  r.cleanup = [await deleteMe(minji2), await deleteMe(minji), await deleteMe(jinny)];
  console.log(JSON.stringify(r, null, 1));
  console.log('errors:', errors);
  await browser.close();
})();
