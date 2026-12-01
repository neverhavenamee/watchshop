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
