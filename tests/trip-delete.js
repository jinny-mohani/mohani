// 여행 삭제 (12.07) 화면 시험 — 가짜 시트로: 개설자 삭제 → 되돌리기, 친구에겐 버튼 없음, 지운 뒤 친구 화면
//   python3 -m http.server 8123 --bind 127.0.0.1 &
//   node tests/trip-delete.js [캡처 폴더]
const { chromium } = require('playwright');
const B = 'http://127.0.0.1:8123/';
const OUT = (process.argv[2] || require('os').tmpdir()) + '/trip-delete-';
const db = { deleted: false, fail: false };
const SLOW = 3000; // 진짜 시트처럼 요청마다 3초
const until = async (fn, ms = 15000) => { const t0 = Date.now(); while (!fn()) { if (Date.now() - t0 > ms) throw new Error('timeout'); await new Promise((r) => setTimeout(r, 100)); } };
const trip = () => ({ id: 't_1', title: '제주 가족 여행', inviteCode: 'CODE', startDate: '2026-12-19', endDate: '2026-12-21', destination: '제주', deleted: db.deleted, updatedAt: '2026-12-01T00:00:00.000Z' });
const members = [
  { id: 'm_owner', tripId: 't_1', name: '지니', isOwner: true, profile: '1', order: 1, deleted: false },
  { id: 'm_friend', tripId: 't_1', name: '민지', isOwner: false, profile: '2', order: 2, deleted: false },
];
const places = [{ id: 'p_1', tripId: 't_1', name: '성산일출봉', category: '즐길거리', order: 1, deleted: false }];

async function phone(browser, errors, name, me) {
  const ctx = await browser.newContext({ viewport: { width: 360, height: 760 }, deviceScaleFactor: 2 });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(name + ': ' + e.message));
  await page.route('https://fonts.googleapis.com/**', (r) => r.abort());
  await page.route('https://script.google.com/**', async (route) => {
    await new Promise((res) => setTimeout(res, SLOW));
    const req = route.request();
    let body;
    if (req.method() === 'POST') {
      const b = JSON.parse(req.postData());
      const who = members.find((m) => m.id === b.memberId);
      if (b.action === 'delete_trip' || b.action === 'restore_trip') {
        if (db.fail) body = { ok: false, error: 'server_error', message: '잠시 후 다시 시도해 주세요.' };
        else if (!who || !who.isOwner) body = { ok: false, error: 'forbidden', message: '여행을 만든 사람만 삭제할 수 있어요.' };
        else { db.deleted = b.action === 'delete_trip'; body = { ok: true, row: trip() }; }
      } else body = { ok: false, error: 'invalid', message: '?' };
    } else {
      const action = new URL(req.url()).searchParams.get('action');
      if (action === 'trips') body = db.deleted ? { ok: true, trips: [], missing: ['CODE'] } : { ok: true, trips: [{ trip: trip(), members }], missing: [] };
      else body = db.deleted ? { ok: false, error: 'trip_deleted', message: '여행을 만든 친구가 이 여행을 삭제했어요.' }
        : { ok: true, serverTime: new Date().toISOString(), trip: trip(), members, reservations: [], checklist: [], places, schedule: [] };
    }
    route.fulfill({ contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(body) });
  });
  await page.addInitScript((me) => {
    if (sessionStorage.getItem('init')) return;
    sessionStorage.setItem('init', '1');
    localStorage.setItem('hg.installGuide', '1');
    localStorage.setItem('hg.codes', JSON.stringify(['CODE']));
    localStorage.setItem('hg.current', JSON.stringify('CODE'));
    localStorage.setItem('hg.me.CODE', JSON.stringify(me));
  }, me);
  await page.goto(B + '?t=CODE');
  await page.waitForSelector('.home-hero', { timeout: 20000 });
  return page;
}
const openSettings = (page) => page.evaluate(async () => {
  const { html } = await import('/src/vendor/preact-htm.js');
  const { openOverlay } = await import('/src/overlay.js');
  const { TripSettings } = await import('/src/screens/trip-settings.js');
  openOverlay(html`<${TripSettings} />`);
});

