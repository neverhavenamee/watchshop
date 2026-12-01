variable "aws_account_id" {
  description = "ID of the AWS account used for this project. Nothing runs against any other."
  type        = string

  validation {
    condition     = can(regex("^[0-9]{12}$", var.aws_account_id))
    error_message = "An AWS account ID has 12 digits."
  }
}

variable "region" {
  type    = string
  default = "ap-southeast-1"

  # The certificates that prove the database is genuine differ per region.
  validation {
    condition     = fileexists("${path.module}/certs/rds-${var.region}.crt")
    error_message = "First save https://truststore.pki.rds.amazonaws.com/<region>/<region>-bundle.pem as certs/rds-<region>.crt."
  }
}

variable "cluster_name" {
  description = "The name used in ../prod."
  type        = string
  default     = "watch-shop-prod"
}

variable "app_namespace" {
  description = "Namespace of the application. The same value as in ../prod."
  type        = string
  default     = "watch-shop"
}
