import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, test } from 'node:test';
import { PENDING_LOGIN_AGE, SESSION_AGE, SWEEP_INTERVAL } from '../src/app.js';
import { startSetup } from './helpers.js';

const CONTACT = 'href="mailto:trungcis@gmail.com"';
const MINUTE = 60 * 1000;

describe('trang công khai', () => {
  let setup;
  let browser;

  before(async () => {
    setup = await startSetup('http://localhost:3000');
  });
  after(() => setup.close());
  beforeEach(() => {
    setup.google.reset();
    browser = setup.newBrowser();
  });

  for (const path of ['/', '/privacy', '/terms']) {
    test(`${path} xem được khi chưa đăng nhập, không đặt cookie, không gọi Google`, async () => {
      const response = await browser.request(path);
      assert.equal(response.status, 200);
      assert.match(response.headers.get('content-type'), /text\/html; charset=utf-8/);
      assert.match(response.body, /<html lang="vi">/);
      assert.match(response.body, /name="viewport"/);
      for (const link of ['/', '/privacy', '/terms']) assert.ok(response.body.includes(`href="${link}"`), link);
      assert.deepEqual(browser.lastSetCookies, []);
      assert.equal(setup.google.requests, 0);
    });
  }

  test('trang chủ có tên app, mô tả và nút đăng nhập', async () => {
    const { body } = await browser.request('/');
    assert.match(body, /<h1>Login Demo<\/h1>/);
    assert.match(body, /<title>Login Demo<\/title>/);
    assert.match(body, /minh họa cách đăng nhập bằng tài khoản Google/);
    assert.match(body, /href="\/auth\/google"[^]*Đăng nhập bằng Google/);
  });

  test('chính sách có đủ các mục và email liên hệ', async () => {
    const { body } = await browser.request('/privacy');
    for (const heading of ['Dữ liệu nhận từ Google', 'Mục đích sử dụng', 'Nơi lưu trữ', 'Thời gian lưu', 'Nhật ký', 'Chia sẻ dữ liệu', 'Quyền của bạn']) {
      assert.ok(body.includes(`<h2>${heading}</h2>`), heading);
    }
    assert.ok(body.includes(CONTACT));
  });

  test('thời hạn trong chính sách khớp với code', async () => {
    const { body } = await browser.request('/privacy');
    const hours = SESSION_AGE / (60 * MINUTE);
    assert.ok(body.includes(`Cookie hết hạn ${hours} giờ sau khi đăng nhập`));
    assert.ok(body.includes(`khoảng ${hours} giờ ${SWEEP_INTERVAL / MINUTE} phút sau lần truy cập cuối`));
    assert.ok(body.includes(`chỉ dùng được trong ${PENDING_LOGIN_AGE / MINUTE} phút`));

    await browser.login();
    const expires = Date.parse(/Expires=([^;]+)/.exec(browser.lastSetCookies[0])[1]);
    assert.ok(Math.abs(expires - Date.now() - SESSION_AGE) < MINUTE);
  });

  test('điều khoản có email và liên kết tới chính sách', async () => {
    const { body } = await browser.request('/terms');
    assert.match(body, /<h1>Điều khoản sử dụng<\/h1>/);
    assert.match(body, /<a href="\/privacy">chính sách quyền riêng tư<\/a>/);
    assert.ok(body.includes(CONTACT));
  });

  test('đã đăng nhập vẫn xem được chính sách và điều khoản', async () => {
    await browser.login();
    for (const path of ['/privacy', '/terms']) assert.equal((await browser.request(path)).status, 200);
    assert.equal((await browser.request('/profile')).status, 200);
  });

  // Test này lỗi nghĩa là dữ liệu app xử lý đã đổi: hãy cập nhật cả trang /privacy.
  test('app chỉ xin và lưu đúng dữ liệu đã nêu trong chính sách', async () => {
    setup.google.claims = { picture: 'https://example.com/anh.png', given_name: 'An', locale: 'vi' };
    const start = await browser.request('/auth/google');
    assert.equal(new URL(start.location).searchParams.get('scope'), 'openid email profile');

    await browser.login();
    const sessionId = decodeURIComponent(browser.cookies.get('sid')).slice(2).split('.')[0];
    const stored = JSON.parse(setup.store.sessions[sessionId]);
    assert.deepEqual(Object.keys(stored).sort(), ['cookie', 'user']);
    assert.deepEqual(stored.user, { sub: '1234567890', name: 'Nguyễn Văn An', email: 'an@example.com' });

    await browser.request('/logout', { method: 'POST' });
    assert.equal(setup.store.sessions[sessionId], undefined);
  });
});
