package ke.drivevault.notifications.domain;

import java.time.OffsetDateTime;
import java.util.UUID;

/**
 * Something that happened to a loan, as published by the loan API.
 * The loan API owns these facts; this service only reacts to them.
 */
public record LoanEvent(UUID eventId, EventType type, OffsetDateTime occurredAt, String correlationId, EventDetails details) {

    public LoanEvent {
        if (eventId == null) throw new DomainViolation("eventId missing");
        if (type == null || occurredAt == null) throw new DomainViolation("type and occurredAt are required");
        boolean paymentType = type.aggregateType() == EventType.AggregateType.PAYMENT;
        if (paymentType != (details instanceof EventDetails.Payment)) throw new DomainViolation("details do not match the event type");
    }

    /** The aggregate the event is about: the payment ID for payment events, else the loan ID. */
    public long aggregateId() {
        return details instanceof EventDetails.Payment p ? p.paymentId() : details.loan().loanId();
    }
}
