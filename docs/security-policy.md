# Chính sách bảo mật của pipeline

## Cổng kiểm tra

| Check | Loại | Chặn khi | Cấu hình |
|---|---|---|---|
| Secret scan | Gitleaks, toàn bộ lịch sử | Có bất kỳ secret nào | [gitleaks.sh](../.github/scripts/gitleaks.sh) |
| Dependency review | SCA, chỉ phần PR thay đổi | PR thêm thư viện có lỗ hổng HIGH trở lên, kể cả thư viện dev | [security.yml](../.github/workflows/security.yml) |
| npm audit (apps/api, apps/web) | SCA, toàn bộ lockfile | Có lỗ hổng HIGH hoặc CRITICAL, **dù có bản vá hay không** | [audit-gate.mjs](../.github/scripts/audit-gate.mjs) |
| Trivy repository scan | SCA, cấu hình Dockerfile và Terraform | Lỗ hổng HIGH/CRITICAL **đã có bản vá**, hoặc lỗi cấu hình HIGH/CRITICAL | [trivy.sh](../.github/scripts/trivy.sh) |
| Terraform checks | Format và tính hợp lệ của Terraform | Sai format, không hợp lệ, provider ngoài file lock, hoặc thư mục Terraform chưa được khai | [terraform-check.sh](../.github/scripts/terraform-check.sh) |
| Trivy image scan (api, migrate, web) | Package trong image | Lỗ hổng HIGH/CRITICAL **đã có bản vá** | [trivy.sh](../.github/scripts/trivy.sh) |
| Helm chart checks | Lint, schema và cấu hình của manifest đã render | Chart hoặc manifest không hợp lệ, dùng `generateName`, hoặc có lỗi cấu hình HIGH/CRITICAL | [chart-check.sh](../.github/scripts/chart-check.sh) |
| CodeQL | SAST cho JavaScript và workflow | Xem bên dưới | [codeql.yml](../.github/workflows/codeql.yml) |
| ZAP baseline và API | DAST trên staging tạm, **sau khi phát hành** | Có cảnh báo High, hoặc lượt quét không quét được | [zap-scan.sh](../.github/scripts/zap-scan.sh), xem [staging.md](staging.md) |

Khi [triển khai lên EKS](deploy-eks.md), ZAP chạy thêm một lượt **baseline** (thụ động) với cùng cổng. Cổng này chạy sau khi đã triển khai và không tự rollback.

ZAP không chạy trên Pull Request và không chặn được việc phát hành. Staging đỏ nghĩa là **không triển khai phiên bản đó**; sửa bằng Pull Request rồi phát hành phiên bản mới.

Khi phát hành, từng image được quét lại bằng đúng cổng Trivy này trước khi push ([release.md](release.md)). Ngoại lệ đã hết hạn cũng làm release dừng lại.

`npm audit` chặt hơn quy tắc "đã có bản vá": npm báo "không có bản vá" cả khi bản vá đã tồn tại nhưng một package cha đang giữ phiên bản cũ.

Các cổng cũng **fail khi không quét được**: không có lịch sử git, không nhận được báo cáo, hoặc thiếu đối tượng phải quét. Một lần quét không đọc gì cả trông giống hệt một lần quét sạch.

Hai workflow `Security` và `CodeQL` còn chạy mỗi thứ Hai, vì lỗ hổng mới được công bố cả khi code không đổi. Nếu lần chạy này fail, hãy xử lý như một PR bị chặn.

### CodeQL và tab Security

Job CodeQL **vẫn xanh khi tìm thấy lỗi**. Để kết quả chặn được merge, tạo ruleset cho `main` và `dev` (**Settings → Rules → Rulesets**), bật **Require code scanning results**, chọn công cụ **CodeQL** với ngưỡng *High or higher* cho cảnh báo bảo mật.

Không thêm công cụ **Trivy** vào rule này. Báo cáo Trivy gửi lên tab Security có cả lỗ hổng chưa có bản vá để theo dõi; việc chặn đã do chính job Trivy đảm nhận.

## Mức độ và cách xử lý

1. **Secret bị lộ:** thu hồi hoặc đổi secret **trước tiên**. Repository công khai, nên secret đã push phải coi là đã mất. Xóa ở commit sau không đủ.
2. **HIGH/CRITICAL có bản vá:** nâng phiên bản. Chỉ khai ngoại lệ khi chưa thể nâng.
3. **HIGH/CRITICAL chưa có bản vá:** xem phần bị lỗi có được dùng không. Gỡ hoặc thay thư viện, hoặc khai ngoại lệ.
4. **MEDIUM trở xuống:** không chặn; xử lý khi cập nhật định kỳ.

Không tắt check, không hạ ngưỡng và không xóa job để PR được xanh.

## Ngoại lệ

Mỗi ngoại lệ phải có **lý do** và **ngày hết hạn**, tối đa 30 ngày, và được thêm bằng Pull Request. Lý do cần nói vì sao rủi ro chấp nhận được, ví dụ phần bị lỗi không được dùng.

**npm audit:** [audit-exceptions.json](../.github/audit-exceptions.json). Hết ngày `expires` thì check chặn lại.

```json
[
  {
    "id": "GHSA-xxxx-xxxx-xxxx",
    "project": "apps/api",
    "reason": "Chỉ lỗi khi parse XML; API không dùng chức năng này",
    "expires": "2027-01-15"
  }
]
```

