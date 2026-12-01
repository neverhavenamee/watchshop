# Chạy trên Kubernetes local

Chạy cả shop trên một cluster [kind](https://kind.sigs.k8s.io/) trong Docker, bằng Helm chart ở [deploy/helm/watch-shop](../deploy/helm/watch-shop). Cluster này chỉ để học: dùng HTTP, một database không có bản sao lưu.

```mermaid
flowchart LR
  user[Trình duyệt] -- 127.0.0.1:8088 --> traefik
  subgraph kind[Cluster kind]
    traefik[Traefik]
    subgraph ns[namespace watch-shop]
      web[web x2]
      api[api x2]
      db[(postgres)]
      migrate[job migrate]
    end
  end
  traefik -- / --> web
  traefik -- /api --> api
  api --> db
  migrate --> db
```

## Cần có

| Công cụ | Đã thử với | Cài trên Windows |
|---|---|---|
| Docker Desktop | Engine 29.5.3 | |
| kind | 0.33.0 | `winget install Kubernetes.kind` |
| Helm | 4.3.2 | `winget install Helm.Helm` |
| kubectl | 1.34.1 | Có sẵn cùng Docker Desktop |

Mở terminal mới sau khi cài. **Chạy mọi lệnh bên dưới trong Git Bash**, tại thư mục gốc của repository. Cluster chạy Kubernetes 1.35; `kubectl` chỉ nên lệch tối đa một phiên bản.

## Cài đặt

**1. Tạo cluster.** Lệnh này cũng chuyển `kubectl` sang cluster mới.

```bash
kind create cluster --config deploy/kind/cluster.yaml
kubectl config current-context
```

Lệnh thứ hai phải in `kind-watchshop`. **Luôn kiểm tra context trước khi chạy lệnh thay đổi**, nhất là khi sau này máy có thêm cluster thật.

**2. Cài ingress controller Traefik.**

```bash
helm upgrade --install traefik traefik --repo https://traefik.github.io/charts \
  --version 42.4.1 --namespace traefik --create-namespace \
  --values deploy/kind/traefik-values.yaml --skip-crds --wait --timeout 5m
```

**3. Tạo namespace, secret và database.**

```bash
kubectl apply -f deploy/kind/namespace.yaml
bash deploy/kind/create-secrets.sh
kubectl apply -f deploy/kind/postgres.yaml
kubectl -n watch-shop rollout status statefulset/postgres --timeout=4m
```

[create-secrets.sh](../deploy/kind/create-secrets.sh) sinh mật khẩu ngẫu nhiên và không ghi chúng ra file. Script từ chối chạy lại nếu secret đã có: mật khẩu database được lưu cùng dữ liệu từ lần khởi động đầu.

**4. Cài ứng dụng.**

```bash
helm upgrade --install watch-shop deploy/helm/watch-shop --namespace watch-shop \
  --reset-values --wait --rollback-on-failure --timeout 5m
```

Helm chạy job migration trước, rồi mới tạo hoặc cập nhật API và web.

**5. Thêm đồng hồ mẫu** (không tạo tài khoản admin):

```bash
kubectl apply -f deploy/kind/seed-job.yaml
kubectl -n watch-shop wait --for=condition=Complete job/watch-shop-seed --timeout=3m
```

Mở <http://127.0.0.1:8088>. Ngay sau khi cài, Traefik có thể trả `503` trong vài giây vì chưa nhận được Service mới.

## Image nào được chạy

**Mặc định:** image đã phát hành trên GHCR, phiên bản bằng `appVersion` trong [Chart.yaml](../deploy/helm/watch-shop/Chart.yaml). Chart **không tự kiểm tra chữ ký**. Muốn chắc chắn, hãy [xác minh image](release.md#xác-minh-một-image) rồi cài theo digest:

```bash
helm upgrade --install watch-shop deploy/helm/watch-shop --namespace watch-shop \
  --reset-values --wait --rollback-on-failure --timeout 5m \
  --set api.image.digest=sha256:... \
  --set migrate.image.digest=sha256:... \
  --set web.image.digest=sha256:...
```

**Image tự build** từ mã trên máy:

```bash
POSTGRES_PASSWORD=unused-during-build docker compose build
kind load docker-image --name watchshop watchshop-api:local watchshop-migrate:local watchshop-web:local

helm upgrade --install watch-shop deploy/helm/watch-shop --namespace watch-shop \
  --reset-values --wait --rollback-on-failure --timeout 5m \
  --set api.image.repository=watchshop-api --set api.image.tag=local \
  --set migrate.image.repository=watchshop-migrate --set migrate.image.tag=local \
  --set web.image.repository=watchshop-web --set web.image.tag=local
```

Tag `local` không đổi giữa các lần build. Sau khi build và nạp lại, chạy `kubectl -n watch-shop rollout restart deployment/watch-shop-api deployment/watch-shop-web`.

## Hai điều dễ nhầm với Helm

- **Không có `--wait`, Helm báo `deployed` ngay cả khi image không tồn tại.** Trạng thái đó chỉ nói rằng cluster đã nhận cấu hình.
- **`helm upgrade` không truyền giá trị nào sẽ dùng lại giá trị của lần trước.** Một `--set networkPolicy.enabled=false` dùng để gỡ lỗi sẽ còn mãi. `--reset-values` bắt đầu lại từ giá trị trong chart; mọi giá trị muốn giữ phải truyền lại.

## Bài tập: triển khai một image lỗi

**1. Triển khai một tag không tồn tại, không chờ:**

```bash
helm upgrade watch-shop deploy/helm/watch-shop -n watch-shop --reset-values \
  --set api.image.tag=0.0.0-broken
kubectl -n watch-shop rollout status deployment/watch-shop-api --timeout=30s
kubectl -n watch-shop get pods
```

Quan sát: Helm báo thành công, nhưng rollout bị kẹt và pod mới ở trạng thái `ErrImagePull` hoặc `ImagePullBackOff`. Hai pod cũ **vẫn chạy và phục vụ**, vì chart đặt `maxUnavailable: 0`. Thử tải lại trang web.

**2. Quay lại bản trước:**

```bash
helm history watch-shop -n watch-shop
helm rollback watch-shop -n watch-shop --wait --timeout 5m
```

**3. Để Helm tự quay lại:**

```bash
helm upgrade watch-shop deploy/helm/watch-shop -n watch-shop --reset-values \
  --set api.image.tag=0.0.0-broken --wait --rollback-on-failure --timeout 60s
helm history watch-shop -n watch-shop
```

Lệnh nâng cấp phải fail, và lịch sử có thêm một dòng `Rollback to ...`.

**4. Làm job migration lỗi:** thay `api.image.tag` ở bước 3 bằng `migrate.image.tag`. Helm dừng ở job migration, nên các pod API không bị thay.

**Rollback không hoàn tác migration.** Database vẫn giữ schema mới, vì vậy mỗi migration phải để phiên bản API trước đó còn chạy được. Ví dụ: thêm cột mới trước, chỉ xóa cột cũ ở một lần phát hành sau.

## Bài tập: xem lớp bảo vệ hoạt động

```bash
# Chạy bằng user thường, filesystem chỉ đọc
kubectl -n watch-shop exec deployment/watch-shop-api -- id
kubectl -n watch-shop exec deployment/watch-shop-api -- touch probe

# NetworkPolicy: web gọi được API (exit 0), không ra được internet (exit 1)
kubectl -n watch-shop exec deployment/watch-shop-web -- nc -w 4 -z watch-shop-api 3000; echo $?
kubectl -n watch-shop exec deployment/watch-shop-web -- nc -w 4 -z 1.1.1.1 443; echo $?

# Namespace từ chối pod không đạt mức restricted (chỉ thử, không tạo gì)
kubectl -n watch-shop run probe --image=busybox:1.37 --dry-run=server
```

NetworkPolicy chỉ có tác dụng khi plugin mạng của cluster thực thi nó. Cluster kind ở trên có thực thi. Với cluster khác, hãy thử lại như trên, đừng chỉ nhìn danh sách policy.

## Khi có lỗi

```bash
kubectl -n watch-shop get pods
kubectl -n watch-shop describe pod <tên pod>     # lỗi kéo image, probe, chính sách bảo mật
kubectl -n watch-shop get events --sort-by=.lastTimestamp
kubectl -n watch-shop logs deployment/watch-shop-api
kubectl -n watch-shop logs job/watch-shop-migrate
kubectl -n traefik logs deployment/traefik
```

- Đổi giá trị trong Secret **không** khởi động lại pod. Dùng `kubectl -n watch-shop rollout restart deployment/watch-shop-api`. Không đổi mật khẩu database bằng cách sửa Secret.
- Chạy lại job seed: `kubectl -n watch-shop delete job watch-shop-seed` rồi `apply` lại.
- Mọi request từ máy bạn đến API với cùng một địa chỉ IP, nên dùng chung giới hạn số lần đăng nhập.

## Dừng và xóa

```bash
docker stop watchshop-control-plane    # tạm dừng, giữ dữ liệu
docker start watchshop-control-plane

kind delete cluster --name watchshop   # xóa cluster và toàn bộ dữ liệu
```

Cluster dùng khá nhiều bộ nhớ, nên dừng nó khi không học. `helm uninstall watch-shop -n watch-shop` chỉ gỡ ứng dụng: database, secret, job migration và NetworkPolicy của job vẫn còn, vì Helm không xóa tài nguyên của hook.

## Cổng kiểm tra trong CI

Workflow [helm-ci.yml](../.github/workflows/helm-ci.yml) không cần cluster. Nó lint chart, render ra manifest, kiểm tra schema bằng kubeconform và quét cấu hình bằng Trivy. Chạy trên máy:

```bash
MSYS_NO_PATHCONV=1 bash .github/scripts/chart-check.sh "$(pwd -W)" "$(cygpath -m /tmp)/watch-shop-chart-check"
```

Cổng này **không** thay được việc chạy thật:

- Trivy chỉ chặn mức HIGH trở lên. Ví dụ pod chạy bằng root chỉ được xếp MEDIUM; lớp chặn là mức `restricted` của namespace khi triển khai.
- Nó không biết NetworkPolicy có đúng ý hay không.
- kubeconform tải schema từ internet lúc chạy.

## Vì sao dùng Ingress và Traefik

Dự án `ingress-nginx` của cộng đồng Kubernetes đã ngừng phát triển. API Ingress vẫn được hỗ trợ nhưng không còn thêm tính năng; hướng mới của Kubernetes là [Gateway API](https://gateway-api.sigs.k8s.io/). Dự án giữ Ingress vì cấu hình ngắn, và khi lên AWS vẫn dùng được với AWS Load Balancer Controller. Chuyển sang Gateway API là một bước cải tiến sau này.

Traefik chart và image không được Dependabot theo dõi. Khi nâng cấp, sửa phiên bản chart trong tài liệu này, cùng tag và digest trong [traefik-values.yaml](../deploy/kind/traefik-values.yaml). Image PostgreSQL trong [postgres.yaml](../deploy/kind/postgres.yaml) và image migrate trong [seed-job.yaml](../deploy/kind/seed-job.yaml) cũng phải cập nhật tay.
