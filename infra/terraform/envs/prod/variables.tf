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

variable "kubernetes_version" {
  description = "Minor version of the cluster. Check its end of standard support before applying."
  type        = string
  default     = "1.35"
}

variable "cluster_public_access_cidrs" {
  description = "Addresses allowed to reach the Kubernetes API from the internet. GitHub's runners need all of them."
  type        = list(string)
  default     = ["0.0.0.0/0"]
}

variable "node_instance_type" {
  description = "x86_64 type of the nodes. An account on the AWS Free plan may only use some types; list them with: aws ec2 describe-instance-types --filters Name=free-tier-eligible,Values=true"
  type        = string
  default     = "c7i-flex.large"
}

variable "node_count" {
  type    = number
  default = 2

  validation {
    condition     = var.node_count >= 1 && var.node_count <= 4 && floor(var.node_count) == var.node_count
    error_message = "Use 1 to 4 nodes. Every node costs money by the hour."
  }
}

variable "node_disk_gib" {
  type    = number
  default = 20
}

variable "log_retention_days" {
  description = "How long the control plane logs are kept."
  type        = number
  default     = 7
}

variable "database_engine_version" {
  description = "PostgreSQL major version."
  type        = string
  default     = "18"
}

variable "database_instance_class" {
  type    = string
  default = "db.t4g.micro"
}

variable "database_deletion_protection" {
  description = "Refuse to delete the database. Switch on before keeping real data."
  type        = bool
  default     = false
}

variable "github_owner" {
  type    = string
  default = "neverhavenamee"
}

variable "github_owner_id" {
  description = "Numeric ID of the owner: https://api.github.com/repos/<owner>/<repository>, owner.id."
  type        = number
  default     = 89091479
}

variable "github_repository" {
  type    = string
  default = "watchshop"
}

variable "github_repository_id" {
  description = "Numeric ID of the repository, from the same address, id."
  type        = number
  default     = 1478007659
}

variable "github_environment" {
  description = "GitHub environment whose jobs may take the deploy role."
  type        = string
  default     = "production"

  validation {
    condition     = can(regex("^[A-Za-z0-9_-]+$", var.github_environment))
    error_message = "Give the exact environment name, without wildcards."
  }
}

variable "app_namespace" {
  description = "The only namespace the deploy role can change."
  type        = string
  default     = "watch-shop"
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
