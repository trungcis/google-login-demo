import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { networkInterfaces, tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { loadConfig } from '../src/config.js';

const SERVER = fileURLToPath(new URL('../src/server.js', import.meta.url));
const REQUIRED = ['GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET', 'SESSION_SECRET', 'BASE_URL'];
const valid = {
  GOOGLE_CLIENT_ID: 'id',
  GOOGLE_CLIENT_SECRET: 'khoa-bi-mat',
  SESSION_SECRET: 's'.repeat(32),
  BASE_URL: 'https://demo.onrender.com',
};

describe('loadConfig', () => {
  test('nhận cấu hình hợp lệ', () => {
    const config = loadConfig({ ...valid, BASE_URL: 'https://demo.onrender.com/', PORT: '10000' });
    assert.equal(config.baseUrl, 'https://demo.onrender.com');
    assert.equal(config.port, 10000);
    assert.equal(config.isHttps, true);
    assert.equal(loadConfig({ ...valid, BASE_URL: 'http://localhost:3000' }).isHttps, false);
    assert.equal(loadConfig(valid).port, 3000);
  });

  for (const name of REQUIRED) {
    test(`báo thiếu ${name}, coi khoảng trắng là thiếu`, () => {
      for (const value of [undefined, '', '  ']) {
        assert.throws(() => loadConfig({ ...valid, [name]: value }), new RegExp(`Thiếu biến môi trường ${name}`));
      }
    });
  }

  for (const [name, env, pattern] of [
    ['SESSION_SECRET ngắn', { SESSION_SECRET: 'ngan' }, /SESSION_SECRET quá ngắn/],
    ['BASE_URL dùng http', { BASE_URL: 'http://demo.onrender.com' }, /BASE_URL phải bắt đầu bằng https/],
    ['BASE_URL không hợp lệ', { BASE_URL: 'demo' }, /BASE_URL không phải là địa chỉ/],
    ['BASE_URL có đường dẫn', { BASE_URL: 'https://demo.onrender.com/app' }, /không kèm đường dẫn/],
    ['PORT không hợp lệ', { PORT: '70000' }, /PORT phải là số/],
  ]) {
    test(`từ chối ${name}`, () => assert.throws(() => loadConfig({ ...valid, ...env }), pattern));
  }
});

describe('chạy src/server.js', () => {
  let cwd;
  before(async () => {
    cwd = await mkdtemp(join(tmpdir(), 'google-login-'));
  });
  after(() => rm(cwd, { recursive: true, force: true }));

  function run(env) {
    const child = spawn(process.execPath, [SERVER], { cwd, env: { PATH: process.env.PATH, ...env } });
    child.output = '';
    for (const stream of [child.stdout, child.stderr]) {
      stream.setEncoding('utf8').on('data', (text) => { child.output += text; });
    }
    return child;
  }

  async function freePort() {
    const probe = createServer().listen(0);
    await once(probe, 'listening');
    const { port } = probe.address();
    probe.close();
    await once(probe, 'close');
    return port;
  }

  async function assertServes(env, port) {
    const child = run(env);
    try {
      while (!child.output.includes('Đang nghe')) {
        assert.equal(child.exitCode, null, child.output);
        await new Promise((resolve) => setTimeout(resolve, 20));
      }
      assert.match(child.output, new RegExp(`0\\.0\\.0\\.0:${port}`));
      const external = Object.values(networkInterfaces()).flat().find((i) => i.family === 'IPv4' && !i.internal);
      for (const host of ['127.0.0.1', external?.address].filter(Boolean)) {
        assert.equal((await fetch(`http://${host}:${port}/healthz`)).status, 200, host);
      }
    } finally {
      const closed = child.exitCode === null && once(child, 'close');
      child.kill('SIGTERM');
      await closed;
    }
    assert.equal(child.exitCode, 0, 'SIGTERM phải tắt gọn');
  }

  test('không có .env, đủ biến: nghe 0.0.0.0:PORT', { timeout: 20_000 }, async () => {
    const port = await freePort();
    await assertServes({ ...valid, PORT: String(port) }, port);
  });

  test('thiếu biến: thoát mã 1, nêu đủ tên, không lộ giá trị', { timeout: 20_000 }, async () => {
    const child = run({ GOOGLE_CLIENT_SECRET: valid.GOOGLE_CLIENT_SECRET });
    const [code] = await once(child, 'close');
    assert.equal(code, 1);
    for (const name of ['GOOGLE_CLIENT_ID', 'SESSION_SECRET', 'BASE_URL']) assert.match(child.output, new RegExp(name));
    assert.doesNotMatch(child.output, /khoa-bi-mat/);
  });

  test('có .env thì đọc, nhưng biến môi trường được ưu tiên', { timeout: 20_000 }, async () => {
    const port = await freePort();
    const lines = Object.entries({ ...valid, PORT: '1' }).map(([k, v]) => `${k}=${v}`);
    await writeFile(join(cwd, '.env'), lines.join('\n'));
    try {
      await assertServes({ PORT: String(port) }, port);
    } finally {
      await rm(join(cwd, '.env'));
    }
  });
});
