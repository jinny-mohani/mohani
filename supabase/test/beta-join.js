// 3단계 실제 Supabase 시험: 브라우저 3개(지니 · 민지 폰 · 민지 새 폰 · 하늘)로 자리 고르기 흐름 확인
//   python3 -m http.server 8123 --bind 127.0.0.1 &
//   NODE_USE_ENV_PROXY=1 NODE_EXTRA_CA_CERTS=/root/.ccr/ca-bundle.crt node supabase/test/beta-join.js
const { chromium } = require('playwright');
const SUPA = 'https://syrmuomgxwdljhrvqwux.supabase.co';
const B = 'http://127.0.0.1:8123/';
const OUT = require('os').tmpdir() + '/beta-join-';

async function phone(browser, errors, name) {
  const ctx = await browser.newContext({ viewport: { width: 360, height: 760 } });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(name + ': ' + e.message));
  await page.route('https://fonts.googleapis.com/**', (r) => r.abort());
  await page.route('https://script.google.com/**', (r) => { errors.push(name + ': SHEET CALLED'); r.abort(); });
  // 브라우저 요청을 Node(프록시 설정됨)로 대신 보내기
  await page.route(SUPA + '/**', async (route) => {
    const req = route.request();
    const headers = { ...req.headers() }; delete headers.host;
    const res = await fetch(req.url(), { method: req.method(), headers, body: req.method() === 'GET' ? undefined : req.postDataBuffer() });
    const h = {}; res.headers.forEach((v, k) => { if (!['content-encoding', 'content-length', 'transfer-encoding'].includes(k)) h[k] = v; });
    h['access-control-allow-origin'] = '*';
    await route.fulfill({ status: res.status, headers: h, body: Buffer.from(await res.arrayBuffer()) });
  });
  await page.addInitScript(() => localStorage.setItem('hg.installGuide', '1')); // 홈 화면 추가 안내는 빼고
  return page;
}
const deleteMe = (page) => page.evaluate(async () => {
  const s = JSON.parse(localStorage.getItem('hgb.auth') || 'null'); if (!s) return 'no account';
  const { SUPABASE_URL, SUPABASE_KEY } = await import('/src/config.js');
  const res = await fetch(SUPABASE_URL + '/rest/v1/rpc/delete_me', { method: 'POST', headers: { apikey: SUPABASE_KEY, Authorization: 'Bearer ' + s.access_token, 'Content-Type': 'application/json' }, body: '{}' });
  return (await res.json()).ok;
});

