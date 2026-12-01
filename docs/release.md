# Phát hành và xác minh

Đẩy một tag phiên bản lên GitHub sẽ chạy workflow [release.yml](../.github/workflows/release.yml) và đưa ba image lên GitHub Container Registry (GHCR):

| Image | Dùng để |
|---|---|
| `ghcr.io/neverhavenamee/watchshop/api` | Chạy API |
| `ghcr.io/neverhavenamee/watchshop/migrate` | Áp dụng migration rồi thoát |
| `ghcr.io/neverhavenamee/watchshop/web` | nginx phục vụ web và chuyển `/api` đến API |

## Đánh phiên bản

Dùng [Semantic Versioning](https://semver.org/lang/vi/). Tag có dạng `vMAJOR.MINOR.PATCH`:

| Phần | Tăng khi | Ví dụ |
|---|---|---|
| MAJOR | Thay đổi làm bên đang dùng bị lỗi | `v1.4.2` → `v2.0.0` |
| MINOR | Thêm tính năng, vẫn tương thích | `v1.4.2` → `v1.5.0` |
| PATCH | Sửa lỗi, vá bảo mật | `v1.4.2` → `v1.4.3` |

Khi còn `0.x`, thay đổi không tương thích chỉ cần tăng MINOR. Bản chạy thử có hậu tố như `v0.2.0-rc.1`.

- Ba image luôn dùng chung một phiên bản. Tên image tag là tên git tag bỏ chữ `v`.
- Không có tag `latest`.
- **Một phiên bản đã phát hành không bao giờ được thay.** Không xóa hay di chuyển git tag. Khi cần sửa, phát hành phiên bản mới.
- Số `version` trong `package.json` không được dùng khi phát hành.

## Pipeline làm gì

| Bước | Nội dung | Quyền ghi |
|---|---|---|
| Kiểm tra tag | Đúng dạng phiên bản và trỏ đến commit nằm trên `main` | Không |
| Chạy lại test | API CI, Web CI, Docker CI trên đúng commit được gắn tag | Không |
| Build and scan | Build, quét Trivy, tạo SBOM, lưu image thành file | Không |
| Publish | Nạp đúng file đã quét, push, ký, tạo chứng thực, tự xác minh lại | `packages`, `id-token`, `attestations` |

- `Publish` chỉ bắt đầu khi **cả ba** image qua cổng quét. Cổng và cách khai ngoại lệ giống trên Pull Request: [security-policy.md](security-policy.md).
- Build chạy mã của thư viện, ví dụ install script của npm, nên job đó không có quyền ghi. Job `Publish` không build gì.
- Trước khi push, [push-image.sh](../.github/scripts/push-image.sh) kiểm tra phiên bản chưa tồn tại. Nếu không kiểm tra được, nó cũng dừng.

Mỗi image được gắn theo **digest**:

| Thứ được gắn | Trả lời câu hỏi |
|---|---|
| Chữ ký cosign (keyless) | Image này có phải do workflow phát hành của repository này đưa lên không? |
| Provenance (SLSA) | Image được tạo từ commit nào, bởi lần chạy workflow nào? |
| SBOM (CycloneDX) | Trong image có những package nào? |

Ký keyless không dùng khóa bí mật nào phải cất giữ. GitHub cấp token ngắn hạn chứng minh workflow đang chạy, và Sigstore cấp chứng chỉ ngắn hạn cho danh tính đó. Việc ký được ghi vào nhật ký công khai Rekor, trong đó có tên repository, workflow và tag.

## Cách phát hành

1. Merge mọi thay đổi vào `main` và chờ các check trên `main` đạt.
2. Cập nhật `main` trên máy rồi tạo và push tag:

```bash
git switch main
git pull --ff-only
git tag -a v0.1.0 -m "v0.1.0"
git push origin v0.1.0
```

3. Theo dõi workflow **Release** trong tab Actions. Digest của từng image nằm ở phần tóm tắt của lần chạy.

Chỉ push một tag mỗi lần. Không dùng `git push --tags`, vì nó đẩy mọi tag đang có trên máy.

### Cấu hình trên GitHub (làm một lần)

- **Bảo vệ tag:** **Settings → Rules → Rulesets → New tag ruleset**, áp dụng cho `v*`, bật **Restrict updates** và **Restrict deletions**.
- **Hiển thị package:** package mới trên GHCR mặc định là riêng tư. Sau lần phát hành đầu, mở từng package → **Package settings → Change visibility → Public**. Việc chuyển sang public không đảo ngược được.

## Xác minh một image

Lấy digest từ phần tóm tắt của lần chạy, hoặc:

```bash
docker buildx imagetools inspect ghcr.io/neverhavenamee/watchshop/api:0.1.0
```

Chạy trong Git Bash, thay `<digest>` (dạng `sha256:...`) và phiên bản. Lệnh dưới dành cho package public.

```bash
cosign="ghcr.io/sigstore/cosign/cosign@sha256:0f06154836d2de34f887a5c273506d52ca43edaa1d9e53e6510fa78a48f69c2d"
image="ghcr.io/neverhavenamee/watchshop/api@<digest>"
identity="https://github.com/neverhavenamee/watchshop/.github/workflows/release.yml@refs/tags/v0.1.0"
issuer="https://token.actions.githubusercontent.com"

# Chữ ký
docker run --rm "$cosign" verify "$image" \
  --certificate-identity "$identity" --certificate-oidc-issuer "$issuer"

# Provenance
docker run --rm "$cosign" verify-attestation "$image" --type slsaprovenance1 \
  --certificate-identity "$identity" --certificate-oidc-issuer "$issuer" > /dev/null

# SBOM
docker run --rm "$cosign" verify-attestation "$image" --type cyclonedx \
  --certificate-identity "$identity" --certificate-oidc-issuer "$issuer" > /dev/null
```

Cả ba lệnh phải kết thúc thành công. `--certificate-identity` là phần quan trọng nhất: nếu bỏ nó hoặc dùng biểu thức khớp mọi thứ, chữ ký của **bất kỳ ai** cũng được chấp nhận. Nên thử đổi phiên bản trong `identity` để thấy lệnh bị từ chối.

Khi triển khai, dùng image theo digest (`...@sha256:...`) đã xác minh, không dùng theo tag.

## Khi phát hành bị lỗi

| Lỗi ở đâu | Đã có gì trên GHCR | Cách xử lý |
|---|---|---|
| Kiểm tra tag, test, hoặc Build and scan | Chưa có gì | Lỗi tạm thời (mạng, tải dữ liệu lỗ hổng): **Re-run failed jobs**. Lỗi thật: sửa bằng Pull Request, rồi gắn **tag mới** |
| Publish, trước khi push | Image đó chưa có | **Re-run failed jobs** trong vòng 1 ngày (file image chỉ được giữ 1 ngày) |
| Publish, sau khi push | Có image, có thể thiếu chữ ký hoặc chứng thực | Chạy lại sẽ bị từ chối vì phiên bản đã tồn tại. Coi phiên bản này là hỏng và phát hành phiên bản PATCH mới |

Một phiên bản chỉ dùng được khi workflow Release **xanh toàn bộ**. Sau đó workflow [Staging](staging.md) tự chạy trên phiên bản vừa phát hành; chỉ triển khai nó ở nơi khác, ví dụ [lên EKS](deploy-eks.md), khi Staging cũng xanh.

## Giới hạn

- Kiểm tra "tag nằm trên `main`" nằm trong chính commit được gắn tag. Nó chặn được nhầm lẫn, **không chặn được người có quyền ghi** gắn tag vào một commit đã sửa workflow. Chữ ký chứng minh image do `release.yml` ở tag đó tạo ra, không chứng minh mã đã được review.
- Release build lại image từ mã nguồn, không dùng lại image đã quét trên Pull Request. Do [bản vá tạm của image web](security-policy.md#bản-vá-tạm-trong-image-web), hai lần build có thể khác nhau. Vì vậy release quét lại đúng image sẽ phát hành.
- Ai có quyền ghi package vẫn có thể ghi đè một image tag bằng tay. Chữ ký gắn với digest, nên hãy triển khai theo digest.
- SBOM liệt kê những gì Trivy nhận ra. File được chép vào image mà không qua trình quản lý package có thể không xuất hiện.
- Image chỉ được build cho `linux/amd64`.
