const ENTITIES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const escapeHtml = (value) => String(value).replace(/[&<>"']/g, (char) => ENTITIES[char]);

const GOOGLE_LOGO = `<svg viewBox="0 0 48 48" width="20" height="20" aria-hidden="true">
<path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"/>
<path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"/>
<path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"/>
<path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"/>
</svg>`;

const APP_NAME = 'Login Demo';
const CONTACT_EMAIL = 'trungcis@gmail.com';
const LAST_UPDATED = '26/12/2026';
const CONTACT_LINK = `<a href="mailto:${CONTACT_EMAIL}">${CONTACT_EMAIL}</a>`;

function page(title, body, { className = 'card' } = {}) {
  const fullTitle = title === APP_NAME ? title : `${title} - ${APP_NAME}`;
  return `<!doctype html>
<html lang="vi">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(fullTitle)}</title>
<link rel="stylesheet" href="/style.css">
</head>
<body>
<main class="${className}">
${body}
</main>
<footer>
<a href="/">Trang chủ</a>
<a href="/privacy">Quyền riêng tư</a>
<a href="/terms">Điều khoản</a>
</footer>
</body>
</html>`;
}

export function homePage() {
  return page(
    APP_NAME,
    `<h1>${APP_NAME}</h1>
<p>Ứng dụng minh họa cách đăng nhập bằng tài khoản Google. Sau khi đăng nhập, bạn sẽ thấy tên và email của mình ở trang cá nhân.</p>
<a class="button button-google" href="/auth/google">${GOOGLE_LOGO}<span>Đăng nhập bằng Google</span></a>
<p class="note">Xem <a href="/privacy">chính sách quyền riêng tư</a> và <a href="/terms">điều khoản sử dụng</a>.</p>`,
  );
}

// Nội dung phải khớp với src/oidc.js và src/app.js. Đổi dữ liệu nhận, nơi lưu
// hoặc thời gian lưu thì sửa trang này và LAST_UPDATED.
export function privacyPage({ sessionHours, sweepMinutes, pendingLoginMinutes }) {
  return page(
    'Chính sách quyền riêng tư',
    `<h1>Chính sách quyền riêng tư</h1>
<p class="note">Cập nhật lần cuối: ${LAST_UPDATED}</p>

<h2>Dữ liệu nhận từ Google</h2>
<p>Khi bạn đăng nhập, ${APP_NAME} xin Google quyền <code>openid</code>, <code>email</code> và <code>profile</code>. Ứng dụng sử dụng:</p>
<ul>
<li>mã định danh tài khoản Google</li>
<li>tên</li>
<li>địa chỉ email</li>
<li>trạng thái cho biết email đã được Google xác minh hay chưa</li>
</ul>
<p>Google có thể gửi kèm thông tin hồ sơ cơ bản khác, như ảnh đại diện, và mã truy cập. Ứng dụng không sử dụng và không lưu những dữ liệu này. Ứng dụng không nhận được mật khẩu Google của bạn.</p>

<h2>Mục đích sử dụng</h2>
<ul>
<li>Xác thực bạn và duy trì phiên đăng nhập.</li>
<li>Chỉ cho phép tài khoản có email đã được xác minh.</li>
<li>Hiển thị tên và email của bạn ở trang cá nhân.</li>
</ul>
<p>Ứng dụng không dùng dữ liệu để quảng cáo, phân tích hành vi hay gửi email cho bạn.</p>

<h2>Nơi lưu trữ</h2>
<p>Mã định danh, tên và email được giữ trong bộ nhớ tạm của máy chủ, chạy trên dịch vụ Render. Ứng dụng không có cơ sở dữ liệu.</p>
<p>Trình duyệt của bạn giữ một cookie cần thiết cho phiên đăng nhập. Cookie này chỉ chứa mã phiên, không chứa tên hay email. Ứng dụng không dùng cookie theo dõi.</p>

<h2>Thời gian lưu</h2>
<ul>
<li>Khi bạn đăng xuất, dữ liệu phiên bị xóa ngay.</li>
<li>Cookie hết hạn ${sessionHours} giờ sau khi đăng nhập.</li>
<li>Nếu bạn không đăng xuất, máy chủ xóa dữ liệu phiên chậm nhất khoảng ${sessionHours} giờ ${sweepMinutes} phút sau lần truy cập cuối.</li>
<li>Khi máy chủ khởi động lại, toàn bộ dữ liệu phiên bị mất.</li>
<li>Các mã bảo mật tạm thời, tạo ra khi bạn bấm đăng nhập, chỉ dùng được trong ${pendingLoginMinutes} phút.</li>
</ul>

<h2>Nhật ký</h2>
<p>Khi có lỗi, ứng dụng chỉ ghi loại lỗi, không ghi tên, email hay mã đăng nhập. Render có thể tự ghi dữ liệu kỹ thuật, như địa chỉ IP, theo chính sách của họ.</p>

<h2>Chia sẻ dữ liệu</h2>
<p>Ứng dụng không bán và không chia sẻ dữ liệu của bạn cho bên thứ ba. Hai dịch vụ tham gia vào hoạt động của ứng dụng là Google, xử lý việc đăng nhập (<a href="https://policies.google.com/privacy">chính sách của Google</a>), và Render, vận hành máy chủ (<a href="https://render.com/privacy">chính sách của Render</a>).</p>

<h2>Quyền của bạn</h2>
<ul>
<li>Đăng xuất để xóa dữ liệu phiên.</li>
<li>Thu hồi quyền của ứng dụng tại <a href="https://myaccount.google.com/connections">trang quản lý kết nối của Google</a>.</li>
<li>Gửi câu hỏi hoặc yêu cầu về dữ liệu tới ${CONTACT_LINK}.</li>
</ul>`,
    { className: 'card document' },
  );
}

export function termsPage() {
  return page(
    'Điều khoản sử dụng',
    `<h1>Điều khoản sử dụng</h1>
<p class="note">Cập nhật lần cuối: ${LAST_UPDATED}</p>
<p>Khi sử dụng ${APP_NAME}, bạn đồng ý với các điều khoản dưới đây.</p>

<h2>Dịch vụ</h2>
<p>${APP_NAME} là ứng dụng minh họa miễn phí, cho phép đăng nhập bằng Google và xem tên, email của chính bạn.</p>

<h2>Tài khoản</h2>
<p>Bạn cần tài khoản Google có email đã được xác minh, và chỉ đăng nhập bằng tài khoản mà bạn có quyền sử dụng.</p>

<h2>Sử dụng đúng mục đích</h2>
<p>Không tấn công, làm gián đoạn ứng dụng, hoặc tìm cách truy cập dữ liệu của người khác.</p>

<h2>Giới hạn</h2>
<p>Ứng dụng được cung cấp nguyên trạng, không có cam kết bảo đảm. Ứng dụng có thể gián đoạn, thay đổi hoặc ngừng hoạt động mà không báo trước.</p>

<h2>Quyền riêng tư</h2>
<p>Cách ứng dụng xử lý dữ liệu được mô tả trong <a href="/privacy">chính sách quyền riêng tư</a>.</p>

<h2>Thay đổi và liên hệ</h2>
<p>Điều khoản có thay đổi thì được cập nhật tại trang này. Mọi câu hỏi xin gửi tới ${CONTACT_LINK}.</p>`,
    { className: 'card document' },
  );
}

export function profilePage({ name, email }) {
  return page(
    'Trang cá nhân',
    `<h1>Trang cá nhân</h1>
<dl>
<dt>Tên</dt><dd>${escapeHtml(name)}</dd>
<dt>Email</dt><dd>${escapeHtml(email)}</dd>
</dl>
<form method="post" action="/logout"><button class="button" type="submit">Đăng xuất</button></form>`,
  );
}

export function messagePage(title, message) {
  return page(
    title,
    `<h1>${escapeHtml(title)}</h1>
<p>${escapeHtml(message)}</p>
<a class="button" href="/">Về trang chủ</a>`,
  );
}
