# 3. Hexagonal architecture in the Java service

Status: accepted

## Decision
Split the service into a framework-free domain (value objects, the `NotificationJob` aggregate, `NotificationPolicy`), application use cases behind ports, and adapters for AMQP, HTTP and JDBC. The wire parser is an anti-corruption layer between the v1 event contract and the domain. ArchUnit tests fail the build if the layers leak.

## Consequences
Business rules are tested without Spring, a database or a broker. Swapping RabbitMQ for another transport, or JDBC for JPA, touches one adapter.
