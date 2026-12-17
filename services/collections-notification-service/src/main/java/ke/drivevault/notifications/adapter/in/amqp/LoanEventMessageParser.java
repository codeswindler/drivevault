package ke.drivevault.notifications.adapter.in.amqp;

import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.time.format.DateTimeParseException;
import java.util.Set;
import java.util.UUID;

import org.springframework.stereotype.Component;

import ke.drivevault.notifications.domain.DomainViolation;
import ke.drivevault.notifications.domain.EventDetails;
import ke.drivevault.notifications.domain.EventType;
import ke.drivevault.notifications.domain.LoanEvent;
import ke.drivevault.notifications.domain.LoanReference;
import ke.drivevault.notifications.domain.Money;
import ke.drivevault.notifications.domain.PaymentChannel;
import tools.jackson.core.JacksonException;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/**
 * Anti-corruption layer: translates the wire envelope (contract v1, produced by
 * artifacts/api-server/src/lib/events.ts) into the domain {@link LoanEvent}. Strict:
 * unknown fields, event types or schema versions are rejected with
 * {@link InvalidEventException}.
 */
@Component
public class LoanEventMessageParser {

    public static final int SCHEMA_VERSION = 1;

    private static final Set<String> ENVELOPE_FIELDS = Set.of(
            "eventId", "eventType", "schemaVersion", "aggregateType", "aggregateId", "occurredAt", "correlationId", "payload");
    private static final Set<String> PAYMENT_FIELDS = Set.of("paymentId", "loanId", "loanNumber", "customerId", "amount", "currency", "channel");
    private static final Set<String> LOAN_FIELDS = Set.of("loanId", "loanNumber", "customerId", "principalAmount", "currency", "termMonths", "firstDueDate");

    private final JsonMapper json;

    public LoanEventMessageParser(JsonMapper json) {
        this.json = json;
    }

    public LoanEvent parse(byte[] body) {
        try {
            return parseStrict(body);
        } catch (DomainViolation e) {
            throw new InvalidEventException(e.getMessage());
        }
    }

    private LoanEvent parseStrict(byte[] body) {
        JsonNode root;
        try {
            root = json.readTree(body);
        } catch (JacksonException e) {
            throw new InvalidEventException("body is not valid JSON");
        }
        if (root == null || !root.isObject()) throw new InvalidEventException("body is not a JSON object");
        for (String name : root.propertyNames()) {
            if (!ENVELOPE_FIELDS.contains(name)) throw new InvalidEventException("unknown envelope field");
        }

        JsonNode version = root.get("schemaVersion");
        if (version == null || !version.isInt()) throw new InvalidEventException("schemaVersion missing or not an integer");
        if (version.intValue() != SCHEMA_VERSION) throw new InvalidEventException("unsupported schemaVersion " + version.intValue());

        UUID eventId;
        try {
            eventId = UUID.fromString(text(root, "eventId"));
        } catch (IllegalArgumentException e) {
            throw new InvalidEventException("eventId is not a UUID");
        }
        EventType type = EventType.fromWireName(text(root, "eventType")).orElseThrow(() -> new InvalidEventException("unknown eventType"));
        String aggregateType = text(root, "aggregateType");
        if (!type.aggregateType().name().equalsIgnoreCase(aggregateType)) throw new InvalidEventException("aggregateType does not match eventType");
        String aggregateId = text(root, "aggregateId");
        String correlationId = text(root, "correlationId");
        OffsetDateTime occurredAt;
        try {
            occurredAt = OffsetDateTime.parse(text(root, "occurredAt"));
        } catch (DateTimeParseException e) {
            throw new InvalidEventException("occurredAt is not an ISO-8601 timestamp");
        }

        JsonNode p = root.get("payload");
        if (p == null || !p.isObject()) throw new InvalidEventException("payload missing");

        EventDetails details;
        if (type.aggregateType() == EventType.AggregateType.PAYMENT) {
            exactFields(p, PAYMENT_FIELDS);
            details = new EventDetails.Payment(
                    positiveLong(p, "paymentId"),
                    loan(p),
                    new Money(positiveLong(p, "amount"), text(p, "currency")),
                    PaymentChannel.fromWireName(text(p, "channel")).orElseThrow(() -> new InvalidEventException("unknown payment channel")));
        } else {
            exactFields(p, LOAN_FIELDS);
            LocalDate firstDue;
            try {
                firstDue = LocalDate.parse(text(p, "firstDueDate"));
            } catch (DateTimeParseException e) {
                throw new InvalidEventException("firstDueDate has the wrong format");
            }
            details = new EventDetails.LoanApproval(loan(p), new Money(positiveLong(p, "principalAmount"), text(p, "currency")),
                    Math.toIntExact(positiveLong(p, "termMonths")), firstDue);
        }

        LoanEvent event = new LoanEvent(eventId, type, occurredAt, correlationId, details);
        if (!aggregateId.equals(String.valueOf(event.aggregateId()))) throw new InvalidEventException("aggregateId does not match the payload");
        return event;
    }

    private static LoanReference loan(JsonNode p) {
        return new LoanReference(positiveLong(p, "loanId"), text(p, "loanNumber"), positiveLong(p, "customerId"));
    }

    private static String text(JsonNode node, String field) {
        JsonNode v = node.get(field);
        if (v == null || !v.isString() || v.stringValue().isBlank()) throw new InvalidEventException(field + " missing or not a string");
        return v.stringValue();
    }

    private static long positiveLong(JsonNode node, String field) {
        JsonNode v = node.get(field);
        if (v == null || !v.isIntegralNumber() || v.longValue() <= 0) throw new InvalidEventException(field + " must be a positive integer");
        return v.longValue();
    }

    private static void exactFields(JsonNode payload, Set<String> allowed) {
        for (String name : payload.propertyNames()) {
            if (!allowed.contains(name)) throw new InvalidEventException("unknown payload field");
        }
        for (String name : allowed) {
            if (!payload.has(name)) throw new InvalidEventException("payload field missing: " + name);
        }
    }
}
