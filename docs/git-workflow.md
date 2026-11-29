# Quy trình Git

## Branch

```
feat/xyz ──PR──▶ dev ──PR──▶ main
```

| Branch | Vai trò | Nhận thay đổi từ |
|---|---|---|
| `main` | Bản sẵn sàng phát hành, phải luôn chạy được | Pull Request từ `dev` hoặc hotfix |
| `dev` | Gộp và kiểm tra các thay đổi | Pull Request từ branch tính năng |
| Branch tính năng | Làm một việc, tách từ `dev` | |

- Sau lần khởi tạo repository, mọi thay đổi đi qua branch riêng và Pull Request.
- Tên branch tính năng có dạng `<nhóm>/<mô-tả-ngắn>`, ví dụ `feat/auth`, `ci/api-checks`, `infra/aws-terraform`.
- `main` là branch mặc định trên GitHub, nên khi mở Pull Request từ branch tính năng phải **chọn base là `dev`**.

## Commit message

Theo dạng `<type>(<scope>): <description>`.

| Type | Dùng cho |
|---|---|
| `feat` | Tính năng mới |
| `fix` | Sửa lỗi |
| `docs` | Tài liệu |
| `style` | Định dạng, không đổi logic |
| `refactor` | Sắp xếp lại code |
| `test` | Thêm hoặc sửa test |
| `build` | Hệ thống build hoặc thư viện |
| `ci` | Cấu hình CI/CD |
| `chore` | Việc bảo trì |
| `perf` | Hiệu năng |
| `security` | Thay đổi liên quan đến bảo mật |

- `scope` là phần bị ảnh hưởng, ví dụ `api`, `web`, `auth`, `github`.
- Phần mô tả viết bằng tiếng Anh, mệnh lệnh ngắn gọn, chữ thường, không có dấu chấm cuối.
- Cả dòng tiêu đề dưới 72 ký tự.
- Không thêm dòng `Co-Authored-By`.
- Mô tả cụ thể, tránh `update code`, `fix stuff`, `changes`.

| Đúng | Sai |
|---|---|
| `feat(api): add liveness endpoint` | `add liveness endpoint` |
| `fix(auth): reject expired tokens` | `Fixed bug.` |

Mỗi commit chỉ chứa một thay đổi logic.

## Trước khi commit

1. Xem `git status` và `git diff`.
2. Stage từng file, không dùng `git add .`.
3. Kiểm tra không có `.env`, mật khẩu, token hoặc private key.
4. Chạy lint và test nếu có.
5. Xem lại `git diff --staged`.

Repository này công khai. Nếu một secret đã bị push, hãy **thu hồi hoặc đổi nó ngay**. Xóa file ở commit sau không xóa secret khỏi lịch sử.

## Pull Request

1. Tạo branch từ `dev` mới nhất.
2. Push branch và mở Pull Request vào `dev`.
3. Chờ các check CI đạt (có từ giai đoạn 2).
4. Merge bằng **Create a merge commit** để giữ các commit nhỏ. Không dùng squash.
5. Khi `dev` sẵn sàng, mở Pull Request từ `dev` vào `main`, chờ CI và cũng dùng **Create a merge commit**. Squash ở bước này làm hai branch lệch lịch sử.

Sau bước 5, `main` có thêm một merge commit mà `dev` không có. Điều này bình thường.

**Hotfix:** tách branch từ `main`, mở Pull Request vào `main`, sau đó mở Pull Request đưa `main` về `dev`.

**Tag phát hành** chỉ tạo trên `main`.

## Bảo vệ `main` và `dev`

Tạo ruleset trên GitHub cho cả hai branch: chặn xóa, chặn force push và bắt buộc Pull Request. Thêm check bắt buộc khi đã có CI.

Phải bật chặn xóa cho `dev` **trước** Pull Request `dev` → `main` đầu tiên. Repository tự xóa branch nguồn sau khi merge, và ở Pull Request này branch nguồn là `dev`.

## Sau khi merge

GitHub tự xóa branch tính năng trên remote. Dọn branch trên máy:

```bash
git switch dev
git pull --ff-only
git branch -d <branch>
git fetch --prune
```

`git branch -d` từ chối xóa branch chưa được merge. Chỉ dùng `-D` khi chắc chắn không cần các commit trên branch đó.
