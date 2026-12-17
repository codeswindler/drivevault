output "cluster_name" {
  value = aws_eks_cluster.main.name
}

output "database_endpoint" {
  value = aws_db_instance.main.address
}

output "database_master_secret_arn" {
  description = "Secrets Manager secret holding the generated master password"
  value       = aws_db_instance.main.master_user_secret[0].secret_arn
}

output "rabbitmq_amqps_endpoint" {
  value = aws_mq_broker.events.instances[0].endpoints[0]
}

output "redis_endpoint" {
  value = aws_elasticache_replication_group.ratelimit.primary_endpoint_address
}

output "app_secret_arn" {
  value = aws_secretsmanager_secret.app.arn
}

output "ecr_repositories" {
  value = { for k, r in aws_ecr_repository.app : k => r.repository_url }
}
