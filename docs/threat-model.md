# Threat model

Tài liệu này mô tả hệ thống ở thời điểm **chạy bằng Docker Compose hoặc Kubernetes local, build, phát hành và thử image trên [staging tạm](staging.md) bằng GitHub Actions**, cùng [hạ tầng AWS](aws.md) và [pipeline triển khai lên đó](deploy-eks.md) mới ở dạng code, **chưa được tạo hay chạy thật**. Cách pipeline chặn lỗi: [security-policy.md](security-policy.md). Quy trình phát hành: [release.md](release.md).

## Cần bảo vệ

- Tài khoản: email, mật khẩu (lưu dạng bcrypt hash), thông tin liên hệ.
- Token đăng nhập và `JWT_SECRET`.
- Đơn hàng, giá và tồn kho.
- Mã nguồn, pipeline và image tạo ra từ pipeline.

## Luồng dữ liệu và ranh giới tin cậy

```mermaid
flowchart LR
  user[Trình duyệt]
  subgraph host[Máy chạy Docker Compose]
    web[web: nginx]
    api[api: Node.js]
    db[(PostgreSQL)]
    migrate[migrate]
  end
  user -- "HTTP, chưa có TLS" --> web
  web -- /api --> api
  api --> db
  migrate --> db
```

Mọi dữ liệu từ trình duyệt đều không đáng tin. Compose chỉ mở cổng web và cổng database trên `127.0.0.1`.

## Mối đe dọa với ứng dụng

| ID | Mối đe dọa | Đang có | Còn lại |
|---|---|---|---|
| A1 | Đoán mật khẩu | bcrypt; mật khẩu từ 12 ký tự; giới hạn số lần đăng nhập sai | Bộ đếm nằm trong bộ nhớ từng bản chạy; không khóa tài khoản |
| A2 | Dò email đã đăng ký | Đăng nhập trả cùng một lỗi và tốn thời gian tương đương | **Đăng ký trả 409** khi email đã tồn tại, nên vẫn dò được (chậm lại bởi giới hạn đăng ký) |
| A3 | Giả mạo hoặc dùng lại token | HS256 cố định; kiểm tra issuer, audience và hạn; vai trò đọc lại từ database ở mỗi request | Không thu hồi được token trước khi hết hạn, trừ khi xóa người dùng |
| A4 | Tự nâng quyền | Schema từ chối trường lạ; vai trò không lấy từ request; route ghi yêu cầu admin | |
| A5 | Xem đơn của người khác | Truy vấn luôn lọc theo người dùng; trả 404 cho đơn của người khác | Id đơn tăng dần, nên ước đoán được số lượng đơn |
| A6 | Sửa giá hoặc tổng tiền | Server tự lấy giá và tính tổng bằng số thập phân | |
| A7 | Bán quá tồn kho | Trừ kho có điều kiện trong một transaction; khóa theo thứ tự cố định | **Admin sửa tồn kho ghi đè giá trị**, có thể làm mất lượng vừa bị đơn hàng trừ |
| A8 | Giữ hết hàng | Mỗi dòng tối đa 10, mỗi đơn tối đa 20 dòng | **Đặt hàng không bị giới hạn tần suất**, chưa có thanh toán, chỉ admin hủy được đơn |
| A9 | Đặt trùng đơn | Web khóa nút khi đang gửi | API không có idempotency key |
| A10 | SQL injection | Prisma dùng tham số; ký tự đại diện trong tìm kiếm được escape | Query viết tay thêm sau này phải được review |
| A11 | Quá tải API | Giới hạn kích thước request; phân trang có trần | Không có giới hạn tần suất chung |
| A12 | Lộ thông tin qua lỗi và log | Lỗi 500 trả thông báo chung; log che `Authorization` và cookie; không log body lỗi | Log có địa chỉ IP và query string; chưa có nơi lưu log lâu dài làm bằng chứng |
| A13 | Nghe lén trên mạng | Cấu hình EKS: HTTPS ở load balancer, TLS 1.2 trở lên, HSTS; API và migration xác minh chứng chỉ database | **Compose và Kubernetes local không có TLS.** Trên EKS, đoạn từ load balancer đến pod là HTTP trong VPC |
| A14 | Chiếm API rồi phá database | Container không phải root, filesystem chỉ đọc, không có capability | **API và migration dùng chung tài khoản database chủ sở hữu** (trong image PostgreSQL là superuser). Cần tách một tài khoản chỉ đọc ghi dữ liệu cho API |
| A15 | Đọc secret từ cấu hình | Không có giá trị mặc định; `.env` bị git và Docker build bỏ qua | Secret truyền bằng biến môi trường, ai điều khiển được Docker đều đọc được |
| A16 | Dữ liệu vào làm API lỗi | Zod kiểm tra kiểu và độ dài; lỗi 500 không lộ chi tiết | **Byte `0x00` trong chuỗi gây lỗi 500**: đã thấy ở `search`, `brand` (ZAP tìm ra) và `firstName` khi đăng ký. Chưa rà hết các trường chữ |

