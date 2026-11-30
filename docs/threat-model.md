# Threat model

> Tài liệu này hiện chỉ ghi quyết định về cách web giữ token. Threat model đầy đủ được bổ sung ở giai đoạn 9.

## Web giữ token đăng nhập ở đâu

**Quyết định:** chỉ giữ trong bộ nhớ của ứng dụng React. Token không được ghi vào `localStorage`, `sessionStorage` hay cookie.

| Phương án | Token còn sau khi tải lại trang | JavaScript đọc được token đã lưu | Cần thêm |
|---|---|---|---|
| Bộ nhớ (đang dùng) | Không | Không có bản lưu để đọc | Người dùng phải đăng nhập lại |
| `sessionStorage` | Có, trong cùng tab | Có | |
| `localStorage` | Có, kể cả sau khi đóng trình duyệt | Có | |
| Cookie `HttpOnly` | Có | Không | Sửa API và chống CSRF |

**Lý do:** cách này không để lại token trên máy người dùng và không phải sửa API. Đổi lại, tải lại trang hoặc tự gõ địa chỉ vào thanh địa chỉ sẽ làm mất phiên đăng nhập. Với dự án học tập, bất tiện này chấp nhận được. Nếu cần giữ phiên, hướng nên xem xét là cookie `HttpOnly`, `Secure`, `SameSite` kèm chống CSRF.

## Rủi ro còn lại: XSS

Giữ token trong bộ nhớ **không chống được XSS**. Mã độc chạy được trong trang vẫn có thể:

- gọi API với tư cách người đang đăng nhập, ví dụ đặt hàng;
- thay hàm `fetch` để đọc token ở request tiếp theo;
- đọc mật khẩu khi người dùng gõ vào form đăng nhập.

Cookie `HttpOnly` chặn được việc lấy token ra ngoài, nhưng cũng không ngăn được mã độc gọi API từ chính trang đó. Vì vậy mục tiêu chính là không để XSS xảy ra.

### Biện pháp đang có

- React tự escape nội dung hiển thị.
- ESLint chặn thuộc tính JSX `dangerouslySetInnerHTML`. Luật này **không** bắt được thuộc tính truyền qua spread hoặc việc gán `innerHTML` trực tiếp, nên vẫn cần review code.
- API chỉ nhận `imageUrl` dùng `https`.
- Mã sản phẩm lấy từ địa chỉ trang chỉ được gồm chữ số trước khi ghép vào đường dẫn API.
- Token có hạn dùng (mặc định 1 giờ). Khi API trả `401`, web xóa phiên.
- Image web gửi **Content-Security-Policy** ([security-headers.conf](../apps/web/nginx/security-headers.conf)): chỉ chạy script và gọi request đến chính trang web, không cho script viết trực tiếp trong HTML. Ảnh sản phẩm được tải từ mọi địa chỉ `https`, nên mã độc vẫn có thể gửi dữ liệu ra ngoài qua địa chỉ ảnh. CSP này chỉ có khi web chạy bằng nginx, không có ở `npm run dev`.

### Chưa có

- **Thu hồi token phía server.** Đăng xuất chỉ xóa token ở trình duyệt; token đã bị lấy vẫn dùng được đến khi hết hạn.
- **HTTPS** chưa được cấu hình. Khi triển khai mà không có HTTPS, mật khẩu và token đi qua mạng ở dạng đọc được, nên chỉ được dùng tài khoản thử nghiệm.
