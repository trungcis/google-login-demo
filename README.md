# google-login-demo

Web app Node.js + Express đăng nhập bằng Google qua OpenID Connect (state, nonce, PKCE). Có trang chủ, trang cá nhân, nút đăng xuất, chính sách quyền riêng tư (`/privacy`) và điều khoản (`/terms`). Chỉ chấp nhận email đã được Google xác minh.

## 1. Tạo khóa Google

1. Mở [Google Cloud Console](https://console.cloud.google.com/), tạo hoặc chọn một project.
2. Vào **Google Auth Platform**, điền tên ứng dụng và email hỗ trợ. Nếu ứng dụng ở chế độ **Testing**, thêm email của bạn vào **Audience > Test users**.
3. Vào **Clients > Create client**, chọn loại **Web application**.
4. Ở **Authorized redirect URIs**, thêm (phải khớp từng ký tự):
   - `http://localhost:3000/auth/google/callback`
   - `https://TEN-APP.onrender.com/auth/google/callback`
5. Lưu lại Client ID và Client secret.
6. Khi đã có địa chỉ Render, vào **Branding** và khai báo:
   - Trang chủ: `https://TEN-APP.onrender.com/`
   - Chính sách quyền riêng tư: `https://TEN-APP.onrender.com/privacy`
   - Điều khoản: `https://TEN-APP.onrender.com/terms`

## 2. Biến môi trường

| Biến | Bắt buộc | Ý nghĩa |
|---|---|---|
| `GOOGLE_CLIENT_ID` | Có | Client ID ở bước 1 |
| `GOOGLE_CLIENT_SECRET` | Có | Client secret ở bước 1 |
| `SESSION_SECRET` | Có | Chuỗi ngẫu nhiên, tối thiểu 32 ký tự |
| `BASE_URL` | Có | Địa chỉ gốc, ví dụ `https://TEN-APP.onrender.com`. Phải là https, trừ localhost |
| `PORT` | Không | Mặc định 3000. Render tự cấp |

Tạo `SESSION_SECRET`:

```sh
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

Thiếu hoặc sai biến nào, ứng dụng dừng ngay và nêu tên biến đó.

## 3. Chạy trên máy

Cần Node.js 22.

```sh
npm ci
cp .env.example .env   # rồi điền giá trị
npm start
```

Mở <http://localhost:3000>. Tệp `.env` là tùy chọn: có thể đặt thẳng biến môi trường. Tệp này đã nằm trong `.gitignore`, đừng commit.

## 4. Triển khai trên Render

Tạo **Web Service** từ repo này:

- Build command: `npm ci`
- Start command: `npm start`
- Health check path: `/healthz`
- Environment: bốn biến bắt buộc ở trên, với `BASE_URL` là địa chỉ `https://` của service

Đổi tên miền thì cập nhật cả `BASE_URL` lẫn redirect URI trên Google.

## 5. Test

```sh
npm test
```

Test dùng Google giả lập (`test/mock-google.js`), không cần mạng hay khóa thật. Ứng dụng chạy thật luôn kết nối tới Google thật.

## Giữ chính sách đúng với code

`/privacy` mô tả đúng dữ liệu app nhận và lưu. Khi đổi scope, dữ liệu trong phiên, thời hạn hay nơi lưu, hãy sửa `privacyPage` trong `src/views.js`. `test/pages.test.js` sẽ báo lỗi nếu scope hoặc các trường được lưu thay đổi.

## Giới hạn

- Phiên đăng nhập lưu trong bộ nhớ: người dùng phải đăng nhập lại khi service khởi động lại, deploy hoặc ngủ. Chỉ chạy một instance. Muốn hơn thì cần kho phiên như Redis.
- Đăng xuất chỉ thoát khỏi ứng dụng này, không thoát tài khoản Google.
