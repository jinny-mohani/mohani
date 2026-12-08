// 여행 삭제 (12.07) 실제 Supabase 시험 — patch-7-trip-delete.sql 실행 뒤
//   NODE_USE_ENV_PROXY=1 NODE_EXTRA_CA_CERTS=/root/.ccr/ca-bundle.crt node supabase/test/trip-delete-live.js
const { chromium } = require('playwright');
const SUPA = 'https://syrmuomgxwdljhrvqwux.supabase.co';
const B = 'http://127.0.0.1:8123/';
async function phone(browser, errors, name) {
  const ctx = await browser.newContext({ viewport: { width: 360, height: 760 } });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(name + ': ' + e.message));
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
  await page.goto(B + '?beta'); await page.waitForTimeout(1500);
  return page;
}
const call = (page, fn) => page.evaluate(fn);
const deleteMe = (page) => page.evaluate(async () => {
  const s = JSON.parse(localStorage.getItem('hgb.auth') || 'null'); if (!s) return 'no account';
  const { SUPABASE_URL, SUPABASE_KEY } = await import('/src/config.js');
  const res = await fetch(SUPABASE_URL + '/rest/v1/rpc/delete_me', { method: 'POST', headers: { apikey: SUPABASE_KEY, Authorization: 'Bearer ' + s.access_token, 'Content-Type': 'application/json' }, body: '{}' });
  return (await res.json()).ok;
});
(async () => {
  const browser = await chromium.launch();
  const errors = []; const r = {};
  const jinny = await phone(browser, errors, '지니');
  const t = await call(jinny, async () => {
    const { createTrip } = await import('/src/store.js');
    const res = await createTrip({ trip: { title: '[시험] 여행 삭제', startDate: '2026-12-19', endDate: '2026-12-20' }, me: { name: '지니', profile: '1' }, members: [{ name: '민지', profile: '2' }] });
    return { code: res.code, minji: res.members[1].id };
  });
  const minji = await phone(browser, errors, '민지');
  await minji.evaluate(async (t) => { const st = await import('/src/store.js'); st.selectTrip(t.code); await st.claimSeat(t.minji); }, t);
  const try_ = (page, fn, code) => page.evaluate(async ([fn, code]) => { const { api } = await import('/src/api.js'); try { const x = await api[fn]({ code }); return x.ok ? 'ok' : x.error; } catch (e) { return e.code; } }, [fn, code]);
  r.friendDelete = await try_(minji, 'deleteTrip', t.code);
  r.ownerDelete = await try_(jinny, 'deleteTrip', t.code);
  r.friendLoad = await minji.evaluate(async (c) => { const { api } = await import('/src/api.js'); try { await api.load(c); return 'ok'; } catch (e) { return e.code + ' / ' + e.message; } }, t.code);
  r.ownerListHas = await jinny.evaluate(async (c) => { const { api } = await import('/src/api.js'); return (await api.trips()).trips.some((x) => x.code === c); }, t.code);
  r.ownerRestore = await try_(jinny, 'restoreTrip', t.code);
  r.friendLoadAfter = await minji.evaluate(async (c) => { const { api } = await import('/src/api.js'); try { await api.load(c); return 'ok'; } catch (e) { return e.code; } }, t.code);
  r.cleanup = [await deleteMe(minji), await deleteMe(jinny)];
  console.log(JSON.stringify(r, null, 1)); console.log('errors:', errors);
  await browser.close();
})();
