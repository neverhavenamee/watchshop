# The registry the cluster pulls from. Released images are copied here by digest;
# nothing is rebuilt for production.
resource "aws_ecr_repository" "this" {
  for_each = toset(["api", "migrate", "web"])

  name = "watch-shop/${each.key}"

  # A version tag can never be moved to another image.
  image_tag_mutability = "IMMUTABLE"

  # Deleting this environment also deletes the images. They can be copied again
  # from the release.
  force_delete = true

  image_scanning_configuration {
    scan_on_push = true
  }
}
