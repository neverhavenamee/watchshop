variable "aws_account_id" {
  description = "ID of the AWS account used for this project. Nothing runs against any other."
  type        = string

  validation {
    condition     = can(regex("^[0-9]{12}$", var.aws_account_id))
    error_message = "An AWS account ID has 12 digits."
  }
}

variable "region" {
  description = "Region of the state bucket."
  type        = string
  default     = "ap-southeast-1"
}

variable "budget_email" {
  description = "Address that receives the cost alerts."
  type        = string

  validation {
    condition     = can(regex("^[^@ ]+@[^@ ]+\\.[^@ ]+$", var.budget_email))
    error_message = "Give an email address."
  }
}

variable "monthly_budget_usd" {
  description = "Monthly cost that triggers the alerts, in US dollars."
  type        = number
  default     = 20

  validation {
    condition     = var.monthly_budget_usd > 0
    error_message = "The budget must be more than zero."
  }
}
