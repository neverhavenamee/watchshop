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

Bước xác minh chỉ chấp nhận chữ ký do `release.yml` tạo ra, cho đúng tag và đúng commit mà tag đang trỏ tới. Digest được đọc **một lần**: thứ được xác minh cũng là thứ được triển khai, kể cả khi tag bị đổi sau đó.

## Smoke test

Smoke test trả lời "bản vừa triển khai có dùng được không", không thay cho bộ test của API. Nó kiểm tra: trang web và Content-Security-Policy; danh sách sản phẩm có hàng; đăng ký, đăng nhập và sai mật khẩu; đặt một đơn, đúng giá của server và tồn kho giảm một; và vài lớp chặn quan trọng (không token thì `401`, khách không sửa được sản phẩm, không tự đăng ký làm admin, không đọc được đơn của người khác, phản hồi không chứa hash mật khẩu).

Chỉ bước **chờ route sẵn sàng** được thử lại, vì ngay sau khi cài, Traefik có thể trả `503` trong vài giây. Bước này cần nhiều lần thành công liên tiếp. Các phép kiểm tra sau đó chỉ chạy **một lần**: thử lại chúng sẽ che mất lỗi chập chờn.

Smoke test tạo tài khoản và đơn hàng thật, nên chỉ chạy trên môi trường dùng rồi bỏ. Giới hạn đăng ký mặc định là 10 lần mỗi 15 phút trên mỗi pod API, mỗi lượt dùng 3 lần, nên chạy lặp nhiều lần có thể bị `429`.

## Chạy trên máy

Cần Docker, kind, kubectl và Helm 4 như trong [kubernetes-local.md](kubernetes-local.md). Chạy trong Git Bash. Cluster tên `watchshop-staging`, tách khỏi cluster học tập, nhưng dùng chung cổng `8088`, nên phải `docker stop watchshop-control-plane` trước nếu cluster kia đang chạy.

```bash
verified="$(cygpath -m /tmp)/watch-shop-verified"
MSYS_NO_PATHCONV=1 bash .github/scripts/verify-release.sh 0.1.0-rc.1 "$verified"
bash .github/scripts/staging-deploy.sh "$verified"
node .github/scripts/smoke-test.mjs http://127.0.0.1:8088
```

`staging-deploy.sh` chuyển `kubectl` sang cluster staging. Xóa khi xong:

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
