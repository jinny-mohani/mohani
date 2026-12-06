// 4단계 실제 Supabase 시험: 계정 연결 화면들 (구글 로그인 화면 자체는 진짜 계정이 필요해서, 구글로 넘어가는 순간까지 + 돌아온 경우들을 흉내)
//   python3 -m http.server 8123 --bind 127.0.0.1 &
//   NODE_USE_ENV_PROXY=1 NODE_EXTRA_CA_CERTS=/root/.ccr/ca-bundle.crt node supabase/test/beta-link.js
const { chromium } = require('playwright');
const SUPA = 'https://syrmuomgxwdljhrvqwux.supabase.co';
const B = 'http://127.0.0.1:8123/';
const OUT = require('os').tmpdir() + '/beta-link-';

(async () => {
  const browser = await chromium.launch();
  const errors = [];
  const ctx = await browser.newContext({ viewport: { width: 360, height: 760 } });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(e.message));
  await page.route('https://fonts.googleapis.com/**', (r) => r.abort());
  let googleUrl = '';
  let kakaoUrl = '';
  page.on('request', (q) => { if (q.url().startsWith('https://kauth.kakao.com/')) kakaoUrl = q.url(); }); // 리다이렉트로 넘어가는 요청은 route가 못 잡을 때가 있어 요청 기록으로 확인
  await page.route('https://kauth.kakao.com/**', (r) => { kakaoUrl = r.request().url(); r.fulfill({ body: 'kakao' }); });
  await page.route('https://accounts.google.com/**', (r) => { googleUrl = r.request().url(); r.fulfill({ body: 'google' }); });
  await page.route(SUPA + '/**', async (route) => {
    const req = route.request();
    const headers = { ...req.headers() }; delete headers.host;
    const res = await fetch(req.url(), { method: req.method(), headers, body: req.method() === 'GET' ? undefined : req.postDataBuffer(), redirect: 'manual' });
    const h = {}; res.headers.forEach((v, k) => { if (!['content-encoding', 'content-length', 'transfer-encoding'].includes(k)) h[k] = v; });
    h['access-control-allow-origin'] = '*';
    await route.fulfill({ status: res.status, headers: h, body: Buffer.from(await res.arrayBuffer()) });
  });
  await page.addInitScript(() => localStorage.setItem('hg.installGuide', '1'));
  const shot = async (n) => { await page.waitForTimeout(450); await page.screenshot({ path: OUT + n + '.png' }); };
  const r = {};

  // A1 · B6 시작 화면 '내 여행 불러오기'
  await page.goto(B + '?beta'); await page.waitForSelector('.start');
  r.startLine = await page.textContent('.start__hint--link');
  await page.click('text=내 여행 불러오기'); await page.waitForSelector('.sheet'); await shot('B6-signin');
  await page.click('.sheet .link-btn--google'); await page.waitForTimeout(3000);
  r.signinGoesToGoogle = page.url().startsWith('https://accounts.google.com/') || googleUrl.includes('client_id=');
  googleUrl = '';
  // 카카오로 불러오기 → 카카오 화면 (버튼 순서: 카카오 → Google)
  await page.goto(B + '?beta'); await page.waitForSelector('.start');
  await page.click('text=내 여행 불러오기'); await page.waitForSelector('.sheet');
  r.btnOrder = await page.$$eval('.sheet .link-btn', (b) => b.map((x) => x.textContent.trim()));
  await page.click('.sheet .link-btn--kakao'); await page.waitForTimeout(3000);
  r.kakaoSigninGoesToKakao = page.url().startsWith('https://kauth.kakao.com/') || kakaoUrl.includes('client_id=');
  kakaoUrl = '';

  // 여행 만들기 → A4 권하기 (한 번만)
  await page.goto(B + '?beta'); await page.waitForSelector('.start');
  const code = await page.evaluate(async () => {
    const { createTrip } = await import('/src/store.js');
    return (await createTrip({ trip: { title: '[시험] 계정 연결', startDate: '2026-12-19', endDate: '2026-12-21' }, me: { name: '지니', profile: '1' }, members: [] })).code;
  });
  await page.goto(B + '?beta&t=' + code + '#/home'); await page.waitForSelector('.home-hero');
  await page.evaluate(async () => (await import('/src/link.js')).maybeNudge('create', 0)); await page.waitForSelector('.sheet'); await shot('A4-nudge');
  r.a4Title = await page.textContent('.sheet h2');
  await page.click('.sheet >> text=나중에 할게요'); await page.waitForTimeout(400);
  await page.evaluate(async () => (await import('/src/link.js')).maybeNudge('create', 0)); await page.waitForTimeout(400);
  r.a4OnlyOnce = !(await page.$('.sheet'));

  // B4: 개인 체크 리스트 첫 저장 → 권하기
  await page.evaluate(async () => { const { saveRow, getState } = await import('/src/store.js'); await saveRow('checklist', { title: '고데기', group: '개인 짐', assignee: getState().me }); });
  await page.waitForSelector('.sheet', { timeout: 3000 }).catch(() => {}); await shot('B4-nudge');
  r.b4Title = await page.textContent('.sheet h2').catch(() => '');

  // 연결 시작 → 구글로 (link)
  await page.click('.sheet .link-btn--google'); await page.waitForTimeout(2000);
  r.linkGoesToGoogle = googleUrl.includes('client_id=');
  await page.goto(B + '?beta'); // 구글 페이지(다른 주소)에서 앱으로 돌아와 저장된 연결 기록 확인
  r.oauthSaved = await page.evaluate(() => { const o = JSON.parse(localStorage.getItem('hgb.oauth') || 'null'); return o && { mode: o.mode, provider: o.provider, hash: o.hash, verifier: o.verifier.length }; });

  // 돌아옴 ① 이미 다른 계정에 연결된 구글 → 불러올지 묻기
  await page.goto(B + '?beta&t=' + code + '&error=server_error&error_code=identity_already_exists&error_description=Identity+is+already+linked#/home');
  await page.waitForSelector('.sheet', { timeout: 5000 }).catch(() => {}); await shot('already-linked');
  r.alreadyLinked = await page.textContent('.sheet h2').catch(() => '');
  r.urlCleaned = page.url().replace(code, 'CODE');
  await page.keyboard.press('Escape'); await page.waitForTimeout(300);

  // 돌아옴 ①-2 카카오 이메일이 이미 다른 계정(구글)에 있음 → 같은 시트(문구만 다름)
  await page.evaluate(() => localStorage.setItem('hgb.oauth', JSON.stringify({ verifier: 'x'.repeat(64), mode: 'link', provider: 'kakao', hash: '#/friends' })));
  await page.goto(B + '?beta&t=' + code + '&error=server_error&error_code=email_exists&error_description=Email+exists');
  await page.waitForSelector('.sheet', { timeout: 5000 }).catch(() => {}); await shot('email-exists');
  r.emailExists = await page.textContent('.sheet h2').catch(() => '');
  r.emailExistsBtn = await page.textContent('.sheet .btn').catch(() => '');
  await page.keyboard.press('Escape'); await page.waitForTimeout(300);

  // 돌아옴 ② 코드가 잘못됨 → 알림
  await page.evaluate(() => localStorage.setItem('hgb.oauth', JSON.stringify({ verifier: 'x'.repeat(64), mode: 'link', provider: 'google', hash: '#/friends' })));
  await page.goto(B + '?beta&t=' + code + '&code=wrong-code');
  await page.waitForSelector('.toast', { timeout: 6000 }).catch(() => {});
  r.badCodeToast = await page.textContent('.toast').catch(() => '');
  r.badCodeBackTo = page.url().replace(code, 'CODE');

  // C4 친구들 탭 내 카드 '계정 연결' 줄 → C1
  await page.goto(B + '?beta&t=' + code + '#/friends'); await page.waitForSelector('.friend__account'); await shot('C4-row');
  r.c4 = (await page.textContent('.friend__account')).trim();
  await page.click('.friend__account'); await page.waitForSelector('.modal'); await shot('C1-me');
  r.c1 = await page.textContent('.me-warn b');
  await page.click('.modal .link-btn--kakao'); await page.waitForTimeout(2500);
  r.kakaoLinkGoesToKakao = kakaoUrl.includes('client_id=');
  await page.goto(B + '?beta&t=' + code + '#/friends'); await page.waitForSelector('.friend__account');
  r.kakaoOauthSaved = await page.evaluate(() => { const o = JSON.parse(localStorage.getItem('hgb.oauth') || 'null'); return o && o.provider + ':' + o.mode + ':' + o.hash; });
  await page.keyboard.press('Escape'); await page.waitForTimeout(300);

  // 내 여행 목록 오른쪽 위 내 정보
  await page.goto(B + '?beta&t=' + code + '#/trips'); await page.waitForSelector('.me-btn'); await shot('trips-me');
  r.tripsMe = !!(await page.$('.me-btn'));

  // 정리
  r.deleted = await page.evaluate(async () => {
    const s = JSON.parse(localStorage.getItem('hgb.auth'));
    const { SUPABASE_URL, SUPABASE_KEY } = await import('/src/config.js');
    const res = await fetch(SUPABASE_URL + '/rest/v1/rpc/delete_me', { method: 'POST', headers: { apikey: SUPABASE_KEY, Authorization: 'Bearer ' + s.access_token, 'Content-Type': 'application/json' }, body: '{}' });
    return (await res.json()).ok;
  });
  console.log(JSON.stringify(r, null, 1));
  console.log('errors:', errors);
  await browser.close();
})();
