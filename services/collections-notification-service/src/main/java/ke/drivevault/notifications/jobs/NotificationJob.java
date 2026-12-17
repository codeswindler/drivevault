package ke.drivevault.notifications.jobs;

import java.time.OffsetDateTime;
import java.util.Map;
import java.util.UUID;

/** A durable request to notify someone. PENDING means "queued for a future sender", not "sent". */
public record NotificationJob(
        long id,
        UUID eventId,
        String eventType,
        String recipientType,
        Long customerId,
        long loanId,
        String template,
        String channel,
        String status,
        Map<String, Object> params,
        OffsetDateTime occurredAt,
        OffsetDateTime createdAt) {
}
