# Offline policy checks: `terraform test` plans against a mocked AWS provider, so no
# credentials are needed and nothing is created.
mock_provider "aws" {}

run "staging_plan_is_secure" {
  command = plan

  assert {
    condition     = aws_db_instance.main.publicly_accessible == false && aws_db_instance.main.storage_encrypted
    error_message = "The database must be private and encrypted."
  }
  assert {
    condition     = aws_db_instance.main.deletion_protection && aws_db_instance.main.backup_retention_period >= 7
    error_message = "The loan ledger needs deletion protection and at least 7 days of backups."
  }
  assert {
    condition     = aws_db_instance.main.manage_master_user_password
    error_message = "The database password must be generated and kept in Secrets Manager."
  }
  assert {
    condition     = aws_db_instance.main.engine == "mysql" && anytrue([for p in aws_db_parameter_group.mysql.parameter : p.name == "require_secure_transport" && p.value == "1"])
    error_message = "The MySQL ledger must refuse connections that are not TLS."
  }
  assert {
    condition     = aws_mq_broker.events.publicly_accessible == false
    error_message = "RabbitMQ must not be public."
  }
  assert {
    condition     = aws_elasticache_replication_group.ratelimit.transit_encryption_enabled && aws_elasticache_replication_group.ratelimit.at_rest_encryption_enabled
    error_message = "Redis must be encrypted in transit and at rest."
  }
  assert {
    condition     = alltrue([for r in aws_ecr_repository.app : r.image_tag_mutability == "IMMUTABLE" && r.image_scanning_configuration[0].scan_on_push])
    error_message = "Image tags must be immutable and scanned on push."
  }
  assert {
    condition     = aws_kms_key.main.enable_key_rotation
    error_message = "KMS key rotation must be on."
  }
  assert {
    condition     = !contains(aws_eks_cluster.main.vpc_config[0].public_access_cidrs, "0.0.0.0/0")
    error_message = "The EKS API must not be open to the whole internet."
  }
  assert {
    condition     = aws_db_instance.main.multi_az == false && aws_mq_broker.events.deployment_mode == "SINGLE_INSTANCE"
    error_message = "Staging should use the cheaper single-AZ options."
  }
}

run "production_is_highly_available" {
  command = plan
  variables {
    environment = "production"
  }
  assert {
    condition     = aws_db_instance.main.multi_az && aws_mq_broker.events.deployment_mode == "CLUSTER_MULTI_AZ"
    error_message = "Production needs a multi-AZ database and a clustered broker."
  }
}

run "rejects_unknown_environment" {
  command = plan
  variables {
    environment = "dev-laptop"
  }
  expect_failures = [var.environment]
}
