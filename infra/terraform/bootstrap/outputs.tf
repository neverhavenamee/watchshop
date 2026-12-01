output "state_bucket" {
  description = "Put this in backend.hcl of the other Terraform directories."
  value       = aws_s3_bucket.state.bucket
}

output "state_region" {
  value = var.region
}
