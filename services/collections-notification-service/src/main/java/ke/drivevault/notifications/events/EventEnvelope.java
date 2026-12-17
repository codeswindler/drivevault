package ke.drivevault.notifications.events;

import java.time.OffsetDateTime;
import java.util.Map;
import java.util.UUID;

/**
 * Version 1 of the DriveVault loan lifecycle event envelope.
 * Produced by the loan API's transactional outbox (artifacts/api-server/src/lib/events.ts).
 */
public record EventEnvelope(
        UUID eventId,
        String eventType,
        int schemaVersion,
        String aggregateType,
        String aggregateId,
        OffsetDateTime occurredAt,
        String correlationId,
        Map<String, Object> payload) {
}
