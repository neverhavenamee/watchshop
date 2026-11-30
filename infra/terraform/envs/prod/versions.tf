terraform {
  required_version = ">= 1.15.0, < 2.0.0"

  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 6.74"
    }
    random = {
      source  = "hashicorp/random"
      version = "~> 3.9"
    }
  }

  # The bucket and its region come from backend.hcl, because the bucket name holds
  # the account ID: terraform init -backend-config=backend.hcl
  backend "s3" {
    key     = "prod/terraform.tfstate"
    encrypt = true
    # Stops two runs from changing the state at once, using a lock object in S3.
    use_lockfile = true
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
      Stack     = "prod"
    }
  }
}
