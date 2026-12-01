# Created here because the deploy role of GitHub is not allowed to create
# namespaces, or to change the labels that enforce these rules.
resource "kubernetes_namespace_v1" "app" {
  metadata {
    name = var.app_namespace

    # The same rules as deploy/kind/namespace.yaml: the cluster rejects pods that
    # run as root, can gain privileges or keep capabilities.
    labels = {
      "pod-security.kubernetes.io/enforce"         = "restricted"
      "pod-security.kubernetes.io/enforce-version" = "v${data.aws_eks_cluster.this.version}"
      # A new pod counts as ready only once the load balancer can reach it, so a
      # rollout does not stop old pods too early.
      "elbv2.k8s.aws/pod-readiness-gate-inject" = "enabled"
    }
  }
}

# Chart versions are updated by hand: Dependabot does not read them. Update the IAM
# policy in ../prod/policies together with this one.
resource "helm_release" "load_balancer_controller" {
  name       = "aws-load-balancer-controller"
  repository = "https://aws.github.io/eks-charts"
  chart      = "aws-load-balancer-controller"
  version    = "3.6.3"
  namespace  = "kube-system"

  atomic  = true
  timeout = 600

  # Region and network are given, because pods cannot ask the node's metadata
  # service for them.
  values = [yamlencode({
    clusterName = var.cluster_name
    region      = var.region
    vpcId       = data.aws_eks_cluster.this.vpc_config[0].vpc_id
    serviceAccount = {
      create = true
      name   = "aws-load-balancer-controller"
    }
  })]
}

resource "helm_release" "external_secrets" {
  name             = "external-secrets"
  repository       = "https://charts.external-secrets.io"
  chart            = "external-secrets"
  version          = "2.15.0"
  namespace        = "external-secrets"
  create_namespace = true

  atomic  = true
  timeout = 600

  # By default the chart can read and write every Secret of the cluster. These
  # values limit it to the namespace of the application. They also leave out the
  # validating webhook, because its certificate controller reads every Secret too.
  # A mistake in an ExternalSecret then shows in its status instead of being
  # rejected when it is applied.
  values = [yamlencode({
    installCRDs                  = true
    scopedNamespace              = var.app_namespace
    scopedRBAC                   = true
    processClusterExternalSecret = false
    processClusterStore          = false
    processPushSecret            = false
    processClusterPushSecret     = false
    processClusterGenerator      = false
    webhook                      = { create = false }
    certController               = { create = false }
    serviceAccount               = { create = true, name = "external-secrets" }
  })]

  # The load balancer controller checks every new Service. Installing both at once
  # can fail while its webhook is still starting.
  depends_on = [
    helm_release.load_balancer_controller,
    kubernetes_namespace_v1.app,
  ]
}