(async () => {
  const browser = await chromium.launch();
  const errors = [];
  const r = {};
  // 친구: 버튼 없음
  const friend = await phone(browser, errors, '민지', 'm_friend');
  await openSettings(friend); await friend.waitForSelector('text=여행 설정');
  r.friendHasButton = await friend.locator('.trip-delete').count();

  // 개설자: 버튼 → 확인 창 → 체크 → 삭제
  const owner = await phone(browser, errors, '지니', 'm_owner');
  await openSettings(owner); await owner.waitForSelector('.trip-delete');
  await owner.locator('.modal__body, .modal').last().evaluate((el) => el.querySelector('.trip-delete').scrollIntoView());
  await owner.waitForTimeout(300); await owner.screenshot({ path: OUT + '1-settings.png' });
  await owner.click('.trip-delete >> text=여행 삭제');
  await owner.waitForSelector('text=이 여행을 삭제할까요?');
  r.box = (await owner.textContent('.del-box')).replace(/\s+/g, ' ').trim();
  r.disabledBefore = await owner.isDisabled('.btn--delete');
  await owner.click('.del-confirm .check-row');
  r.disabledAfter = await owner.isDisabled('.btn--delete');
  await owner.waitForTimeout(300); await owner.screenshot({ path: OUT + '2-confirm.png' });
  let t0 = Date.now();
  await owner.click('.btn--delete');
  await owner.waitForSelector('text=새 여행 만들기', { timeout: 10000 });
  r.deleteMs = Date.now() - t0;
  await owner.waitForSelector('.toast');
  r.toast = (await owner.textContent('.toast')).replace(/\s+/g, ' ').trim();
  r.ownerUrl = owner.url().replace(B, '');
  r.ownerCodes = await owner.evaluate(() => localStorage.getItem('hg.codes'));
  await owner.waitForTimeout(800); await owner.screenshot({ path: OUT + '3-deleted.png' });
  await until(() => db.deleted); r.serverDeleted = db.deleted;

  // 지운 동안 친구가 다시 불러오면 '여행이 삭제됐어요'
  await friend.reload(); await friend.waitForSelector('text=여행이 삭제됐어요', { timeout: 20000 });
  r.friendScreen = (await friend.textContent('main')).replace(/\s+/g, ' ').trim();
  await friend.screenshot({ path: OUT + '4-friend.png' });

  // 개설자 되돌리기 → 다시 홈
  t0 = Date.now();
  await owner.click('.toast__action');
  await owner.waitForSelector('.home-hero', { timeout: 10000 });
  r.undoMs = Date.now() - t0;
  await until(() => !db.deleted); r.restored = !db.deleted;
  r.ownerCodesAfter = await owner.evaluate(() => localStorage.getItem('hg.codes'));

  // 02 목록: ⋮ 메뉴 (개설자 수정·삭제 / 친구 수정만), + 추가 버튼
  await owner.evaluate(() => { location.hash = '#/trips'; });
  await owner.waitForSelector('.trip-card__more');
  r.fab = await owner.getAttribute('.fab', 'aria-label');
  r.oldBottomButton = await owner.locator('main .btn >> text=새 여행 만들기').count();
  await owner.waitForTimeout(500); await owner.screenshot({ path: OUT + '5-list.png' });
  await owner.click('.trip-card__more'); await owner.waitForSelector('.sheet .choice');
  r.ownerMenu = await owner.$$eval('.sheet .choice', (els) => els.map((e) => e.textContent.trim()));
  await owner.waitForTimeout(300); await owner.screenshot({ path: OUT + '6-menu.png' });
  await owner.click('.sheet .choice >> text=수정'); await owner.waitForSelector('text=여행 설정');
  r.editOpens = await owner.inputValue('.modal input');
  await owner.goBack(); await owner.waitForTimeout(500);
  await owner.click('.trip-card__more'); await owner.waitForSelector('.sheet .choice');
  await owner.click('.sheet .choice >> text=삭제'); await owner.waitForSelector('text=이 여행을 삭제할까요?');
  r.listBox = (await owner.textContent('.del-box')).replace(/\s+/g, ' ').trim();
  await owner.click('.del-confirm .check-row'); await owner.click('.btn--delete');
  await owner.waitForSelector('text=새 여행 만들기', { timeout: 10000 });
  await until(() => db.deleted); r.listDeleted = db.deleted;
  db.deleted = false;
  await friend.evaluate(() => { location.hash = '#/trips'; }); await friend.reload();
  await friend.waitForSelector('.trip-card__more', { timeout: 20000 });
  await friend.click('.trip-card__more'); await friend.waitForSelector('.sheet .choice');
  r.friendMenu = await friend.$$eval('.sheet .choice', (els) => els.map((e) => e.textContent.trim()));
  await friend.goBack(); await friend.waitForTimeout(300);
  await friend.evaluate(() => { location.hash = '#/home'; });

  // 다시 지운 뒤 친구가 '처음 화면으로' → 목록에서 빠짐
  db.deleted = true;
  await friend.click('text=처음 화면으로');
  await friend.waitForSelector('text=새 여행 만들기');
  r.friendCodes = await friend.evaluate(() => localStorage.getItem('hg.codes'));
  await friend.reload(); await friend.waitForTimeout(1500);
  r.friendAfterReload = await friend.locator('text=새 여행 만들기').count();

  // 서버 삭제 실패 → 목록에 다시 나타나고 알림
  db.deleted = false; db.fail = true;
  db.fail = false;
  const o2 = await phone(browser, errors, '지니 (실패 시험)', 'm_owner');
  db.fail = true;
  await o2.evaluate(() => { location.hash = '#/trips'; }); await o2.waitForSelector('.trip-card__more', { timeout: 20000 });
  await o2.click('.trip-card__more'); await o2.waitForSelector('.sheet .choice');
  await o2.click('.sheet .choice >> text=삭제'); await o2.waitForSelector('.del-confirm');
  await o2.click('.del-confirm .check-row'); await o2.click('.btn--delete');
  await o2.waitForSelector('text=새 여행 만들기', { timeout: 5000 });
  await o2.waitForSelector('.home-hero, .trip-card', { timeout: 10000 });
  await o2.waitForTimeout(300);
  await o2.waitForSelector('.toast >> text=삭제하지 못했어요', { timeout: 5000 });
  r.failToast = (await o2.textContent('.toast')).replace(/\s+/g, ' ').trim();
  r.failBack = await o2.locator('.home-hero, .trip-card').count();
  console.log(JSON.stringify(r, null, 1));
  console.log('errors:', errors);
  await browser.close();
})();
