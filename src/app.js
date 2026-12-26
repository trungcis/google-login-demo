import { fileURLToPath } from 'node:url';
import express from 'express';
import session from 'express-session';
import helmet from 'helmet';
import { CALLBACK_PATH, EmailNotVerifiedError, ProviderUnavailableError, createOidc } from './oidc.js';
import { homePage, messagePage, privacyPage, profilePage, termsPage } from './views.js';

const PUBLIC_DIR = fileURLToPath(new URL('../public', import.meta.url));
const MINUTE = 60 * 1000;
// Các thời hạn này được công bố ở /privacy.
export const PENDING_LOGIN_AGE = 10 * MINUTE;
export const SESSION_AGE = 8 * 60 * MINUTE;
export const SWEEP_INTERVAL = 10 * MINUTE;

const regenerate = (req) =>
  new Promise((resolve, reject) => req.session.regenerate((error) => (error ? reject(error) : resolve())));
const save = (req) =>
  new Promise((resolve, reject) => req.session.save((error) => (error ? reject(error) : resolve())));
const destroy = (req) =>
  new Promise((resolve, reject) => req.session.destroy((error) => (error ? reject(error) : resolve())));

function describeFailure(error) {
  if (error instanceof ProviderUnavailableError) {
    return [503, 'Chưa kết nối được với Google', 'Vui lòng thử lại sau ít phút.'];
  }
  if (error instanceof EmailNotVerifiedError) {
    return [
      403,
      'Email chưa được xác minh',
      'Google chưa xác minh email của tài khoản này. Hãy xác minh email rồi thử lại, hoặc dùng tài khoản khác.',
    ];
  }
  if (error.error === 'access_denied') {
    return [400, 'Bạn đã hủy đăng nhập', 'Bạn chưa cho phép ứng dụng dùng tài khoản Google.'];
  }
  return [400, 'Đăng nhập không thành công', 'Phiên đăng nhập không hợp lệ hoặc đã hết hạn. Vui lòng thử lại.'];
}

export function createApp(config, { testIssuer, logError = console.error, store = new session.MemoryStore() } = {}) {
  const app = express();
  const oidc = createOidc(config, { testIssuer });
  const cookieName = config.isHttps ? '__Host-sid' : 'sid';
  const cookieOptions = { path: '/', httpOnly: true, sameSite: 'lax', secure: config.isHttps };

  // Chỉ ghi loại lỗi: URL callback và nội dung token không được vào log.
  const log = (error) => {
    const root = error.cause instanceof Error ? error.cause : undefined;
    const parts = [error.name, error.code, error.error, root?.name, root?.code];
    logError('Lỗi:', parts.filter(Boolean).join(' / '));
  };

  if (config.isHttps) app.set('trust proxy', 1); // Render kết thúc HTTPS ở proxy
  app.use(
    helmet({
      contentSecurityPolicy: {
        useDefaults: false,
        directives: {
          defaultSrc: ["'none'"],
          styleSrc: ["'self'"],
          formAction: ["'self'"],
          baseUri: ["'none'"],
          frameAncestors: ["'none'"],
        },
      },
    }),
  );

  app.get('/healthz', (req, res) => res.type('text').send('ok'));
  app.use(express.static(PUBLIC_DIR));

  // Đặt trước session: hai trang này không đọc phiên và không tạo cookie.
  const privacyHtml = privacyPage({
    sessionHours: SESSION_AGE / (60 * MINUTE),
    sweepMinutes: SWEEP_INTERVAL / MINUTE,
    pendingLoginMinutes: PENDING_LOGIN_AGE / MINUTE,
  });
  app.get('/privacy', (req, res) => res.send(privacyHtml));
  app.get('/terms', (req, res) => res.send(termsPage()));

  // MemoryStore chỉ xóa phiên hết hạn khi được đọc, nên quét định kỳ.
  setInterval(() => store.all(() => {}), SWEEP_INTERVAL).unref();

  app.use((req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });
  app.use(
    session({
      store,
      name: cookieName,
      secret: config.sessionSecret,
      resave: false,
      saveUninitialized: false,
      cookie: { ...cookieOptions, maxAge: SESSION_AGE },
    }),
  );

  app.get('/', (req, res) => {
    if (req.session.user) return res.redirect('/profile');
    res.send(homePage());
  });

  app.get('/auth/google', async (req, res) => {
    if (req.session.user) return res.redirect('/profile');
    try {
      const { url, checks } = await oidc.startLogin();
      req.session.login = { ...checks, expiresAt: Date.now() + PENDING_LOGIN_AGE };
      req.session.cookie.maxAge = PENDING_LOGIN_AGE;
      await save(req);
      res.redirect(url);
    } catch (error) {
      sendFailure(res, error);
    }
  });

  app.get(CALLBACK_PATH, async (req, res) => {
    const { login } = req.session;
    if (!login || login.expiresAt < Date.now()) {
      return sendFailure(res, Object.assign(new Error(), { name: 'NoPendingLogin' }));
    }
    try {
      // Xóa trước khi dùng: mỗi lần đăng nhập chỉ có một lượt callback.
      delete req.session.login;
      await save(req);

      const search = new URL(req.originalUrl, config.baseUrl).search;
      const user = await oidc.finishLogin(search, login);

      await regenerate(req); // đổi session ID, chống session fixation
      req.session.user = user;
      await save(req);
      res.redirect('/profile');
    } catch (error) {
      sendFailure(res, error);
    }
  });

  app.get('/profile', (req, res) => {
    if (!req.session.user) return res.redirect('/');
    res.send(profilePage(req.session.user));
  });

  app.post('/logout', async (req, res) => {
    await destroy(req);
    res.clearCookie(cookieName, cookieOptions);
    res.redirect(303, '/');
  });

  app.use((req, res) => {
    res.status(404).send(messagePage('Không tìm thấy trang', 'Địa chỉ này không tồn tại.'));
  });

  app.use((error, req, res, next) => {
    log(error);
    if (res.headersSent) return next(error);
    res.status(500).send(messagePage('Đã có lỗi xảy ra', 'Vui lòng thử lại sau.'));
  });

  function sendFailure(res, error) {
    log(error);
    const [status, title, message] = describeFailure(error);
    res.status(status).send(messagePage(title, message));
  }

  return app;
}
