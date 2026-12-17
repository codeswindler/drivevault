# 6. Kubernetes packaging and AWS target

Status: accepted

## Decision
Package the system as one Helm chart: non-root images with read-only root filesystems, probes, disruption budgets, an autoscaler for the API, and default-deny network policies. Schema migration runs as an init container. Local clusters get in-chart PostgreSQL, RabbitMQ and Redis; real environments use managed services (RDS, Amazon MQ, ElastiCache) defined in Terraform, with secrets in Secrets Manager synced by External Secrets.

## Consequences
The same chart runs on k3s and EKS. The Terraform is validated and policy-tested offline in CI and has never been applied; applying it would create billable resources and needs an AWS account decision.
