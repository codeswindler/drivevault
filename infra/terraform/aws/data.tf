# Data services live in private subnets and accept traffic only from the EKS cluster.

resource "aws_security_group" "data" {
  name        = "${local.name}-data"
  description = "MySQL, RabbitMQ and Redis: reachable from EKS only"
  vpc_id      = aws_vpc.main.id
}

resource "aws_vpc_security_group_ingress_rule" "data_from_eks" {
  for_each                     = { mysql = 3306, amqps = 5671, redis = 6379 }
  security_group_id            = aws_security_group.data.id
  referenced_security_group_id = aws_eks_cluster.main.vpc_config[0].cluster_security_group_id
  ip_protocol                  = "tcp"
  from_port                    = each.value
  to_port                      = each.value
  description                  = "${each.key} from EKS"
}

# ---- MySQL 8.4 (the loan ledger: the system of record) ----
resource "aws_db_subnet_group" "main" {
  name       = local.name
  subnet_ids = aws_subnet.private[*].id
}

resource "aws_db_parameter_group" "mysql" {
  name   = "${local.name}-mysql84"
  family = "mysql8.4"
  parameter {
    name  = "require_secure_transport" # TLS only
    value = "1"
  }
  parameter {
    name  = "tls_version"
    value = "TLSv1.2,TLSv1.3"
  }
  parameter {
    name  = "slow_query_log"
    value = "1"
  }
  parameter {
    name  = "long_query_time"
    value = "1"
  }
  parameter {
    name  = "time_zone"
    value = "UTC"
  }
}

resource "aws_db_instance" "main" {
  identifier                          = local.name
  engine                              = "mysql"
  engine_version                      = "8.4"
  instance_class                      = var.db_instance_class
  allocated_storage                   = 50
  max_allocated_storage               = 200
  storage_type                        = "gp3"
  storage_encrypted                   = true
  kms_key_id                          = aws_kms_key.main.arn
  db_name                             = "drivevault"
  username                            = "drivevault_admin"
  manage_master_user_password         = true # generated and rotated in Secrets Manager
  master_user_secret_kms_key_id       = aws_kms_key.main.arn
  iam_database_authentication_enabled = true
  db_subnet_group_name                = aws_db_subnet_group.main.name
  vpc_security_group_ids              = [aws_security_group.data.id]
  parameter_group_name                = aws_db_parameter_group.mysql.name
  publicly_accessible                 = false
  multi_az                            = var.environment == "production"
  backup_retention_period             = 14
  deletion_protection                 = true
  skip_final_snapshot                 = false
  final_snapshot_identifier           = "${local.name}-final"
  copy_tags_to_snapshot               = true
  performance_insights_enabled        = true
  performance_insights_kms_key_id     = aws_kms_key.main.arn
  auto_minor_version_upgrade          = true
  enabled_cloudwatch_logs_exports     = ["error", "slowquery"]
}

# ---- RabbitMQ (Amazon MQ): loan events between the API and the notification service ----
resource "aws_mq_broker" "events" {
  broker_name                = local.name
  engine_type                = "RabbitMQ"
  engine_version             = "4.2"
  host_instance_type         = var.environment == "production" ? "mq.m7g.large" : "mq.m7g.medium"
  deployment_mode            = var.environment == "production" ? "CLUSTER_MULTI_AZ" : "SINGLE_INSTANCE"
  publicly_accessible        = false
  subnet_ids                 = var.environment == "production" ? aws_subnet.private[*].id : [aws_subnet.private[0].id]
  security_groups            = [aws_security_group.data.id]
  auto_minor_version_upgrade = true

  encryption_options {
    use_aws_owned_key = false
    kms_key_id        = aws_kms_key.main.arn
  }

  logs {
    general = true
  }

  user {
    username = "drivevault"
    password = random_password.mq.result
  }
}

# ---- Redis-compatible cache (ElastiCache Valkey): shared rate limits ----
resource "aws_elasticache_subnet_group" "main" {
  name       = local.name
  subnet_ids = aws_subnet.private[*].id
}

resource "aws_elasticache_replication_group" "ratelimit" {
  replication_group_id       = "${local.name}-rl"
  description                = "DriveVault rate-limit counters"
  engine                     = "valkey"
  engine_version             = "8.1"
  node_type                  = "cache.t4g.small"
  num_cache_clusters         = 2
  automatic_failover_enabled = true
  multi_az_enabled           = true
  subnet_group_name          = aws_elasticache_subnet_group.main.name
  security_group_ids         = [aws_security_group.data.id]
  at_rest_encryption_enabled = true
  kms_key_id                 = aws_kms_key.main.arn
  transit_encryption_enabled = true
  auth_token                 = random_password.redis_auth.result
  snapshot_retention_limit   = 0 # counters only; nothing worth restoring
}

# ---- Container images ----
resource "aws_ecr_repository" "app" {
  for_each             = toset(["api", "api-migrate", "portal", "notification-service"])
  name                 = "drivevault/${each.key}"
  image_tag_mutability = "IMMUTABLE"
  image_scanning_configuration {
    scan_on_push = true
  }
  encryption_configuration {
    encryption_type = "KMS"
    kms_key         = aws_kms_key.main.arn
  }
}

resource "aws_ecr_lifecycle_policy" "app" {
  for_each   = aws_ecr_repository.app
  repository = each.value.name
  policy = jsonencode({
    rules = [{
      rulePriority = 1
      description  = "Keep the last 30 images"
      selection    = { tagStatus = "any", countType = "imageCountMoreThan", countNumber = 30 }
      action       = { type = "expire" }
    }]
  })
}
