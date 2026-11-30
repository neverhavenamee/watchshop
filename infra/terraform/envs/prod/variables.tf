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

variable "name" {
  description = "Prefix of the resource names, and the name of the cluster."
  type        = string
  default     = "watch-shop-prod"
}

variable "vpc_cidr" {
  description = "Address range of the network. The subnets are cut out of it."
  type        = string
  default     = "10.20.0.0/16"

  validation {
    condition     = can(cidrsubnet(var.vpc_cidr, 8, 0)) && endswith(var.vpc_cidr, "/16")
    error_message = "Give a /16 range such as 10.20.0.0/16."
  }
}
