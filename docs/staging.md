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

Bước xác minh chỉ chấp nhận chữ ký do `release.yml` tạo ra, cho đúng tag và đúng commit mà tag đang trỏ tới. Digest được đọc **một lần**: thứ được xác minh cũng là thứ được triển khai, kể cả khi tag bị đổi sau đó.

## Chạy trên máy

Cần Docker, kind, kubectl và Helm 4 như trong [kubernetes-local.md](kubernetes-local.md). Chạy trong Git Bash. Cluster tên `watchshop-staging`, tách khỏi cluster học tập, nhưng dùng chung cổng `8088`, nên phải `docker stop watchshop-control-plane` trước nếu cluster kia đang chạy.

```bash
verified="$(cygpath -m /tmp)/watch-shop-verified"
MSYS_NO_PATHCONV=1 bash .github/scripts/verify-release.sh 0.1.0-rc.1 "$verified"
bash .github/scripts/staging-deploy.sh "$verified"
```

Lệnh cuối chuyển `kubectl` sang cluster staging. Xóa khi xong:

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
