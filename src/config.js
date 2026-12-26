const MIN_SECRET_LENGTH = 32;
const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1']);

export class ConfigError extends Error {
  constructor(problems) {
    super(
      [
        'Cấu hình chưa đúng, ứng dụng không thể khởi động:',
        ...problems.map((problem) => `  - ${problem}`),
        'Hãy đặt các biến này trong môi trường (Render: mục Environment) hoặc trong tệp .env.',
      ].join('\n'),
    );
    this.name = 'ConfigError';
  }
}

function checkBaseUrl(value) {
  let url;
  try {
    url = new URL(value);
  } catch {
    return { problem: 'BASE_URL không phải là địa chỉ hợp lệ (ví dụ: https://ten-app.onrender.com)' };
  }
  const isLocalHttp = url.protocol === 'http:' && LOCAL_HOSTS.has(url.hostname);
  if (url.protocol !== 'https:' && !isLocalHttp) {
    return { problem: 'BASE_URL phải bắt đầu bằng https:// (chỉ localhost được dùng http://)' };
  }
  if (url.pathname !== '/' || url.search || url.hash || url.username || url.password) {
    return { problem: 'BASE_URL chỉ gồm giao thức và tên miền, không kèm đường dẫn' };
  }
  return { origin: url.origin };
}

// Báo tất cả lỗi trong một lần và không bao giờ in giá trị của biến.
export function loadConfig(env) {
  const problems = [];
  const read = (name) => {
    const value = env[name]?.trim();
    if (!value) problems.push(`Thiếu biến môi trường ${name}`);
    return value;
  };

  const clientId = read('GOOGLE_CLIENT_ID');
  const clientSecret = read('GOOGLE_CLIENT_SECRET');
  const sessionSecret = read('SESSION_SECRET');
  const rawBaseUrl = read('BASE_URL');

  if (sessionSecret && sessionSecret.length < MIN_SECRET_LENGTH) {
    problems.push(`SESSION_SECRET quá ngắn, cần tối thiểu ${MIN_SECRET_LENGTH} ký tự`);
  }

  let baseUrl;
  if (rawBaseUrl) {
    const { problem, origin } = checkBaseUrl(rawBaseUrl);
    if (problem) problems.push(problem);
    baseUrl = origin;
  }

  const rawPort = env.PORT?.trim() || '3000';
  const port = Number(rawPort);
  if (!/^\d+$/.test(rawPort) || port < 1 || port > 65535) {
    problems.push('PORT phải là số nguyên từ 1 đến 65535');
  }

  if (problems.length > 0) throw new ConfigError(problems);

  return {
    clientId,
    clientSecret,
    sessionSecret,
    baseUrl,
    port,
    isHttps: baseUrl.startsWith('https:'),
  };
}
