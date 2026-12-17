package ke.drivevault.notifications.domain;

import java.time.OffsetDateTime;
import java.util.Map;
import java.util.UUID;

/**
 * Aggregate: a durable request to tell someone about a loan event. Exactly one job
 * exists per event (the event ID is its natural key). Status is PENDING until a
 * delivery provider exists; this service never marks anything as delivered.
 */
public record NotificationJob(
        Long id,
        UUID eventId,
        EventType eventType,
        long aggregateId,
        String correlationId,
        Recipient recipient,
        LoanReference loan,
        NotificationTemplate template,
        Channel channel,
        Status status,
        Map<String, Object> params,
        OffsetDateTime occurredAt,
        OffsetDateTime createdAt) {

    public enum Recipient { BORROWER, STAFF }

    public enum Channel { SMS }

    public enum Status { PENDING }

    public NotificationJob {
        params = Map.copyOf(params);
    }
}