## Mối đe dọa với pipeline

| ID | Mối đe dọa | Đang có | Còn lại |
|---|---|---|---|
| P1 | Đưa code xấu thẳng vào `main` hoặc `dev` | Quy trình Pull Request và các check | **Check chỉ bắt buộc khi `main` và `dev` có branch protection hoặc ruleset yêu cầu check đó.** Đây là cấu hình trên GitHub, không nằm trong repository, nên phải kiểm tra trực tiếp |
| P2 | Action bên thứ ba bị thay mã | Ghim theo commit SHA; `permissions` tối thiểu | Mã tại SHA đó vẫn phải tin cậy; một số action còn tải thêm công cụ khi chạy |
| P3 | Công cụ quét bị cài mã độc | Ghim theo digest; kiểm tra chữ ký Trivy khi nâng cấp; không cấp Docker socket, token hay secret | Container Trivy cần mạng để tải dữ liệu lỗ hổng. Chữ ký không được kiểm tra tự động; Gitleaks không có mạng |
| P4 | Dependency bị cài mã độc | Lockfile và `npm ci`; chờ 7 ngày trước khi nhận bản mới; npm audit và dependency review | Cổng chỉ biết lỗ hổng **đã công bố**. `npm ci` vẫn chạy install script trong CI |
| P5 | PR từ fork lấy secret hoặc quyền ghi | Không dùng `pull_request_target`; không có secret tự khai báo. Quyền ghi package chỉ có ở job `Publish`, chạy khi push tag | Người push được tag là người chạy được job này (P10) |
| P6 | Commit nhầm secret | `.gitignore`; Gitleaks quét toàn bộ lịch sử | CI phát hiện **sau khi** secret đã công khai. Cần bật Secret scanning và Push protection trên GitHub để chặn lúc push |
| P7 | Image nền bị thay đổi | Dockerfile ghim theo digest; quét image | **PostgreSQL chỉ ghim theo tag** và không được quét |
| P8 | Package hệ điều hành không tái lập được | Chữ ký của kho Alpine và nginx.org; phiên bản nginx được ghim | Các bản vá tạm của image web, API và migration phụ thuộc nội dung kho tại lúc build |
| P9 | Cổng luôn xanh vì không quét gì | Gitleaks, npm audit và Trivy fail khi không đọc được dữ liệu; có kiểm tra thử các trường hợp này | CodeQL và dependency review dựa vào hành vi mặc định của GitHub |
| P10 | Phát hành mã chưa được review | Release từ chối tag không nằm trên `main`; job build không có quyền ghi | Người có quyền ghi vẫn có thể gắn tag vào commit đã sửa workflow. Cần ruleset cho tag `v*` và giữ ít người có quyền ghi |
| P11 | Image trong registry bị thay | Ký và chứng thực theo digest; pipeline không ghi đè phiên bản đã có | Ai có quyền ghi package vẫn đổi được tag bằng tay. **Chữ ký chỉ có tác dụng khi bên triển khai xác minh nó**. [Staging](staging.md) xác minh và triển khai theo digest |
| P12 | Lỗi chỉ lộ khi ứng dụng chạy | Staging chạy smoke test và ZAP sau mỗi lần phát hành | Chạy **sau** khi image đã công khai; không tự thu hồi bản lỗi. ZAP chỉ phủ một phần: [giới hạn](staging.md#một-lượt-quét-xanh-không-có-nghĩa-là-an-toàn) |
| P13 | Quét tấn công nhầm hệ thống | Quét tấn công chỉ chạy ở staging, đích ghi cứng. Trên production chỉ quét thụ động, vào load balancer mà cluster báo về, không theo DNS | Người sửa được script thì đổi được đích |

## Mối đe dọa trên Kubernetes local

Cách chạy: [kubernetes-local.md](kubernetes-local.md). Các mối đe dọa với ứng dụng ở trên vẫn áp dụng.

| ID | Mối đe dọa | Đang có | Còn lại |
|---|---|---|---|
| K1 | Thoát khỏi container hoặc leo thang quyền | Non-root, filesystem chỉ đọc, không capability, seccomp; namespace bắt buộc mức `restricted` | Chính sách `restricted` đến từ nhãn của namespace; ai sửa được namespace thì tắt được |
| K2 | Pod bị chiếm rồi tấn công tiếp | NetworkPolicy cho cả chiều vào và ra; API chỉ gọi được database và DNS; pod không có token Kubernetes | Phụ thuộc plugin mạng của cluster. Trên cluster mới phải thử lại việc chặn |
| K3 | Đọc Secret | Secret sinh ngẫu nhiên, không nằm trong git; job migration chỉ nhận `DATABASE_URL` | Secret trong Kubernetes chỉ được mã hóa base64. Ai đọc được Secret của namespace hoặc điều khiển Docker trên máy đều lấy được |
| K4 | Ingress controller bị chiếm | Traefik chạy non-root, filesystem chỉ đọc, tắt dashboard | **Quyền mặc định của chart cho Traefik đọc mọi Secret trong cluster.** Nên giới hạn vào các namespace cần dùng |
| K5 | Chạy image không phải bản đã phát hành | Chart hỗ trợ triển khai theo digest | **Mặc định dùng tag và không xác minh chữ ký**; cluster không chặn image chưa ký |
| K6 | Bản mới lỗi làm gián đoạn | Probe; `maxUnavailable: 0`; migration chạy trước; Helm tự rollback khi được yêu cầu | Rollback không hoàn tác migration |
| K7 | Nghe lén hoặc mất dữ liệu | Cổng chỉ mở trên `127.0.0.1` | Không TLS; database một bản, không sao lưu |

## Mối đe dọa trên AWS

Áp dụng cho cấu hình trong [infra/terraform](../infra/terraform); chi tiết: [aws.md](aws.md). Các mục dưới chưa được kiểm chứng trên tài khoản thật.

| ID | Mối đe dọa | Đang có | Còn lại |
|---|---|---|---|
| C1 | Lộ access key | GitHub dùng OIDC; con người được hướng dẫn dùng thông tin đăng nhập ngắn hạn; không có key trong repository | Quản trị tài khoản (MFA, root) nằm ngoài Terraform |
| C2 | Repository hoặc job khác nhận role deploy | `sub` và `aud` so khớp chính xác, gồm ID số của repository và environment `production` | **Reviewer và giới hạn tag của environment cấu hình trên GitHub.** Chưa có chúng, mọi job khai environment này đều nhận được role |
| C3 | Tấn công API Kubernetes công khai | Chỉ xác thực bằng IAM và access entry; bật log audit | **Endpoint mở cho mọi địa chỉ IP**, một đánh đổi để deploy từ GitHub |
| C4 | Role deploy bị lạm dụng | Chỉ push vào 3 repository ECR; trong cluster chỉ sửa namespace `watch-shop`; không đổi được nhãn bảo mật của namespace | Đọc được Secret của namespace đó, và đẩy được image mới lên ECR; cluster không xác minh chữ ký |
| C5 | Pod bị chiếm lấy quyền AWS | IMDSv2 với hop limit 1; Pod Identity chỉ cho đúng service account; External Secrets đọc đúng 2 secret | Policy của load balancer controller (của dự án đó) rộng hơn mức dự án cần. Pod chạy trên mạng của node không bị hop limit chặn |
| C6 | Controller đọc mọi Secret trong cluster | External Secrets bị giới hạn vào namespace ứng dụng, bỏ cert controller | Phải kiểm tra lại bằng `kubectl auth can-i` sau khi cài và sau mỗi lần nâng chart |
| C7 | Truy cập database trái phép | Subnet không có đường ra internet; security group chỉ nhận từ cluster; mã hóa lúc lưu | Security group cho mọi pod trên node; giới hạn theo pod dựa vào NetworkPolicy |
| C8 | Lộ secret qua Terraform state | Mật khẩu database do RDS giữ; khóa JWT ghi write-only; state mã hóa, có phiên bản, bắt buộc TLS | State vẫn mô tả toàn bộ hạ tầng; ai đọc được bucket đều xem được |
| C9 | Mất tiền ngoài dự kiến | Cảnh báo ngân sách; từ chối tài khoản khác; không dùng hỗ trợ mở rộng; giới hạn số node | **Không có gì tự tắt tài nguyên.** Quên `destroy` là rủi ro lớn nhất |
| C10 | Mất dữ liệu | Backup tự động 1 ngày | `destroy` xóa database vĩnh viễn; một zone |
| C11 | Triển khai bản chưa phát hành hợp lệ | Chỉ chạy trên tag nằm trên `main`; xác minh chữ ký trước khi đăng nhập AWS; chạy theo digest | **Không tự kiểm tra Staging đã xanh**; cluster không chặn image chưa ký |
| C12 | Giả mạo database | CA của RDS đi kèm repository; hai chuỗi kết nối đều kiểm tra chứng chỉ và hostname, CI kiểm tra tham số | CA chỉ có cho `ap-southeast-1`, cập nhật bằng tay |
| C13 | Lộ thông tin qua log của GitHub Actions | Không in Secret hay log của API khi triển khai | Log migration và sự kiện của namespace được in khi lỗi; báo cáo ZAP tải về được |

## Ưu tiên xử lý

1. Bật branch protection hoặc ruleset có check bắt buộc cho `main` và `dev` (P1).
2. Tách tài khoản database cho API (A14).
3. Kiểm chứng HTTPS và TLS đến database trên AWS trước khi dùng dữ liệu thật (A13).
4. Từ chối cập nhật tồn kho đã cũ (A7).
5. Giới hạn đặt hàng và cho phép đơn chưa xử lý tự hết hạn (A8).

## Web giữ token đăng nhập ở đâu

**Quyết định:** chỉ giữ trong bộ nhớ của ứng dụng React. Token không được ghi vào `localStorage`, `sessionStorage` hay cookie.

| Phương án | Token còn sau khi tải lại trang | JavaScript đọc được token đã lưu | Cần thêm |
|---|---|---|---|
| Bộ nhớ (đang dùng) | Không | Không có bản lưu để đọc | Người dùng phải đăng nhập lại |
| `sessionStorage` | Có, trong cùng tab | Có | |
| `localStorage` | Có, kể cả sau khi đóng trình duyệt | Có | |
| Cookie `HttpOnly` | Có | Không | Sửa API và chống CSRF |

**Lý do:** cách này không để lại token trên máy người dùng và không phải sửa API. Đổi lại, tải lại trang hoặc tự gõ địa chỉ vào thanh địa chỉ sẽ làm mất phiên đăng nhập. Với dự án học tập, bất tiện này chấp nhận được. Nếu cần giữ phiên, hướng nên xem xét là cookie `HttpOnly`, `Secure`, `SameSite` kèm chống CSRF.

### Rủi ro còn lại: XSS

Giữ token trong bộ nhớ **không chống được XSS**. Mã độc chạy được trong trang vẫn có thể:

- gọi API với tư cách người đang đăng nhập, ví dụ đặt hàng;
- thay hàm `fetch` để đọc token ở request tiếp theo;
- đọc mật khẩu khi người dùng gõ vào form đăng nhập.

Cookie `HttpOnly` chặn được việc lấy token ra ngoài, nhưng cũng không ngăn được mã độc gọi API từ chính trang đó. Vì vậy mục tiêu chính là không để XSS xảy ra.

Biện pháp đang có:

- React tự escape nội dung hiển thị.
- ESLint chặn thuộc tính JSX `dangerouslySetInnerHTML`. Luật này **không** bắt được thuộc tính truyền qua spread hoặc việc gán `innerHTML` trực tiếp, nên vẫn cần review code.
- API chỉ nhận `imageUrl` dùng `https`.
- Mã sản phẩm lấy từ địa chỉ trang chỉ được gồm chữ số trước khi ghép vào đường dẫn API.
- Token có hạn dùng (mặc định 1 giờ). Khi API trả `401`, web xóa phiên.
- Image web gửi **Content-Security-Policy** ([security-headers.conf](../apps/web/nginx/security-headers.conf)): chỉ chạy script và gọi request đến chính trang web, không cho script viết trực tiếp trong HTML. Ảnh sản phẩm được tải từ mọi địa chỉ `https`, nên mã độc vẫn có thể gửi dữ liệu ra ngoài qua địa chỉ ảnh. CSP này chỉ có khi web chạy bằng nginx, không có ở `npm run dev`.

Chưa có: **thu hồi token phía server** (đăng xuất chỉ xóa token ở trình duyệt) và **HTTPS**. Khi triển khai mà không có HTTPS, mật khẩu và token đi qua mạng ở dạng đọc được, nên chỉ được dùng tài khoản thử nghiệm.
