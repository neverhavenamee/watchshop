# Staging tạm

Workflow [staging.yml](../.github/workflows/staging.yml) lấy một bản **đã phát hành**, tạo cluster kind mới ngay trên runner của GitHub và triển khai vào đó. Cluster biến mất cùng runner khi job kết thúc, nên không tốn phí và không có gì để dọn.

## Khi nào chạy

- Tự động sau mỗi lần workflow **Release** thành công.
- Chạy tay cho một phiên bản đã phát hành: tab **Actions → Staging → Run workflow**, nhập phiên bản không có chữ `v`, ví dụ `0.1.0-rc.1`.

Cả hai cách chỉ có sau khi file workflow nằm trên `main`, nên một Pull Request sửa workflow này **không được chạy thử** trên GitHub. Sau khi merge, hãy chạy tay một lần.

Workflow, Helm chart, manifest và script luôn lấy từ `main`; chỉ image lấy từ bản phát hành. Vì vậy staging trả lời câu hỏi "image này chạy được với cấu hình triển khai **hiện tại** không".

## Các bước

| Bước | Nội dung | Dừng khi |
|---|---|---|
| Verify the release | [verify-release.sh](../.github/scripts/verify-release.sh): đọc digest của ba image, kiểm tra chữ ký, provenance và SBOM | Một image thiếu hoặc sai bất kỳ thứ gì |
| Deploy by digest | [staging-deploy.sh](../.github/scripts/staging-deploy.sh): tạo cluster, cài Traefik, PostgreSQL, chart và dữ liệu mẫu | Rollout lỗi, hoặc pod không chạy đúng digest đã xác minh |
| Smoke test | [smoke-test.mjs](../.github/scripts/smoke-test.mjs): gọi shop qua ingress như một người dùng | Bất kỳ phép kiểm tra nào sai |
| ZAP baseline và ZAP API | [zap-scan.sh](../.github/scripts/zap-scan.sh): quét ứng dụng đang chạy | Có cảnh báo High, hoặc lượt quét không thật sự quét được |

Staging triển khai giống [Kubernetes local](kubernetes-local.md), chỉ khác một cấu hình: giới hạn đăng ký và đăng nhập được nâng từ 10 lên 1000. Với giới hạn thường, ZAP chủ yếu nhận `429` ở hai route này và không thử được gì. Vì vậy staging **không** kiểm tra giới hạn đó; việc này do test của API đảm nhận.

Bước xác minh chỉ chấp nhận chữ ký do `release.yml` tạo ra, cho đúng tag và đúng commit mà tag đang trỏ tới. Digest được đọc **một lần**: thứ được xác minh cũng là thứ được triển khai, kể cả khi tag bị đổi sau đó.

## Smoke test

Smoke test trả lời "bản vừa triển khai có dùng được không", không thay cho bộ test của API. Nó kiểm tra: trang web và Content-Security-Policy; danh sách sản phẩm có hàng; đăng ký, đăng nhập và sai mật khẩu; đặt một đơn, đúng giá của server và tồn kho giảm một; và vài lớp chặn quan trọng (không token thì `401`, khách không sửa được sản phẩm, không tự đăng ký làm admin, không đọc được đơn của người khác, phản hồi không chứa hash mật khẩu).

Chỉ bước **chờ route sẵn sàng** được thử lại, vì ngay sau khi cài, Traefik có thể trả `503` trong vài giây. Bước này cần nhiều lần thành công liên tiếp. Các phép kiểm tra sau đó chỉ chạy **một lần**: thử lại chúng sẽ che mất lỗi chập chờn.

Smoke test tạo tài khoản và đơn hàng thật, nên chỉ chạy trên môi trường dùng rồi bỏ. Giới hạn đăng ký mặc định là 10 lần mỗi 15 phút trên mỗi pod API, mỗi lượt dùng 3 lần, nên chạy lặp nhiều lần có thể bị `429`.

## ZAP (DAST)

