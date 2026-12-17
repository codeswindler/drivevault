package ke.drivevault.notifications.adapter.in.web;

import java.time.OffsetDateTime;
import java.util.Map;
import java.util.UUID;

import io.swagger.v3.oas.annotations.media.Schema;
import ke.drivevault.notifications.domain.NotificationJob;

/** Public representation of a job (decoupled from the domain model). */
@Schema(name = "NotificationJob", description = "A queued notification. PENDING means queued for a future sender; nothing has been delivered.")
public record NotificationJobResponse(
        long id,
        UUID eventId,
        @Schema(example = "payment.recorded") String eventType,
        @Schema(example = "borrower") String recipientType,
        long customerId,
        long loanId,
        @Schema(example = "payment_received") String template,
        @Schema(example = "sms") String channel,
        @Schema(example = "PENDING") String status,
        @Schema(description = "Template parameters: identifiers and amounts only") Map<String, Object> params,
        OffsetDateTime occurredAt,
        OffsetDateTime createdAt) {

    static NotificationJobResponse of(NotificationJob j) {
        return new NotificationJobResponse(j.id(), j.eventId(), j.eventType().wireName(), j.recipient().name().toLowerCase(),
                j.loan().customerId(), j.loan().loanId(), j.template().code(), j.channel().name().toLowerCase(), j.status().name(),
                j.params(), j.occurredAt(), j.createdAt());
    }
}
