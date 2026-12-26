import assert from 'node:assert/strict';
import session from 'express-session';
import { createApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import { CLIENT_ID, CLIENT_SECRET, startMockGoogle } from './mock-google.js';

export async function startSetup(baseUrl) {
  const google = await startMockGoogle({ redirectUri: `${baseUrl}/auth/google/callback` });
  const config = loadConfig({
    GOOGLE_CLIENT_ID: CLIENT_ID,
    GOOGLE_CLIENT_SECRET: CLIENT_SECRET,
    SESSION_SECRET: 'x'.repeat(32),
    BASE_URL: baseUrl,
  });
  const logs = [];
  const store = new session.MemoryStore();
  const app = createApp(config, { testIssuer: google.issuer, store, logError: (...args) => logs.push(args.join(' ')) });
  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  const localOrigin = `http://127.0.0.1:${server.address().port}`;

  return {
    google,
    logs,
    store,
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
