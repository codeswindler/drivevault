# 1. Transactional outbox for loan events

Status: accepted

## Context
Payments, reversals and approvals must reach the notification service, but a payment must never fail or wait because RabbitMQ is down, and an event must never be published for a change that rolled back.

## Decision
Write each event to `outbox_events` in the same MySQL (InnoDB) transaction as the ledger change. A relay in the API publishes pending rows with publisher confirms and `mandatory` routing, and marks a row published only after the broker acknowledges it and routed it. Failures back off exponentially (capped at 5 minutes) and stay pending. Rows are claimed with `FOR UPDATE SKIP LOCKED` so several API instances can relay safely.

## Consequences
Delivery is at least once, so consumers must be idempotent (ADR 2). Events lag commits by up to one poll interval. A growing backlog is visible as a metric and an alert.
