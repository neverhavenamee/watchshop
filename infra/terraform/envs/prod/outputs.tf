output "cluster_name" {
  value = aws_eks_cluster.this.name
}

output "configure_kubectl" {
  value = "aws eks update-kubeconfig --region ${var.region} --name ${aws_eks_cluster.this.name}"
}

output "ecr_repository_urls" {
  value = { for name, repository in aws_ecr_repository.this : name => repository.repository_url }
}

output "database_subnet_cidrs" {
  description = "The only addresses the API needs to reach for the database."
  value       = aws_subnet.database[*].cidr_block
}
