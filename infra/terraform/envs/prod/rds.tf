resource "aws_db_subnet_group" "this" {
  name       = var.name
  subnet_ids = aws_subnet.database[*].id
}

# No outgoing rules: the database never has to start a connection.
resource "aws_security_group" "database" {
  name        = "${var.name}-database"
  description = "PostgreSQL, reachable from the cluster only"
  vpc_id      = aws_vpc.this.id

  tags = { Name = "${var.name}-database" }
}

# The security group EKS gives to the nodes, and with the default pod networking to
# every pod on them. Which pod may connect is limited by the NetworkPolicies of the
# chart.
resource "aws_vpc_security_group_ingress_rule" "database_from_cluster" {
  security_group_id            = aws_security_group.database.id
  description                  = "PostgreSQL from cluster nodes and pods"
  referenced_security_group_id = aws_eks_cluster.this.vpc_config[0].cluster_security_group_id
  ip_protocol                  = "tcp"
  from_port                    = 5432
  to_port                      = 5432
}

resource "aws_db_instance" "this" {
  identifier = var.name

  engine = "postgres"
  # Major version only: RDS picks the minor version and applies later ones. The
  # same major version as docker-compose.yml and the local cluster.
  engine_version             = var.database_engine_version
  auto_minor_version_upgrade = true
  instance_class             = var.database_instance_class

  allocated_storage = 20
  storage_type      = "gp3"
  storage_encrypted = true

  db_name  = "watchshop"
  username = "watchshop"
  # RDS creates the password and keeps it in Secrets Manager, so it appears in no
  # file and not in the Terraform state. RDS also rotates it, by default every 7
  # days: whatever connects has to read it again.
  manage_master_user_password = true

  db_subnet_group_name   = aws_db_subnet_group.this.name
  vpc_security_group_ids = [aws_security_group.database.id]
  publicly_accessible    = false
  multi_az               = false

  # One day of automatic backups, to recover from a mistake during a session.
  backup_retention_period = 1

  # This is a learning environment that is destroyed after use. destroy deletes the
  # data for good: no final snapshot is taken. Real data needs both of these the
  # other way round.
  skip_final_snapshot = true
  deletion_protection = var.database_deletion_protection

  apply_immediately = true
}

# --- JWT signing key -------------------------------------------------------

# "ephemeral": generated during a run and never stored in the plan or the state.
ephemeral "random_password" "jwt" {
  length  = 64
  special = false
}

resource "aws_secretsmanager_secret" "jwt" {
  name        = "${var.name}/jwt-secret"
  description = "Signing key of the login tokens"

  # Deleted at once, so that the same name can be used when the environment is
  # created again. A deleted key only means that everyone has to sign in again.
  recovery_window_in_days = 0
}

resource "aws_secretsmanager_secret_version" "jwt" {
  secret_id = aws_secretsmanager_secret.jwt.id

  # Write-only: sent to AWS and kept out of the state. It is written again only
  # when the version number below changes; raise it to replace the key.
  secret_string_wo         = ephemeral.random_password.jwt.result
  secret_string_wo_version = 1
}
