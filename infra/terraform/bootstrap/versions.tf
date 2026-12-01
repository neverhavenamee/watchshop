# Run once per AWS account, before anything else. Its own state stays in a local
# file, because the bucket for remote state does not exist yet.
terraform {
  required_version = ">= 1.15.0, < 2.0.0"

  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 6.74"
    }
  }
}

provider "aws" {
  region = var.region

  # Stops every command when the credentials belong to another account.
  allowed_account_ids = [var.aws_account_id]

  default_tags {
    tags = {
      Project   = "watch-shop"
      ManagedBy = "terraform"
      Stack     = "bootstrap"
    }
  }
}
