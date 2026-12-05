// ?beta 실제 Supabase 시험: 앱 코드(src/api.js)를 브라우저에서 그대로 불러 기능 10개를 확인
const { chromium } = require('playwright');
const SUPA = 'https://syrmuomgxwdljhrvqwux.supabase.co';
(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 360, height: 760 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.route('https://fonts.googleapis.com/**', (r) => r.abort());
  await page.route('https://script.google.com/**', (r) => { errors.push('SHEET CALLED ' + r.request().url()); r.abort(); });
  // 브라우저 요청을 Node(프록시 설정됨)로 대신 보내기
  await page.route(SUPA + '/**', async (route) => {
    const req = route.request();
    const headers = { ...req.headers() };
    delete headers['host'];
    const body = req.postDataBuffer();
    const res = await fetch(req.url(), { method: req.method(), headers, body: req.method() === 'GET' ? undefined : body });
    const buf = Buffer.from(await res.arrayBuffer());
    const h = {}; res.headers.forEach((v, k) => { if (!['content-encoding', 'content-length', 'transfer-encoding'].includes(k)) h[k] = v; });
    h['access-control-allow-origin'] = '*';
    await route.fulfill({ status: res.status, headers: h, body: buf });
  });
  await page.goto('http://127.0.0.1:8123/?beta');
  await page.waitForTimeout(2500);
  const r = await page.evaluate(async () => {
    const { api } = await import('/src/api.js');
    const out = {};
    const t = await api.createTrip({ trip: { title: '[시험] beta 연결', startDate: '2026-12-19', endDate: '2026-12-21', destination: '오사카' },
      members: [{ name: '지니', relation: '개설자', profile: '1', isOwner: true }, { name: '민지', relation: '친구', profile: '2' }], by: '지니' });
    const code = t.code; out.created = !!code && t.members.length === 2;
    const me = t.members.find((m) => m.isOwner).id;
    const c1 = await api.save({ code, table: 'checklist', row: { title: '여권', group: '짐 꾸리기', assignee: '각자' }, by: '지니' });
    const c2 = await api.save({ code, table: 'checklist', row: { title: '선크림', group: '개인 짐', assignee: me }, by: '지니' });
    out.saved = c1.created && c2.created && c1.row.updatedBy === '지니';
    const tg = await api.toggleDone({ code, id: c1.row.id, memberId: me, done: true, by: '지니' });
    out.toggled = tg.row.doneBy === me;
    try { await api.save({ code, table: 'checklist', row: { id: c1.row.id, title: '여권!' }, baseUpdatedAt: c1.row.updatedAt }); out.conflict = false; }
    catch (e) { out.conflict = e.code === 'conflict' && !!e.data.current; }
    const ro = await api.reorder({ code, table: 'checklist', ids: [c2.row.id, c1.row.id] });
    out.reordered = ro.rows[0].id === c2.row.id && ro.rows[0].order === 1;
    await api.remove({ code, table: 'checklist', id: c2.row.id });
    const rs = await api.restore({ code, table: 'checklist', id: c2.row.id });
    out.restored = rs.row.deleted === false;
    const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
    const up = await api.upload({ code, data: png, mimeType: 'image/png', name: 'x.png' });
    out.uploadUrl = up.url;
    const tr = await api.save({ code, table: 'trips', row: { coverImage: up.url }, baseUpdatedAt: t.trip.updatedAt });
    out.cover = tr.row.coverImage === up.url;
    const ld = await api.load(code);
    out.loaded = ld.me === me && ld.checklist.length === 2 && ld.trip.coverImage === up.url;
    const ts = await api.trips([]);
    out.trips = ts.trips.some((x) => x.code === code);
    out.code = code;
    return out;
  });
  const img = await fetch(r.uploadUrl); r.photoPublic = img.status;
  // 새로고침: 앱 화면이 Supabase 데이터로 열리는지 (만든 사람 = 자동으로 '나')
  await page.goto('http://127.0.0.1:8123/?beta&t=' + r.code + '#/home');
  await page.waitForTimeout(4000);
  r.homeTitle = await page.locator('text=[시험] beta 연결').count();
  r.invite = await page.evaluate(async () => (await import('/src/share.js')).inviteUrl('X'));
  r.storageKeys = await page.evaluate(() => Object.keys(localStorage).sort());
  await page.screenshot({ path: require('os').tmpdir() + '/beta-home.png' });
  // 정리: 시험 계정 지우기 (여행은 '떠난 친구'로 남아요 → 6단계에서 정리)
  r.deleted = await page.evaluate(async () => {
    const s = JSON.parse(localStorage.getItem('hgb.auth'));
    const res = await fetch('https://syrmuomgxwdljhrvqwux.supabase.co/rest/v1/rpc/delete_me', { method: 'POST',
      headers: { apikey: (await import('/src/config.js')).SUPABASE_KEY, Authorization: 'Bearer ' + s.access_token, 'Content-Type': 'application/json' }, body: '{}' });
    return (await res.json()).ok;
  });
  delete r.uploadUrl;
  console.log(JSON.stringify(r, null, 1));
  console.log('errors:', errors);
  await browser.close();
})();