Các công cụ trước đây đọc mã, thư viện, image và file cấu hình. [ZAP](https://www.zaproxy.org/) thì gửi request đến **ứng dụng đang chạy** rồi xét câu trả lời.

| Lượt quét | Làm gì | Có tấn công không |
|---|---|---|
| Baseline | Dò các trang web và xét phản hồi | Không, chỉ quan sát |
| API | Đọc [openapi.yaml](../apps/api/openapi.yaml) và thử payload tấn công vào mọi route, kèm token của một khách hàng tạo riêng | **Có**, và làm thay đổi dữ liệu |

> **Chỉ quét hệ thống của mình.** Quét tấn công hệ thống của người khác khi chưa được phép là trái pháp luật. Địa chỉ đích được ghi cứng trong script, là cluster staging, và không truyền từ ngoài vào được.

**Đọc kết quả:** mở lần chạy workflow, tải artifact **zap-reports** (giữ 14 ngày) và mở file `.html`. Log của bước quét liệt kê mọi cảnh báo. Ai đọc được repository cũng tải được artifact này.

**Cổng** ([zap-gate.mjs](../.github/scripts/zap-gate.mjs)) chỉ chặn mức **High**. Medium được đánh dấu cảnh báo. Mã thoát của ZAP không được dùng để quyết định mức độ. Ngoại lệ: [security-policy.md](security-policy.md#ngoại-lệ). Script cũng fail khi:

- ZAP kết thúc với lỗi, hoặc không tạo được báo cáo cho đúng địa chỉ đích;
- baseline tìm được dưới 3 URL;
- API scan import được ít URL hơn số thao tác trong `openapi.yaml`;
- log của API không có request nào của lượt quét **vượt qua đăng nhập**. Đã thử: khi token sai, bản thân ZAP vẫn báo thành công.

**ZAP chạy với `-silent`.** Mặc định, script của ZAP tải add-on mới nhất lúc chạy; khi đó ghim digest không còn cố định được thứ sẽ chạy. Luật quét mới chỉ đến khi Dependabot nâng image.

### Một lượt quét xanh không có nghĩa là an toàn

- Web là ứng dụng một trang. Baseline không chạy trình duyệt nên chỉ thấy vài URL (trang, script, style), không đi qua các màn hình.
- API scan dùng token **khách hàng**. Route chỉ dành cho admin mới được thử đến lớp chặn `403`; phần xử lý bên trong chưa được thử.
- ZAP tự sinh dữ liệu từ OpenAPI, nên phần lớn request đặt hàng bị từ chối ở bước kiểm tra dữ liệu.
- Giới hạn 1000 là mức cao nhất API chấp nhận, tính riêng trên mỗi pod. Trong lượt quét đã đo với `0.1.0-rc.1`, mỗi pod nhận khoảng 460 request đăng ký, nên không request nào bị `429`. Số request có thể đổi theo image ZAP và `openapi.yaml`; phần vượt giới hạn sẽ bị `429` và không đến được bước xử lý.
- ZAP không hiểu luật nghiệp vụ. Ví dụ đọc đơn của người khác được smoke test kiểm tra, không phải ZAP.

### Đã tìm thấy

Lượt quét với `0.1.0-rc.1` phát hiện `GET /api/products` trả **500** khi `search` hoặc `brand` là `%00`. Kiểm tra tay thêm: `firstName` chứa byte đó khi đăng ký cũng vậy. PostgreSQL không nhận byte `0x00` trong chuỗi, còn API chưa từ chối nó, trong khi lẽ ra phải trả `400`. Phản hồi không lộ chi tiết lỗi. ZAP xếp mức Low nên cổng không chặn. **Chưa sửa.**

## Chạy trên máy

Cần Docker, kind, kubectl và Helm 4 như trong [kubernetes-local.md](kubernetes-local.md). Chạy trong Git Bash. Cluster tên `watchshop-staging`, tách khỏi cluster học tập, nhưng dùng chung cổng `8088`, nên phải `docker stop watchshop-control-plane` trước nếu cluster kia đang chạy.

```bash
verified="$(cygpath -m /tmp)/watch-shop-verified"
MSYS_NO_PATHCONV=1 bash .github/scripts/verify-release.sh 0.1.0-rc.1 "$verified"
bash .github/scripts/staging-deploy.sh "$verified"
node .github/scripts/smoke-test.mjs http://127.0.0.1:8088

reports="$(cygpath -m /tmp)/watch-shop-zap"
MSYS_NO_PATHCONV=1 bash .github/scripts/zap-scan.sh baseline "$reports"
MSYS_NO_PATHCONV=1 bash .github/scripts/zap-scan.sh api "$reports"
```

Image ZAP khoảng 1 GB. `staging-deploy.sh` chuyển `kubectl` sang cluster staging. Xóa khi xong:

```bash
kind delete cluster --name watchshop-staging
```

Sau đó kiểm tra `kubectl config current-context` trước khi chạy lệnh khác.

## Cập nhật công cụ

[install-tools.sh](../.github/scripts/install-tools.sh) ghim phiên bản và SHA-256 của kind, kubectl và Helm. **Dependabot không theo dõi** các số này, cũng như phiên bản chart Traefik trong `staging-deploy.sh`. Khi nâng cấp, sửa cùng lúc với [kubernetes-local.md](kubernetes-local.md), [cluster.yaml](../deploy/kind/cluster.yaml), image Helm trong [.github/tools](../.github/tools) và phiên bản Kubernetes trong [chart-check.sh](../.github/scripts/chart-check.sh).

## Giới hạn

- Staging chỉ kiểm tra **sau khi** image đã được phát hành. Nó không ngăn được việc phát hành, và không tự thu hồi bản bị lỗi. Staging đỏ nghĩa là **không triển khai bản đó**.
- Cluster chỉ có HTTP, một node và database trống. Lỗi do dữ liệu thật, tải cao hoặc hạ tầng cloud không lộ ra ở đây.
- Migration chỉ được thử trên database trống, không thử nâng cấp từ dữ liệu của phiên bản trước.
