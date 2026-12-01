# Triển khai lên EKS với HTTPS

Workflow [deploy.yml](../.github/workflows/deploy.yml) đưa một bản đã phát hành lên cluster của [hạ tầng AWS](aws.md), qua HTTPS với tên miền của bạn.

> **Chưa được chạy trên AWS.** Xem [Chưa kiểm chứng](#chưa-kiểm-chứng). Hạ tầng tốn khoảng 0,44 USD/giờ: đọc [cách xóa](aws.md#xóa-môi-trường) trước khi tạo.

## Thứ tự làm

| Bước | Việc | Tốn phí | Làm bao lâu một lần |
|---|---|---|---|
| 1 | [Chọn tên cho shop](#1-chọn-tên-cho-shop) | Không | Một lần |
| 2 | [Xin chứng chỉ](#2-xin-chứng-chỉ-https) | Không | Một lần |
| 3 | [Phát hành phiên bản](#3-phát-hành-một-phiên-bản) | Không | Mỗi phiên bản |
| 4 | [Tạo hạ tầng](#4-tạo-hạ-tầng) | **Có** | Mỗi buổi |
| 5 | [Cấu hình GitHub](#5-cấu-hình-github) | Không | Một lần; chỉ sửa khi giá trị đổi |
| 6 | [Triển khai](#6-triển-khai) | | Mỗi lần triển khai |
| 7 | [Trỏ DNS](#7-trỏ-dns-đến-load-balancer) | | Mỗi lần load balancer được tạo mới |
| 8 | [Dọn dẹp](#8-dọn-dẹp) | | Cuối mỗi buổi |

Ví dụ dưới đây dùng `shop.example.com`. Thay bằng tên của bạn.

## 1. Chọn tên cho shop

**Nên dùng một tên miền con** như `shop.example.com`: phần còn lại của tên miền vẫn dùng được cho việc khác.

[Tên miền gốc](#dùng-tên-miền-gốc) cũng dùng được khi nhà cung cấp DNS cho phép trỏ nó đến load balancer.

Viết bằng chữ thường. Với tên miền dạng `example.com.vn`, tên con là `shop.example.com.vn`.

### Dùng tên miền gốc

- Chuẩn DNS không cho đặt `CNAME` ở tên miền gốc, nên cần tính năng riêng của nhà cung cấp: **CNAME flattening** của Cloudflare, hoặc bản ghi `ALIAS` của Route 53.
- Chứng chỉ phải ghi đúng tên miền gốc. Chứng chỉ của tên gốc không dùng được cho tên con, và ngược lại.
- Shop chiếm địa chỉ web chính của tên miền.
- Workflow chỉ đếm số phần của `APP_HOSTNAME` (ít nhất ba). Nó từ chối `example.com`, nhưng **không nhận ra** `example.com.vn` là tên miền gốc.
- API gửi HSTS **một năm, gồm cả mọi tên miền con**. Load balancer phải thay bằng giá trị một ngày của [deploy/eks/values.yaml](../deploy/eks/values.yaml). Theo tài liệu AWS thì nó thay, nhưng chưa được thử. Sau lần triển khai đầu, **trước khi mở bằng trình duyệt**, kiểm tra:

  ```bash
  curl -sI https://example.com/api/products | grep -i strict-transport-security
  ```

  Chỉ được thấy `max-age=86400`. Nếu có `includeSubDomains`, dừng lại: trình duyệt đã vào trang sẽ bắt mọi tên miền con dùng HTTPS trong một năm.

## 2. Xin chứng chỉ HTTPS

AWS Certificate Manager (ACM) cấp chứng chỉ công khai miễn phí để dùng với load balancer và tự gia hạn. Làm được ngay, **trước** khi tạo hạ tầng. `terraform destroy` không xóa chứng chỉ, vì Terraform không quản lý nó.

1. Đăng nhập AWS Console của tài khoản dành cho dự án. **Chọn region `ap-southeast-1` (Singapore)** ở góc trên. Chứng chỉ phải cùng region với cluster.
2. Mở **Certificate Manager → Request → Request a public certificate**.
3. **Fully qualified domain name:** `shop.example.com`. Chọn **DNS validation**. Giữ nguyên các lựa chọn khác, rồi **Request**.
4. Mở chứng chỉ vừa tạo. Phần **Domains** cho một **CNAME name** và **CNAME value**.
5. Ở trang quản lý DNS của tên miền, tạo bản ghi:

   | Loại | Tên (Host) | Giá trị |
   |---|---|---|
   | `CNAME` | CNAME name của ACM | CNAME value của ACM |

   - Nhiều trang tự nối tên miền vào sau ô **Tên**. Khi đó chỉ nhập phần đứng trước tên miền, ví dụ `_1a2b3c.shop`, nếu không sẽ thành `…example.com.example.com`.
   - Cloudflare: để **DNS only** (mây xám).
   - Nếu tên miền đã có bản ghi `CAA`, phải có một bản ghi cho phép `amazon.com`.
6. Chờ trạng thái **Issued**. Thường mất vài phút, có thể lâu hơn.
7. Chép **ARN** của chứng chỉ, dạng `arn:aws:acm:ap-southeast-1:123456789012:certificate/…`.

**Giữ lại bản ghi này:** ACM dùng nó để tự gia hạn.

Kiểm tra bản ghi đã có hiệu lực:

```bash
nslookup -type=CNAME <CNAME name của ACM>
```

## 3. Phát hành một phiên bản

Workflow triển khai chạy **trên một tag**, và lấy workflow, chart, cấu hình từ chính commit của tag đó. Tag `v0.1.0-rc.1` được tạo trước khi có workflow này, nên **không triển khai được**. Hãy phát hành phiên bản mới từ `main` theo [release.md](release.md), ví dụ `v0.1.0`.

Chỉ triển khai phiên bản mà cả **Release** và [Staging](staging.md) đều xanh. Workflow không tự kiểm tra điều này; người duyệt phải xem.

## 4. Tạo hạ tầng

Làm theo [aws.md](aws.md#tạo-môi-trường), đủ ba thư mục. Ngoài hai controller, `prod-addons` còn tạo những thứ ứng dụng cần:

| Đối tượng trong namespace `watch-shop` | Nội dung |
|---|---|
| `SecretStore`, `ExternalSecret` | Chép mật khẩu database và khóa JWT từ Secrets Manager |
| Secret `watch-shop-secrets` | Do External Secrets tạo: `DATABASE_URL`, `MIGRATE_DATABASE_URL`, `JWT_SECRET` |
| ConfigMap `watch-shop-database-ca` | [CA công khai của RDS](../infra/terraform/envs/prod-addons/certs) để xác minh database |

Chờ Secret đồng bộ xong trước khi triển khai:

```bash
kubectl -n watch-shop get externalsecret
```

Cột `STATUS` phải là `SecretSynced` và `READY` là `True`. Nếu không, xem `kubectl -n watch-shop describe externalsecret watch-shop-secrets`. **Đừng in nội dung Secret ra màn hình hay gửi cho ai.**

### Vì sao có hai chuỗi kết nối

RDS yêu cầu TLS. API (thư viện `node-postgres`) và công cụ migration (Prisma) đọc tham số TLS **khác nhau**:

| Secret | Dùng cho | Tham số |
|---|---|---|
| `DATABASE_URL` | API | `sslmode=verify-full&sslrootcert=…` |
| `MIGRATE_DATABASE_URL` | Migration | `sslmode=require&sslaccept=strict&sslcert=…` |

**Không đổi chỗ hai chuỗi này.** Khi thử trên máy, công cụ migration nhận chuỗi của API mà vẫn kết nối được dù **CA sai**: kết nối được mã hóa nhưng không xác minh máy chủ. [chart-check.sh](../.github/scripts/chart-check.sh) chặn việc đổi tham số.

## 5. Cấu hình GitHub

**Settings → Environments → New environment**, đặt tên đúng là `production`:

1. **Required reviewers:** thêm chính bạn. Làm một mình thì không bật **Prevent self-review**.
2. **Deployment branches and tags:** chọn **Selected branches and tags**, thêm rule loại **Tag** với mẫu `v*`. Không thêm branch nào.
3. **Environment variables** (không phải secrets, vì không giá trị nào là bí mật):

| Tên | Giá trị |
|---|---|
| `AWS_REGION` | `ap-southeast-1` |
| `AWS_DEPLOY_ROLE_ARN` | `terraform output -raw github_deploy_role_arn` trong `envs/prod` |
| `APP_HOSTNAME` | `shop.example.com` |
| `ACM_CERTIFICATE_ARN` | ARN ở bước 2 |

**Phải làm đủ mục 1 và 2.** Role trên AWS tin mọi job khai environment `production`; chính hai mục này quyết định job nào được dùng environment đó.

Không tạo access key AWS và không lưu key nào trên GitHub.

## 6. Triển khai

1. **Actions → Deploy to EKS → Run workflow**.
2. Ở **Use workflow from**, chọn tab **Tags** và chọn phiên bản, ví dụ `v0.1.0`. Chạy trên branch sẽ bị từ chối.
3. Bấm **Review deployments** để duyệt.

Workflow làm lần lượt:

| Bước | Làm gì |
|---|---|
| Kiểm tra tag và biến | Tag đúng dạng, nằm trên `main`; bốn biến đúng định dạng |
| Verify the release | Kiểm tra chữ ký, provenance, SBOM trên GHCR, **trước** khi có thông tin đăng nhập AWS |
| Promote the images to ECR | Chép theo digest, không build lại. ECR phải trả đúng digest đã ký |
| Deploy | Helm chạy migration rồi thay pod. Pod mới không sẵn sàng thì Helm tự quay lại |
| Check | Qua load balancer, **chỉ đọc**: chứng chỉ đúng tên, web, database, quyền truy cập, chuyển HTTP sang HTTPS. Hỏng thì quay lại bản đang chạy trước đó |
| ZAP baseline | Quét thụ động, job riêng không có quyền AWS |

Chữ ký cosign ở lại GHCR. Nó gắn với digest, nên image trong ECR cùng digest chính là image đã ký. Cluster **không** tự kiểm tra chữ ký.

Bước Check gửi thẳng đến load balancer, nên **không cần chờ DNS**. ZAP cũng vậy, và chỉ quét load balancer mà cluster báo về.

Ở lần cài đầu tiên không có bản cũ để quay lại. Nếu bước Check hỏng, ứng dụng vẫn được giữ để xem lỗi.

**ZAP đỏ không tự rollback.** Đọc artifact `zap-production`, rồi quyết định.

Database mới **chưa có sản phẩm nào**. Dự án chưa có bước nạp dữ liệu mẫu trên EKS.

## 7. Trỏ DNS đến load balancer

Phần tóm tắt của lượt chạy ghi địa chỉ load balancer, dạng `k8s-….ap-southeast-1.elb.amazonaws.com`. Tạo bản ghi ở trang quản lý DNS:

| Loại | Tên (Host) | Giá trị | TTL |
|---|---|---|---|
| `CNAME` | `shop` | Địa chỉ load balancer | 300 |

Với tên miền gốc trên Cloudflare, ô **Tên (Host)** là `@`. Với Route 53 có thể dùng bản ghi `A` kiểu **Alias**. Cloudflare: để **DNS only**. Nếu bật proxy, request đi qua thêm một lớp proxy trong khi API được cấu hình cho một lớp (`trustProxy`), nên giới hạn số lần đăng nhập có thể tính theo địa chỉ của Cloudflare thay vì của người dùng.

```bash
nslookup shop.example.com
curl -I https://shop.example.com/
```

Mỗi lần tạo lại hạ tầng hoặc gỡ rồi cài lại ứng dụng, load balancer có **địa chỉ mới**: sửa lại bản ghi này.

## 8. Dọn dẹp

1. **Xóa bản ghi `CNAME` của shop** (giữ bản ghi của ACM). Đừng để tên của bạn trỏ đến một địa chỉ không còn là của bạn.
2. Làm theo [Xóa môi trường](aws.md#xóa-môi-trường): `helm uninstall` trước, đợi load balancer biến mất, rồi mới `terraform destroy`.

## Khi có lỗi

| Triệu chứng | Việc cần xem |
|---|---|
| `Not authorized to perform sts:AssumeRoleWithWebIdentity` | Bước **Show the subject of the GitHub token** in ra `sub`. So với `terraform output github_subject`. Phải giống từng ký tự |
| `Cannot find secret/watch-shop-secrets` | `ExternalSecret` chưa đồng bộ (bước 4) |
| Job migration thất bại | Log của job được in trong lượt chạy. Lỗi TLS thường do CA; lỗi hết thời gian thường do `NetworkPolicy` hoặc security group |
| `The Ingress has no load balancer` | `kubectl -n watch-shop describe ingress watch-shop` và log của load balancer controller trong `kube-system` |
| Check báo lỗi chứng chỉ | `APP_HOSTNAME` phải đúng tên trong chứng chỉ; chứng chỉ phải `Issued` |
| Check hết thời gian chờ | Trạng thái target trong **EC2 → Target Groups** |

Log của API **không** được in trong GitHub Actions vì repository công khai và log có địa chỉ IP. Xem bằng `kubectl` trên máy bạn.

### RDS đổi mật khẩu

RDS tự đổi mật khẩu, mặc định 7 ngày một lần. External Secrets cập nhật Secret trong khoảng 5 phút, nhưng **pod đang chạy vẫn dùng mật khẩu cũ** và sẽ chuyển sang chưa sẵn sàng. Khởi động lại:

```bash
kubectl -n watch-shop rollout restart deployment/watch-shop-api
```

Việc này chưa được tự động hóa.

### Quay lại bản trước bằng tay

Cần quyền quản trị hoặc role deploy:

```bash
helm history watch-shop -n watch-shop
helm rollback watch-shop <revision> -n watch-shop --wait
```

Rollback **không hoàn tác migration**.

## Chưa kiểm chứng

Chưa có lượt triển khai nào trên AWS.

**Đã thử trên máy:**

- Hai chuỗi kết nối với PostgreSQL bắt buộc TLS và CA tự tạo: đúng CA thì kết nối được; sai CA hoặc sai hostname thì bị từ chối.
- External Secrets 2.15.0 trên kind, **provider giả** thay cho Secrets Manager: mật khẩu có ký tự đặc biệt giữ nguyên.
- Chép image bản `0.1.0-rc.1` sang một registry trên máy: digest không đổi.
- Script kiểm tra và logic rollback với server và công cụ **giả**; ZAP thật quét một server thử.

**Chỉ kiểm chứng được trên AWS:** đăng nhập OIDC; quyền của role deploy; ECR; load balancer, annotation và header HSTS; `NetworkPolicy` của VPC CNI; kết nối đến RDS thật; chứng chỉ ACM.
