# Lets a GitHub Actions job deploy without any stored access key. The job asks
# GitHub for a short-lived signed token, and AWS exchanges it for temporary
# credentials of the role below.

locals {
  # Only jobs of this repository that use this environment. The environment is
  # where the required reviewer and the tag rule are set on GitHub.
  #
  # Repositories created after 15 July 2026 put the numeric IDs in the subject,
  # so that a new owner of an old name does not match. GitHub documents this form
  # for branches; the environment part follows the same pattern and has to be
  # confirmed by the first deployment.
  github_subject = join("", [
    "repo:${var.github_owner}@${var.github_owner_id}",
    "/${var.github_repository}@${var.github_repository_id}",
    ":environment:${var.github_environment}",
  ])
}

# One per account and issuer.
resource "aws_iam_openid_connect_provider" "github" {
  url            = "https://token.actions.githubusercontent.com"
  client_id_list = ["sts.amazonaws.com"]
}

data "aws_iam_policy_document" "deploy_trust" {
  statement {
    actions = ["sts:AssumeRoleWithWebIdentity"]

    principals {
      type        = "Federated"
      identifiers = [aws_iam_openid_connect_provider.github.arn]
    }

    # Both are exact matches. A missing or wildcard condition on the subject would
    # let other repositories take this role.
    condition {
      test     = "StringEquals"
      variable = "token.actions.githubusercontent.com:aud"
      values   = ["sts.amazonaws.com"]
    }

    condition {
      test     = "StringEquals"
      variable = "token.actions.githubusercontent.com:sub"
      values   = [local.github_subject]
    }
  }
}

resource "aws_iam_role" "deploy" {
  name                 = "${var.name}-github-deploy"
  assume_role_policy   = data.aws_iam_policy_document.deploy_trust.json
  max_session_duration = 3600
}

data "aws_iam_policy_document" "deploy" {
  # AWS does not support limiting this action to a repository.
  statement {
    sid       = "RegistryLogin"
    actions   = ["ecr:GetAuthorizationToken"]
    resources = ["*"]
  }

  statement {
    sid = "PushAndReadImages"
    actions = [
      "ecr:BatchCheckLayerAvailability",
      "ecr:BatchGetImage",
      "ecr:CompleteLayerUpload",
      "ecr:DescribeImages",
      "ecr:GetDownloadUrlForLayer",
      "ecr:InitiateLayerUpload",
      "ecr:PutImage",
      "ecr:UploadLayerPart",
    ]
    resources = [for repository in aws_ecr_repository.this : repository.arn]
  }

  # Enough to write a kubeconfig. What the role may do inside the cluster is set
  # by the access entry below.
  statement {
    sid       = "FindTheCluster"
    actions   = ["eks:DescribeCluster"]
    resources = [aws_eks_cluster.this.arn]
  }
}

resource "aws_iam_role_policy" "deploy" {
  name   = "deploy"
  role   = aws_iam_role.deploy.id
  policy = data.aws_iam_policy_document.deploy.json
}

resource "aws_eks_access_entry" "deploy" {
  cluster_name  = aws_eks_cluster.this.name
  principal_arn = aws_iam_role.deploy.arn
  type          = "STANDARD"
}

# Changes in one namespace only: it cannot create namespaces, change roles or touch
# cluster-wide objects. It can read the Secrets of that namespace, which Helm needs
# for its release records.
resource "aws_eks_access_policy_association" "deploy" {
  cluster_name  = aws_eks_cluster.this.name
  principal_arn = aws_iam_role.deploy.arn
  policy_arn    = "arn:aws:eks::aws:cluster-access-policy/AmazonEKSEditPolicy"

  access_scope {
    type       = "namespace"
    namespaces = [var.app_namespace]
  }

  depends_on = [aws_eks_access_entry.deploy]
}
