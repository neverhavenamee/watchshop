# Hạ tầng AWS

> **Từ đây có tốn tiền thật** (với tài khoản [Free plan](#tài-khoản-ở-free-plan) là tốn credit). Chạy liên tục, môi trường này tốn khoảng **320 USD một tháng**. Hãy tạo khi bắt đầu học và `destroy` khi xong buổi. Đọc cả [Xóa môi trường](#xóa-môi-trường) **trước** khi tạo.

Hạ tầng được viết bằng Terraform trong [infra/terraform](../infra/terraform). Tài liệu này nói về **hạ tầng**; đưa ứng dụng lên đó: [deploy-eks.md](deploy-eks.md).

```mermaid
flowchart LR
  gh[GitHub Actions] -- OIDC, không access key --> role[IAM role deploy]
  subgraph vpc[VPC, 2 availability zone]
    subgraph public[subnet public]
      nat[NAT Gateway]
      alb[ALB: do controller tạo khi có Ingress]
    end
    subgraph private[subnet private]
      nodes[2 node EKS]
    end
    subgraph database[subnet database: không có đường ra internet]
      rds[(RDS PostgreSQL)]
    end
  end
  role --> api[EKS API: endpoint công khai và riêng tư]
  api --> nodes
  alb --> nodes
  nodes --> rds
  nodes --> nat
  nodes -- Pod Identity --> sm[Secrets Manager]
```

## Ba thư mục Terraform

| Thư mục | Tạo gì | State |
|---|---|---|
| [bootstrap](../infra/terraform/bootstrap) | S3 chứa state (mã hóa bằng khóa riêng, giữ phiên bản, chặn truy cập công khai) và **cảnh báo ngân sách**. Làm một lần cho mỗi tài khoản | File trên máy bạn |
| [envs/prod](../infra/terraform/envs/prod) | VPC, ECR, EKS, RDS, secret, role cho GitHub và cho hai controller | S3 |
| [envs/prod-addons](../infra/terraform/envs/prod-addons) | Namespace `watch-shop`, AWS Load Balancer Controller, External Secrets, Secret và CA database của ứng dụng | S3 |

Thư mục thứ ba tách riêng vì nó cần một cluster **đã tồn tại**. Tạo theo thứ tự trên, xóa theo thứ tự ngược lại.

## Chi phí

Giá on-demand ở Singapore (`ap-southeast-1`). Giá EKS, node, NAT Gateway, ALB, IPv4 và RDS được tra bằng AWS Price List API ngày 01/12/2026. Dòng ổ đĩa và secret, cùng các giá khác trong tài liệu, **chưa được tra lại** trong lần đó. **Hãy xem lại giá hiện hành trước khi tạo.**

| Thành phần | USD/giờ |
|---|---|
| EKS control plane | 0,100 |
| 2 node `c7i-flex.large` (2 vCPU, 4 GiB) | 0,196 |
| NAT Gateway (thêm 0,059 mỗi GB đi qua) | 0,059 |
| ALB, tải rất nhỏ (chỉ có sau khi triển khai ứng dụng) | 0,033 |
| 3 địa chỉ IPv4 công khai (NAT 1, ALB 2) | 0,015 |
| RDS `db.t4g.micro` | 0,025 |
| Ổ đĩa node, ổ đĩa RDS và 2 secret | 0,010 |
| **Tổng** | **khoảng 0,44** |

Một buổi 4 giờ khoảng 1,8 USD, một ngày khoảng 10,5 USD. Chưa tính: thuế, truyền dữ liệu, log của control plane trong CloudWatch, và 1 khóa KMS cho cluster (khoảng 1 USD/tháng). Thời gian đang tạo và đang xóa cũng bị tính phí.

**Còn lại sau khi `destroy` môi trường:** bootstrap, gồm một khóa KMS khoảng 1 USD/tháng và vài file state rất nhỏ trong S3.

### Tài khoản ở Free plan

Tài khoản mới có thể đang ở [Free plan](https://docs.aws.amazon.com/awsaccountbilling/latest/aboutv2/free-tier-plans.html): chi phí được trừ vào credit và AWS không tính tiền. Đổi lại:

- Gói **kết thúc khi hết credit hoặc sau 6 tháng**. Khi đó tài khoản bị đóng, bạn mất quyền truy cập tài nguyên và dữ liệu. AWS giữ dữ liệu 90 ngày để bạn nâng cấp.
- **Chỉ một số loại máy EC2 được phép.** `t3.medium` không nằm trong số đó, nên mặc định là `c7i-flex.large` (rẻ hơn `m7i-flex.large`, cùng được phép, và nhiều RAM hơn `t3.small`). Xem danh sách hiện hành:

  ```bash
  aws ec2 describe-instance-types --filters Name=free-tier-eligible,Values=true --query 'InstanceTypes[].InstanceType'
  ```

- **Tham gia AWS Organizations làm tài khoản tự chuyển sang gói trả phí.**

Tài khoản ở gói trả phí có thể đổi `node_instance_type` thành `t3.medium` trong `terraform.tfvars`, tiết kiệm khoảng 0,09 USD/giờ cho hai node. Các loại máy phải là `x86_64`.

Việc Free plan chấp nhận **mọi** cấu hình EKS, NAT Gateway, load balancer và RDS ở đây **chưa được kiểm chứng**.

Xem credit còn lại: `aws freetier get-account-plan-state --region us-east-1`. [Cảnh báo ngân sách](../infra/terraform/bootstrap/main.tf) tính cả phần được credit trả.

### Hết hỗ trợ tiêu chuẩn của Kubernetes

Cluster dùng Kubernetes **1.35**, giống cluster local. Khi một phiên bản hết hỗ trợ tiêu chuẩn, giá control plane ở chế độ hỗ trợ mở rộng tăng lên khoảng **0,60 USD/giờ**. Cấu hình đặt `support_type = "STANDARD"`, nên AWS **tự nâng cluster** thay vì chuyển sang chế độ đó. Trước khi tạo, xem mốc thời gian:

```bash
aws eks describe-cluster-versions --region ap-southeast-1
```

## Trước khi tạo

1. **Tài khoản AWS riêng cho dự án.** Bật MFA cho user root, và không tạo access key cho root.
2. **Dùng một user IAM có MFA**, không dùng root cho việc hằng ngày: quyền của root không giới hạn được bằng policy IAM trong tài khoản.
3. **Đăng nhập bằng thông tin ngắn hạn** với `aws login` (AWS CLI 2.32 trở lên), dùng chính cách đăng nhập AWS Console. Terraform lấy thông tin đó qua một profile thứ hai:

   ```bash
   aws login --profile watchshop
   aws configure set credential_process "aws configure export-credentials --profile watchshop --format process" --profile watchshop-tf
   aws configure set region ap-southeast-1 --profile watchshop-tf
   export AWS_PROFILE=watchshop-tf
   ```

   Khi phiên hết hạn, chạy lại `aws login --profile watchshop`. Cách này **chưa được thử với Terraform** trong dự án.

   IAM Identity Center (`aws configure sso`) cũng cấp thông tin ngắn hạn, nhưng bản dùng cho cả tổ chức cần AWS Organizations, nên **đừng bật khi đang ở Free plan**.
4. **Không đưa access key vào file, git hay khung chat nào.**
5. Kiểm tra đang đứng ở đúng tài khoản và đúng user: `aws sts get-caller-identity`.

Cần Terraform 1.15 trở lên và AWS CLI 2. Chạy các lệnh trong Git Bash, tại thư mục gốc của repository.

Biến `aws_account_id` là bắt buộc: Terraform **từ chối chạy** nếu thông tin đăng nhập thuộc tài khoản khác.

## Tạo môi trường

Luôn **đọc kết quả `plan`** trước khi `apply`. `apply` đúng file plan đã đọc.

### 1. Bootstrap (một lần)

```bash
cd infra/terraform/bootstrap
cp terraform.tfvars.example terraform.tfvars      # điền số tài khoản và email
terraform init
terraform plan -out=tfplan
terraform apply tfplan
```

Sau đó mở email để chắc rằng địa chỉ nhận cảnh báo đúng. **Cảnh báo ngân sách không tắt tài nguyên nào**, và dữ liệu chi phí của AWS có thể chậm nhiều giờ.

File `terraform.tfstate` trong thư mục này là **bản duy nhất** ghi nhớ bootstrap. Git bỏ qua nó; hãy giữ lại.

### 2. Hạ tầng chính (bắt đầu tốn phí theo giờ)

```bash
cd ../envs/prod
cp terraform.tfvars.example terraform.tfvars      # điền số tài khoản
cp backend.hcl.example backend.hcl                # điền output của bootstrap
terraform init -backend-config=backend.hcl
terraform plan -out=tfplan
terraform apply tfplan
```

Thường mất khoảng 15–25 phút, chủ yếu cho EKS và RDS (ước lượng, chưa đo).

### 3. Thành phần trong cluster

```bash
cd ../prod-addons
cp terraform.tfvars.example terraform.tfvars
cp backend.hcl.example backend.hcl
terraform init -backend-config=backend.hcl
terraform plan -out=tfplan
terraform apply tfplan
```

### 4. Kiểm tra

```bash
aws eks update-kubeconfig --region ap-southeast-1 --name watch-shop-prod
kubectl config current-context
kubectl get nodes
kubectl get pods --all-namespaces
```

Hai node phải `Ready`, các pod `Running`. Sau đó kiểm tra External Secrets **không** đọc được Secret ngoài namespace ứng dụng:

```bash
sa=system:serviceaccount:external-secrets:external-secrets
kubectl auth can-i list secrets -n watch-shop --as="$sa"      # yes
kubectl auth can-i list secrets -n kube-system --as="$sa"     # no
```

## Xóa môi trường

**Thứ tự quan trọng.** Load balancer do controller trong cluster tạo, Terraform không biết nó. Nếu xóa cluster trước, ALB và security group của nó ở lại: vẫn tính tiền và chặn việc xóa VPC.

```bash
# 1. Gỡ ứng dụng nếu đã triển khai, rồi đợi ALB biến mất
helm uninstall watch-shop -n watch-shop
kubectl get ingress --all-namespaces               # không còn gì
aws elbv2 describe-load-balancers --region ap-southeast-1 --query 'LoadBalancers[].LoadBalancerName'

# 2. Rồi mới xóa theo thứ tự ngược
cd infra/terraform/envs/prod-addons && terraform destroy
cd ../prod && terraform destroy
```

Bỏ qua lệnh `helm uninstall` nếu chưa triển khai ứng dụng. Đọc danh sách sẽ bị xóa trước khi gõ `yes`.

**`destroy` xóa vĩnh viễn database** (không tạo snapshot cuối) và các image trong ECR. Đây là lựa chọn cho môi trường học. Trước khi chứa dữ liệu thật, phải bật `database_deletion_protection` và đổi `skip_final_snapshot` trong [rds.tf](../infra/terraform/envs/prod/rds.tf).

Nếu `destroy` dừng giữa chừng, đọc lỗi, xử lý rồi chạy lại. Đừng xóa file state.

### Kiểm tra còn sót

`destroy` thành công chưa đủ. Chạy các lệnh sau; mỗi lệnh phải trả danh sách rỗng, trừ phần của bootstrap:

```bash
region=ap-southeast-1
aws eks list-clusters --region $region
aws ec2 describe-instances --region $region --filters Name=instance-state-name,Values=pending,running,stopping,stopped --query 'Reservations[].Instances[].InstanceId'
aws elbv2 describe-load-balancers --region $region --query 'LoadBalancers[].LoadBalancerName'
aws ec2 describe-nat-gateways --region $region --filter Name=state,Values=pending,available --query 'NatGateways[].NatGatewayId'
aws ec2 describe-addresses --region $region --query 'Addresses[].PublicIp'
aws ec2 describe-volumes --region $region --query 'Volumes[].VolumeId'
aws rds describe-db-instances --region $region --query 'DBInstances[].DBInstanceIdentifier'
aws rds describe-db-snapshots --region $region --query 'DBSnapshots[].DBSnapshotIdentifier'
aws logs describe-log-groups --region $region --log-group-name-prefix /aws/eks/watch-shop --query 'logGroups[].logGroupName'
```

Vài ngày sau, xem lại **Billing → Bills** để chắc không còn khoản nào tăng.

Khóa KMS của cluster ở trạng thái chờ xóa 7 ngày. Bootstrap được giữ lại cho lần sau; nó có `prevent_destroy` để không bị xóa nhầm khi state của môi trường còn dùng.

## Lựa chọn bảo mật và đánh đổi

| Lựa chọn | Đổi lại |
|---|---|
| API Kubernetes có **endpoint công khai** | Runner của GitHub không có IP cố định. Mọi request vẫn cần thông tin đăng nhập IAM có access entry. Hai cảnh báo Trivy mức CRITICAL được khai [ngoại lệ có hạn](../.trivyignore.yaml) |
| Node trong subnet private, ra ngoài qua **một** NAT | Rẻ hơn hai NAT; sự cố ở zone chứa NAT làm cả hai zone mất đường ra |
| Pod không lấy được credential của node (IMDSv2, hop limit 1) | Công cụ trong pod phải được cấu hình region, VPC |
| NetworkPolicy được bật trong VPC CNI | Mặc định EKS **không** thực thi NetworkPolicy |
| External Secrets chỉ đọc ghi Secret trong `watch-shop` | Không có webhook kiểm tra: `ExternalSecret` khai sai chỉ báo lỗi trong status |
| Mật khẩu database do RDS tạo và giữ; khóa JWT ghi kiểu write-only | Không có trong state. RDS **tự đổi mật khẩu**, mặc định 7 ngày một lần |
| Database một zone, giữ backup 1 ngày, không chống xóa | Chỉ phù hợp môi trường học |

**Ngoại lệ Trivy hết hạn ngày 30/12/2026.** Sau ngày đó, mọi Pull Request bị chặn cho đến khi bạn xem lại và gia hạn bằng Pull Request hoặc đổi thiết kế. Nếu không còn triển khai từ GitHub, hãy giới hạn `cluster_public_access_cidrs` về địa chỉ của bạn.

## Kiểm tra trong CI

[terraform-ci.yml](../.github/workflows/terraform-ci.yml) chạy `fmt` và `validate` cho cả ba thư mục, với đúng provider trong file lock. Cấu hình sai được [Trivy](security-policy.md) quét. CI **không có** thông tin đăng nhập AWS và không bao giờ `apply`.

CI xanh không có nghĩa là `apply` sẽ thành công: `validate` không hỏi AWS, nên không biết một phiên bản, quota hay tên có hợp lệ không.

## Cập nhật bằng tay

Dependabot cập nhật provider và image Terraform. Các mục sau phải tự theo dõi:

- phiên bản chart trong [prod-addons/main.tf](../infra/terraform/envs/prod-addons/main.tf);
- [policy IAM của load balancer controller](../infra/terraform/envs/prod/policies/aws-load-balancer-controller.json), nâng **cùng lúc** với chart của nó;
- `kubernetes_version`, cùng với cluster local và [chart-check.sh](../.github/scripts/chart-check.sh).

## Chưa kiểm chứng

Cấu hình này **chưa được `plan` hay `apply` trên AWS**. Đã kiểm tra: `fmt`, `validate`, quét Trivy, `terraform test` với provider giả lập (không commit), và render hai chart để xem quyền chúng xin. Phần secret của ứng dụng trong `prod-addons` được thêm sau: mới qua `validate` và thử trên kind với provider giả. Việc chọn loại node đã qua `terraform test` giả lập (không commit), chưa được EC2 xác nhận. Lần `apply` đầu có thể lộ lỗi mà các bước đó không thấy.

## Giới hạn khi chạy ứng dụng

Cách triển khai: [deploy-eks.md](deploy-eks.md). Còn lại:

- Sau khi RDS tự đổi mật khẩu, phải [khởi động lại API bằng tay](deploy-eks.md#rds-đổi-mật-khẩu).
- API và migration vẫn dùng chung tài khoản database chủ sở hữu.
- API của GitHub xác nhận phần đầu của `sub` OIDC cho repository này là `repo:neverhavenamee@89091479/watchshop@1478007659`. Phần `:environment:production` phía sau vẫn là suy ra từ định dạng GitHub công bố. Lần triển khai đầu phải xác nhận.
