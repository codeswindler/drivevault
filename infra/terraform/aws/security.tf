# One customer-managed key encrypts logs, EKS secrets, the database, Redis, the broker's
# secrets and container images. Rotation is on.
resource "aws_kms_key" "main" {
  description             = "${local.name} data encryption"
  enable_key_rotation     = true
  deletion_window_in_days = 30
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Sid       = "AccountAdmin"
        Effect    = "Allow"
        Principal = { AWS = "arn:aws:iam::${local.account_id}:root" }
        Action    = "kms:*"
        Resource  = "*"
      },
      {
        Sid       = "CloudWatchLogs"
        Effect    = "Allow"
        Principal = { Service = "logs.${var.region}.amazonaws.com" }
        Action    = ["kms:Encrypt*", "kms:Decrypt*", "kms:ReEncrypt*", "kms:GenerateDataKey*", "kms:Describe*"]
        Resource  = "*"
      }
    ]
  })
}

variable "account_id" {
  description = "AWS account ID (explicit so planning needs no AWS lookups)."
  type        = string
  default     = "123456789012"
}

locals {
  account_id = var.account_id
}

# Application secrets the chart reads through an existingSecret (synced into the cluster by
# External Secrets Operator). Values are generated here and never appear in code or values.
resource "random_password" "secrets_key" {
  length  = 48
  special = false
}

resource "random_password" "metrics_token" {
  length  = 40
  special = false
}

resource "random_password" "redis_auth" {
  length  = 48
  special = false
}

resource "random_password" "mq" {
  length  = 32
  special = false
}

resource "aws_secretsmanager_secret" "app" {
  name                    = "${local.name}/app"
  kms_key_id              = aws_kms_key.main.arn
  recovery_window_in_days = 30
}

resource "aws_secretsmanager_secret_version" "app" {
  secret_id = aws_secretsmanager_secret.app.id
  secret_string = jsonencode({
    SECRETS_KEY       = random_password.secrets_key.result
    METRICS_TOKEN     = random_password.metrics_token.result
    REDIS_PASSWORD    = random_password.redis_auth.result
    RABBITMQ_USER     = "drivevault"
    RABBITMQ_PASSWORD = random_password.mq.result
  })
}
