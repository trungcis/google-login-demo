import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, test } from 'node:test';
import { createApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import { CLIENT_ID, CLIENT_SECRET, startMockGoogle } from './mock-google.js';

async function startSetup(baseUrl) {
  const google = await startMockGoogle({ redirectUri: `${baseUrl}/auth/google/callback` });
  const config = loadConfig({
    GOOGLE_CLIENT_ID: CLIENT_ID,
    GOOGLE_CLIENT_SECRET: CLIENT_SECRET,
    SESSION_SECRET: 'x'.repeat(32),
    BASE_URL: baseUrl,
  });
  const logs = [];
  const app = createApp(config, { testIssuer: google.issuer, logError: (...args) => logs.push(args.join(' ')) });
  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  const localOrigin = `http://127.0.0.1:${server.address().port}`;

  return {
    google,
    logs,
    newBrowser: (headers) => new Browser({ baseUrl, localOrigin, headers }),
    async close() {
      server.closeAllConnections();
      await new Promise((resolve) => server.close(resolve));
      await google.close();
    },
  };
}

// Trình duyệt tối giản: giữ cookie của app, không tự đi theo chuyển hướng.
class Browser {
  cookies = new Map();

  constructor(options) {
    Object.assign(this, options);
  }

  async request(target, { method = 'GET' } = {}) {
    const url = new URL(target, this.baseUrl);
    const isApp = url.origin === this.baseUrl;
    const headers = {};
    if (isApp) {
      Object.assign(headers, this.headers);
      if (this.cookies.size) headers.cookie = [...this.cookies].map(([k, v]) => `${k}=${v}`).join('; ');
    }
    const actual = isApp ? this.localOrigin + url.pathname + url.search : url;
    const response = await fetch(actual, { method, headers, redirect: 'manual' });
    this.lastSetCookies = response.headers.getSetCookie();
    if (isApp) {
      for (const line of this.lastSetCookies) {
        const [, name, value] = /^([^=]+)=([^;]*)/.exec(line);
        if (value) this.cookies.set(name, value);
        else this.cookies.delete(name);
      }
    }
    return { status: response.status, location: response.headers.get('location'), headers: response.headers, body: await response.text() };
  }

  // Dừng lại ngay trước khi gọi callback và trả về URL callback.
  async goToCallback() {
    const start = await this.request('/auth/google');
    assert.equal(start.status, 302);
    const google = await this.request(start.location);
    assert.equal(google.status, 302);
    return google.location;
  }

  async login() {
    return this.request(await this.goToCallback());
  }
}

async function assertLoggedOut(browser) {
  const profile = await browser.request('/profile');
  assert.equal(profile.status, 302);
  assert.equal(profile.location, '/');
}

describe('đăng nhập qua http://localhost', () => {
  let setup;
  let google;
  let browser;

  before(async () => {
    setup = await startSetup('http://localhost:3000');
    google = setup.google;
  });
  after(() => setup.close());
  beforeEach(() => {
    google.reset();
    setup.logs.length = 0;
    browser = setup.newBrowser();
  });

  async function assertRejected(status = 400) {
    const response = await browser.login();
    assert.equal(response.status, status);
    await assertLoggedOut(browser);
    return response;
  }

  test('đăng nhập, xem trang cá nhân rồi đăng xuất', async () => {
    const home = await browser.request('/');
    assert.equal(home.status, 200);
    assert.match(home.body, /lang="vi"/);
    assert.match(home.body, /name="viewport"/);
    assert.match(home.body, /Đăng nhập bằng Google/);

    const callback = await browser.login();
    assert.equal(callback.status, 302);
    assert.equal(callback.location, '/profile');

    const profile = await browser.request('/profile');
    assert.equal(profile.status, 200);
    assert.match(profile.body, /Nguyễn Văn An/);
    assert.match(profile.body, /an@example\.com/);
    assert.match(profile.body, /Đăng xuất/);
    assert.equal(profile.headers.get('cache-control'), 'no-store');
    assert.equal((await browser.request('/')).location, '/profile');

    const oldCookies = new Map(browser.cookies);
    const logout = await browser.request('/logout', { method: 'POST' });
    assert.equal(logout.status, 303);
    assert.equal(logout.location, '/');
    assert.equal(browser.cookies.size, 0);

    browser.cookies = oldCookies;
    await assertLoggedOut(browser);
  });

  test('URL sang Google có state, nonce, PKCE S256 và khác nhau mỗi lần', async () => {
    const urls = [];
    for (let i = 0; i < 2; i += 1) {
      urls.push(new URL((await setup.newBrowser().request('/auth/google')).location).searchParams);
    }
    const [first, second] = urls;
    assert.equal(first.get('client_id'), CLIENT_ID);
    assert.equal(first.get('response_type'), 'code');
    assert.equal(first.get('scope'), 'openid email profile');
    assert.equal(first.get('redirect_uri'), 'http://localhost:3000/auth/google/callback');
    assert.equal(first.get('code_challenge_method'), 'S256');
    for (const name of ['state', 'nonce', 'code_challenge']) {
      assert.ok(first.get(name).length >= 43, name);
      assert.notEqual(first.get(name), second.get(name));
    }
  });

  test('từ chối khi sai state', async () => {
    const url = new URL(await browser.goToCallback());
    url.searchParams.set('state', 'sai');
    assert.equal((await browser.request(url.href)).status, 400);
    await assertLoggedOut(browser);
  });

  test('từ chối khi thiếu state', async () => {
    const url = new URL(await browser.goToCallback());
    url.searchParams.delete('state');
    assert.equal((await browser.request(url.href)).status, 400);
    await assertLoggedOut(browser);
  });

  test('từ chối callback ở trình duyệt không bắt đầu đăng nhập', async () => {
    const url = await browser.goToCallback();
    const other = setup.newBrowser();
    assert.equal((await other.request(url)).status, 400);
    await assertLoggedOut(other);
  });

  test('callback chỉ dùng được một lần, kể cả khi lần đầu thất bại', async () => {
    const good = await browser.goToCallback();
    const bad = new URL(good);
    bad.searchParams.set('state', 'sai');
    assert.equal((await browser.request(bad.href)).status, 400);
    assert.equal((await browser.request(good)).status, 400);
    await assertLoggedOut(browser);
  });

  test('từ chối khi PKCE không khớp', async () => {
    google.breakPkce = true;
    await assertRejected();
    assert.deepEqual(google.tokenErrors, ['pkce']);
  });

  test('báo rõ khi người dùng bấm hủy', async () => {
    google.deny = true;
    assert.match((await assertRejected()).body, /Bạn đã hủy đăng nhập/);
  });

  const past = Math.floor(Date.now() / 1000) - 7200;
  for (const [name, claims] of [
    ['sai nonce', { nonce: 'sai' }],
    ['thiếu nonce', { nonce: undefined }],
    ['sai aud', { aud: 'ung-dung-khac' }],
    ['sai iss', { iss: 'https://gia-mao.example' }],
    ['đã hết hạn', { iat: past, exp: past + 60 }],
  ]) {
    test(`từ chối ID token ${name}`, async () => {
      google.claims = claims;
      await assertRejected();
    });
  }

  test('từ chối ID token sai chữ ký', async () => {
    google.wrongKey = true;
    await assertRejected();
  });

  for (const [name, claims] of [
    ['false', { email_verified: false }],
    ['bị thiếu', { email_verified: undefined }],
    ['là chuỗi "true"', { email_verified: 'true' }],
    ['true nhưng không có email', { email: undefined }],
  ]) {
    test(`từ chối khi email_verified ${name}`, async () => {
      google.claims = claims;
      assert.match((await assertRejected(403)).body, /Email chưa được xác minh/);
    });
  }

  test('đổi session ID sau khi đăng nhập', async () => {
    const callback = await browser.goToCallback();
    const before = new Map(browser.cookies);
    assert.ok(before.get('sid'));
    await browser.request(callback);
    assert.notEqual(browser.cookies.get('sid'), before.get('sid'));

    const attacker = setup.newBrowser();
    attacker.cookies = before;
    await assertLoggedOut(attacker);
  });

  test('chưa đăng nhập thì không xem được trang cá nhân', () => assertLoggedOut(browser));

  test('GET /logout không đăng xuất', async () => {
    await browser.login();
    assert.equal((await browser.request('/logout')).status, 404);
    assert.equal((await browser.request('/profile')).status, 200);
  });

  test('escape HTML trong tên', async () => {
    google.claims = { name: '<script>alert("x")</script>' };
    await browser.login();
    const { body } = await browser.request('/profile');
    assert.doesNotMatch(body, /<script/);
    assert.match(body, /&lt;script&gt;/);
  });

  test('log lỗi không chứa code, state hay khóa', async () => {
    google.claims = { nonce: 'sai' };
    const url = new URL(await browser.goToCallback());
    await browser.request(url.href);
    assert.equal(setup.logs.length, 1);
    for (const secret of [url.searchParams.get('code'), url.searchParams.get('state'), CLIENT_SECRET, 'an@example.com']) {
      assert.ok(!setup.logs[0].includes(secret));
    }
  });

  test('cookie http://localhost là HttpOnly, SameSite=Lax và không Secure', async () => {
    await browser.request('/auth/google');
    const [cookie] = browser.lastSetCookies;
    assert.match(cookie, /^sid=/);
    assert.match(cookie, /HttpOnly/);
    assert.match(cookie, /SameSite=Lax/);
    assert.doesNotMatch(cookie, /Secure/);
  });
});

test('Google lỗi tạm thời: báo 503, lần sau đăng nhập được', async () => {
  const setup = await startSetup('http://localhost:3000');
  try {
    const browser = setup.newBrowser();
    setup.google.offline = true;
    assert.equal((await browser.request('/auth/google')).status, 503);
    assert.equal((await browser.request('/healthz')).status, 200);
    setup.google.offline = false;
    assert.equal((await browser.login()).location, '/profile');
  } finally {
    await setup.close();
  }
});

test('sau proxy HTTPS của Render: cookie Secure và đăng nhập được', async () => {
  const setup = await startSetup('https://demo.onrender.com');
  try {
    const browser = setup.newBrowser({ 'x-forwarded-proto': 'https', 'x-forwarded-for': '203.0.113.7' });
    assert.equal((await browser.login()).location, '/profile');
    const [cookie] = browser.lastSetCookies;
    assert.match(cookie, /^__Host-sid=/);
    assert.match(cookie, /; Path=\/;/);
    assert.match(cookie, /; Secure/);
    assert.match(cookie, /; HttpOnly/);
    assert.match(cookie, /; SameSite=Lax/);
    assert.doesNotMatch(cookie, /Domain=/i);
    assert.equal((await browser.request('/profile')).status, 200);

    await browser.request('/logout', { method: 'POST' });
    assert.match(browser.lastSetCookies[0], /^__Host-sid=;.*Secure/);
    await assertLoggedOut(browser);
  } finally {
    await setup.close();
  }
});
