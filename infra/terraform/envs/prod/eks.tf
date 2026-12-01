# --- Control plane ---------------------------------------------------------

data "aws_iam_policy_document" "cluster_trust" {
  statement {
    actions = ["sts:AssumeRole", "sts:TagSession"]

    principals {
      type        = "Service"
      identifiers = ["eks.amazonaws.com"]
    }
  }
}

resource "aws_iam_role" "cluster" {
  name               = "${var.name}-cluster"
  assume_role_policy = data.aws_iam_policy_document.cluster_trust.json
}

resource "aws_iam_role_policy_attachment" "cluster" {
  role       = aws_iam_role.cluster.name
  policy_arn = "arn:aws:iam::aws:policy/AmazonEKSClusterPolicy"
}

# Kubernetes Secrets are encrypted again with a key of this account. A key costs
# about 1 USD a month.
resource "aws_kms_key" "cluster_secrets" {
  description             = "Encrypts the Kubernetes Secrets of ${var.name}"
  enable_key_rotation     = true
  deletion_window_in_days = 7
}

resource "aws_kms_alias" "cluster_secrets" {
  name          = "alias/${var.name}-eks-secrets"
  target_key_id = aws_kms_key.cluster_secrets.key_id
}

# Created here so that Terraform sets how long logs are kept, and deletes them.
# EKS would otherwise create the group itself and keep everything forever.
resource "aws_cloudwatch_log_group" "cluster" {
  name              = "/aws/eks/${var.name}/cluster"
  retention_in_days = var.log_retention_days
}

resource "aws_eks_cluster" "this" {
  name     = var.name
  version  = var.kubernetes_version
  role_arn = aws_iam_role.cluster.arn

  # Who called the API and what they did.
  enabled_cluster_log_types = ["api", "audit", "authenticator"]

  # The add-ons below are managed here instead.
  bootstrap_self_managed_addons = false

  access_config {
    # Access is given by EKS access entries only, which Terraform can show.
    authentication_mode = "API"
    # Whoever creates the cluster administers it, and installs the add-ons.
    bootstrap_cluster_creator_admin_permissions = true
  }

  encryption_config {
    resources = ["secrets"]

    provider {
      key_arn = aws_kms_key.cluster_secrets.arn
    }
  }

  # At the end of standard support the cluster is upgraded. The alternative,
  # extended support, silently costs six times as much.
  upgrade_policy {
    support_type = "STANDARD"
  }

  vpc_config {
    subnet_ids = aws_subnet.private[*].id

    # Nodes reach the API server inside the VPC.
    endpoint_private_access = true
    # GitHub's runners deploy from outside AWS and have no fixed addresses. Every
    # request still has to be signed with IAM credentials that have an access
    # entry. See docs/threat-model.md.
    endpoint_public_access = true
    public_access_cidrs    = var.cluster_public_access_cidrs
  }

  depends_on = [
    aws_iam_role_policy_attachment.cluster,
    aws_cloudwatch_log_group.cluster,
  ]
}

# --- Nodes -----------------------------------------------------------------

data "aws_iam_policy_document" "node_trust" {
  statement {
    actions = ["sts:AssumeRole"]

    principals {
      type        = "Service"
      identifiers = ["ec2.amazonaws.com"]
    }
  }
}

resource "aws_iam_role" "node" {
  name               = "${var.name}-node"
  assume_role_policy = data.aws_iam_policy_document.node_trust.json
}

# What a node needs to join the cluster, set up pod networking and pull images.
# Pods cannot borrow this role: see the metadata options below.
resource "aws_iam_role_policy_attachment" "node" {
  for_each = toset([
    "AmazonEKSWorkerNodePolicy",
    "AmazonEKS_CNI_Policy",
    "AmazonEC2ContainerRegistryPullOnly",
  ])

  role       = aws_iam_role.node.name
  policy_arn = "arn:aws:iam::aws:policy/${each.key}"
}

resource "aws_launch_template" "node" {
  name_prefix = "${var.name}-node-"

  metadata_options {
    http_endpoint = "enabled"
    # Version 2 only. With one hop, the answer does not reach into a pod, so a
    # compromised pod cannot read the credentials of its node.
    http_tokens                 = "required"
    http_put_response_hop_limit = 1
  }

  block_device_mappings {
    device_name = "/dev/xvda"

    ebs {
      volume_size           = var.node_disk_gib
      volume_type           = "gp3"
      encrypted             = true
      delete_on_termination = true
    }
  }

  # A busy burstable instance (t3 and the other t families) is slowed down instead
  # of being billed for extra CPU. Other types have no CPU credits, and EC2 does
  # not accept the setting for them.
  dynamic "credit_specification" {
    for_each = can(regex("^t[0-9]", var.node_instance_type)) ? ["standard"] : []

    content {
      cpu_credits = credit_specification.value
    }
  }

  tag_specifications {
    resource_type = "instance"
    tags          = { Name = "${var.name}-node" }
  }

  update_default_version = true
}

resource "aws_eks_node_group" "this" {
  cluster_name    = aws_eks_cluster.this.name
  node_group_name = "${var.name}-default"
  node_role_arn   = aws_iam_role.node.arn
  subnet_ids      = aws_subnet.private[*].id

  ami_type       = "AL2023_x86_64_STANDARD"
  instance_types = [var.node_instance_type]
  capacity_type  = "ON_DEMAND"

  scaling_config {
    desired_size = var.node_count
    min_size     = var.node_count
    # Room for one extra node while nodes are being replaced.
    max_size = var.node_count + 1
  }

  update_config {
    max_unavailable = 1
  }

  launch_template {
    id      = aws_launch_template.node.id
    version = aws_launch_template.node.latest_version
  }

  # Without a way out and without the network add-on, nodes never become ready.
  depends_on = [
    aws_iam_role_policy_attachment.node,
    aws_route.private_internet,
    aws_route_table_association.private,
    aws_eks_addon.before_nodes,
  ]
}

# --- Add-ons ---------------------------------------------------------------

# No version is given, so EKS picks its default for the cluster version.
resource "aws_eks_addon" "before_nodes" {
  for_each = {
    # EKS does not enforce NetworkPolicy unless this is switched on. Without it
    # the policies of the chart exist and block nothing.
    vpc-cni                = jsonencode({ enableNetworkPolicy = "true" })
    kube-proxy             = null
    eks-pod-identity-agent = null
  }

  cluster_name         = aws_eks_cluster.this.name
  addon_name           = each.key
  configuration_values = each.value
}

# Runs as ordinary pods, so it needs nodes to become healthy.
resource "aws_eks_addon" "coredns" {
  cluster_name = aws_eks_cluster.this.name
  addon_name   = "coredns"

  depends_on = [aws_eks_node_group.this]
}