**Trivy:** file [.trivyignore.yaml](../.trivyignore.yaml) ở thư mục gốc. Hiện có hai ngoại lệ cho [endpoint công khai của EKS](aws.md#lựa-chọn-bảo-mật-và-đánh-đổi); mục `paths` giới hạn chúng vào đúng một file. Script từ chối mục thiếu `statement` hoặc `expired_at`, và từ chối định dạng `.trivyignore` cũ.

```yaml
vulnerabilities:
  - id: CVE-2026-00000
    statement: Chỉ lỗi khi bật HTTP/3; cấu hình không bật
    expired_at: 2027-01-15
```

**Dependency review:** thêm `allow-ghsas` vào bước review trong `security.yml`, kèm comment ghi lý do và ngày hết hạn. Action không tự hết hạn, nên phải tự gỡ. Một lỗ hổng mới được PR thêm vào thường cần khai ở cả đây lẫn npm audit.

**Gitleaks:** chỉ dùng cho báo nhầm hoặc dữ liệu giả trong test, **không bao giờ** cho secret thật. Thêm dòng `Fingerprint` trong log vào file `.gitleaksignore` ở thư mục gốc, kèm một dòng comment ghi lý do. Ngoại lệ này gắn với đúng một commit, file và dòng.

**ZAP:** [zap-exceptions.json](../.github/zap-exceptions.json). `id` là mã cảnh báo in trong log, ví dụ `40018`; mã có hậu tố như `10055-4` chỉ áp dụng cho đúng biến thể đó.

```json
[
  {
    "id": "40018",
    "reason": "Báo nhầm: đã kiểm tra tay, tham số không đi vào câu SQL",
    "expires": "2027-01-15"
  }
]
```

Staging lấy file này từ `main`.

**CodeQL:** đóng cảnh báo trong tab Security và chọn lý do. GitHub không đặt hạn, nên xem lại các cảnh báo đã đóng mỗi tháng.

## Cập nhật công cụ quét

Action được ghim theo commit SHA, image được ghim theo digest. Dependabot đề xuất bản mới sau 7 ngày, gồm cả image Gitleaks, Trivy, cosign và ZAP trong [.github/tools](../.github/tools). PR nâng ZAP không được CI chạy thử; sau khi merge, hãy [chạy tay staging](staging.md#khi-nào-chạy). Image cosign chạy trong job có quyền ghi và chỉ được dùng khi phát hành, nên PR nâng nó **không được CI chạy thử**; hãy đọc release notes và phát hành một bản `-rc` sau khi merge. Khi nâng cosign, cập nhật cả digest trong lệnh bên dưới và trong [release.md](release.md).

Công cụ quét chạy trong pipeline, nên bản thân nó cũng là mục tiêu tấn công. Tháng 3/2026, bản phát hành và GitHub Action của Trivy bị cài mã độc ([GHSA-69fq-xp46-6x23](https://github.com/aquasecurity/trivy/security/advisories/GHSA-69fq-xp46-6x23)). Vì vậy dự án chạy thẳng image Trivy, không dùng `trivy-action`, và không cấp Docker socket cho nó.

**Trước khi merge PR nâng Trivy**, kiểm tra chữ ký của digest mới. Thay `<digest>` và `<version>`:

```bash
docker run --rm ghcr.io/sigstore/cosign/cosign@sha256:0f06154836d2de34f887a5c273506d52ca43edaa1d9e53e6510fa78a48f69c2d \
  verify ghcr.io/aquasecurity/trivy@<digest> \
  --certificate-identity https://github.com/aquasecurity/trivy/.github/workflows/reusable-release.yaml@refs/tags/v<version> \
  --certificate-oidc-issuer https://token.actions.githubusercontent.com
```

Lệnh phải kết thúc thành công. Chưa kiểm tra chữ ký thì không merge.

## Bản vá tạm trong image web

[Dockerfile của web](../apps/web/Dockerfile) có một khối **TEMPORARY**: cài nginx 1.30.8 từ kho của nginx.org và chạy `apk upgrade`, vì lúc thêm chưa có image nền chứa bản vá.

- Khi image nền đã có nginx 1.30.8 trở lên, build sẽ **fail có chủ đích**. Điều này thường xảy ra trong PR của Dependabot. Hãy xóa cả khối trong PR đó.
- Dependabot không theo dõi số phiên bản `nginx=1.30.8-r1`. Nếu Trivy báo lỗ hổng nginx mới, phải sửa tay.
- `apk upgrade` lấy phiên bản mới nhất tại lúc build, nên hai lần build ở hai thời điểm có thể khác nhau.

## Bản vá tạm trong image API và migration

[Dockerfile của API](../apps/api/Dockerfile) cũng chạy `apk upgrade` ở giai đoạn `base`, vì lúc thêm chưa có image Node nào chứa OpenSSL đã vá CVE-2026-124709.

- Khác với image web, build **không tự báo** khi nào bỏ được dòng này. Khi Dependabot nâng image Node, thử bỏ nó trong PR đó. Gate quét image vẫn xanh thì xóa dòng và mục này.
- Như image web, hai lần build ở hai thời điểm có thể khác nhau.
- CI hiện build image không dùng cache từ lần chạy trước. Nếu thêm cache, lớp `apk upgrade` cũ có thể được dùng lại và giữ nguyên package chưa vá.

## Chưa dùng

**Snyk** cần tài khoản và token, nên chưa được thêm vào.