(async () => {
  const browser = await chromium.launch();
  const errors = [];
  const r = {};
  // 지니: 여행 만들기 (민지·수아 자리 미리)
  const jinny = await phone(browser, errors, '지니');
  await jinny.goto(B + '?beta'); await jinny.waitForTimeout(1500);
  const code = await jinny.evaluate(async () => {
    const { createTrip } = await import('/src/store.js');
    const res = await createTrip({ trip: { title: '[시험] 자리 고르기', startDate: '2026-12-19', endDate: '2026-12-21', destination: '오사카' },
      me: { name: '지니', profile: '1' }, members: [{ name: '민지', relation: '고등학교 친구', profile: '2' }, { name: '수아', relation: '회사 동기', profile: '3' }] });
    return res.code;
  });
  const link = await jinny.evaluate(async (c) => (await import('/src/share.js')).inviteUrl(c), code);
  r.link = link.replace(code, 'CODE');

  // 민지 폰: 링크 열기 → B1 → 민지 고르기 → 홈
  const minji = await phone(browser, errors, '민지');
  await minji.goto(link); await minji.waitForSelector('text=이 여행에서 나는 누구예요?', { timeout: 15000 });
  await minji.screenshot({ path: OUT + 'B1.png' });
  r.b1Cards = await minji.$$eval('.member-card', (els) => els.map((e) => e.getAttribute('aria-label')));
  r.b1Joined = await minji.$$eval('.seat-joined__item', (els) => els.map((e) => e.getAttribute('aria-label')));
  await minji.click('.member-card[aria-label="민지"]');
  r.b1Button = (await minji.textContent('.full .btn:last-child, main .btn')).trim();
  await minji.click('text=민지로 참여하기');
  await minji.waitForSelector('.home-hero', { timeout: 15000 });
  r.minjiHome = await minji.locator('text=[시험] 자리 고르기').count();
  // 민지 개인 체크 리스트 1개
  await minji.evaluate(async () => { const { saveRow, getState } = await import('/src/store.js'); await saveRow('checklist', { title: '고데기', group: '개인 짐', assignee: getState().me }); });

  // 민지 새 폰: 같은 링크 → 민지는 '다른 폰에서 쓰던 자리' → B5 시트 → 가져오기
  const minji2 = await phone(browser, errors, '민지 새 폰');
  await minji2.goto(link); await minji2.waitForSelector('text=이 여행에서 나는 누구예요?', { timeout: 15000 });
  r.b5Free = await minji2.$$eval('.member-card', (els) => els.map((e) => e.getAttribute('aria-label')));
  r.b5Joined = await minji2.$$eval('.seat-joined__item', (els) => els.map((e) => e.getAttribute('aria-label')));
  await minji2.click('.seat-joined__item[aria-label^="민지"]'); await minji2.waitForSelector('.sheet');
  await minji2.waitForTimeout(500); await minji2.screenshot({ path: OUT + 'B5.png' });
  r.b5Title = await minji2.textContent('.sheet h2'); r.b5Lead = await minji2.textContent('.sheet .lead');
  await minji2.click('.sheet >> text=민지로 들어가기');
  await minji2.waitForSelector('.home-hero', { timeout: 15000 });
  r.newPhoneSeesPersonal = await minji2.evaluate(async () => (await import('/src/store.js')).getState().data.checklist.some((c) => c.title === '고데기'));

  // 예전 민지 폰: 다시 불러오면 자리 고르기로 돌아감
  r.oldPhoneState = await minji.evaluate(async () => { const st = await import('/src/store.js'); await st.refresh(); await st.refresh(); const s = st.getState(); return { status: s.status, needSeat: s.needSeat, err: s.error }; });
  await minji.waitForTimeout(500);
  r.oldPhoneBackToPick = await minji.locator('text=이 여행에서 나는 누구예요?').count();

  // 하늘: 목록에 내가 없어요 → B2 새 멤버
  const sky = await phone(browser, errors, '하늘');
  await sky.goto(link); await sky.waitForSelector('text=목록에 내가 없어요', { timeout: 15000 });
  await sky.click('text=목록에 내가 없어요'); await sky.waitForSelector('.modal');
  await sky.fill('input[placeholder="예) 도윤"]', '하늘');
  await sky.waitForTimeout(500); await sky.screenshot({ path: OUT + 'B2.png' });
  await sky.click('.modal__foot >> text=참여하기');
  await sky.waitForSelector('.home-hero', { timeout: 15000 });
  r.skyHome = await sky.locator('.home-hero >> text=하늘').count();
  r.skyTrips = await sky.evaluate(() => JSON.parse(localStorage.getItem('hgb.codes')).length);

  // 지니가 본 멤버 수 (4명)
  await jinny.evaluate(async () => (await import('/src/store.js')).refresh()); await jinny.waitForTimeout(300);
  r.jinnySeesMembers = await jinny.evaluate(async () => (await import('/src/store.js')).getState().data.members.filter((m) => !m.deleted).map((m) => m.name + (m.taken ? '●' : '○')).join(' '));
  r.jinnySeesMinjiPersonal = await jinny.evaluate(async () => (await import('/src/store.js')).getState().data.checklist.some((c) => c.title === '고데기'));

  // 정리
  r.cleanup = [await deleteMe(minji2), await deleteMe(minji), await deleteMe(sky), await deleteMe(jinny)];
  console.log(JSON.stringify(r, null, 1));
  console.log('errors:', errors);
  await browser.close();
})();
