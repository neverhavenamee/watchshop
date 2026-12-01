output "cluster_name" {
  value = aws_eks_cluster.this.name
}

output "configure_kubectl" {
  value = "aws eks update-kubeconfig --region ${var.region} --name ${aws_eks_cluster.this.name}"
}

output "github_deploy_role_arn" {
  description = "Set as a variable of the production environment on GitHub."
  value       = aws_iam_role.deploy.arn
}

output "github_subject" {
  description = "The only token subject the deploy role accepts."
  value       = local.github_subject
}

output "ecr_repository_urls" {
  value = { for name, repository in aws_ecr_repository.this : name => repository.repository_url }
}

output "database_address" {
  value = aws_db_instance.this.address
}

# Names of secrets, not their values.
output "database_secret_arn" {
  description = "Secrets Manager secret with the database user name and password."
  value       = aws_db_instance.this.master_user_secret[0].secret_arn
}

output "jwt_secret_arn" {
  value = aws_secretsmanager_secret.jwt.arn
}

output "database_subnet_cidrs" {
  description = "The only addresses the API needs to reach for the database."
  value       = aws_subnet.database[*].cidr_block
}
