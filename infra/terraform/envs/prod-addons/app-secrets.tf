# What the application needs before it can be installed: its Secret, filled from
# Secrets Manager, and the certificates that prove the database is the real one.
# They are made here, by an administrator, so the deploy role of GitHub needs no
# right on External Secrets' objects. They also have to exist before Helm starts
# the application's migration job.

# Only names and addresses are read, never a secret value.
data "aws_db_instance" "this" {
  db_instance_identifier = var.cluster_name
}

data "aws_secretsmanager_secret" "jwt" {
  name = "${var.cluster_name}/jwt-secret"
}

# A chart of this repository, because Terraform's Kubernetes provider cannot plan
# custom resources before their definitions exist in the cluster.
resource "helm_release" "app_secrets" {
  name      = "app-secrets"
  chart     = "${path.module}/charts/app-secrets"
  namespace = kubernetes_namespace_v1.app.metadata[0].name

  atomic  = true
  timeout = 300

  values = [yamlencode({
    region = var.region
    database = {
      host      = data.aws_db_instance.this.address
      port      = data.aws_db_instance.this.port
      name      = data.aws_db_instance.this.db_name
      secretArn = data.aws_db_instance.this.master_user_secret[0].secret_arn
      # Public certificates from https://truststore.pki.rds.amazonaws.com,
      # downloaded on 2026-12-01.
      ca = file("${path.module}/certs/rds-${var.region}.crt")
    }
    jwtSecretName = data.aws_secretsmanager_secret.jwt.name
  })]

  depends_on = [helm_release.external_secrets]
}
