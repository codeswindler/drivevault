package ke.drivevault.notifications.events;

import java.time.OffsetDateTime;
import java.time.format.DateTimeParseException;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.regex.Pattern;

import org.springframework.stereotype.Component;

import tools.jackson.core.JacksonException;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/**
 * Parses and strictly validates an event envelope. Mirrors the producer's Zod schema:
 * unknown fields, unknown event types, other schema versions and malformed payloads are
 * all rejected with {@link InvalidEventException}.
 */
@Component
public class EventParser {

    public static final int SCHEMA_VERSION = 1;

    private static final Set<String> ENVELOPE_FIELDS = Set.of(
            "eventId", "eventType", "schemaVersion", "aggregateType", "aggregateId", "occurredAt", "correlationId", "payload");
    private static final Pattern LOAN_NUMBER = Pattern.compile("^LN-\\d{4}-\\d{4}$");
    private static final Pattern ISO_DATE = Pattern.compile("^\\d{4}-\\d{2}-\\d{2}$");
    private static final Set<String> CHANNELS = Set.of("mpesa", "bank_transfer", "card", "cash");
    private static final Set<String> PAYMENT_FIELDS = Set.of("paymentId", "loanId", "loanNumber", "customerId", "amount", "currency", "channel");
    private static final Set<String> LOAN_FIELDS = Set.of("loanId", "loanNumber", "customerId", "principalAmount", "currency", "termMonths", "firstDueDate");

    private final JsonMapper json;

    public EventParser(JsonMapper json) {
        this.json = json;
    }

    public EventEnvelope parse(byte[] body) {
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
        String eventType = text(root, "eventType");
        String aggregateType = text(root, "aggregateType");
        String aggregateId = text(root, "aggregateId");
        String correlationId = text(root, "correlationId");
        OffsetDateTime occurredAt;
        try {
            occurredAt = OffsetDateTime.parse(text(root, "occurredAt"));
        } catch (DateTimeParseException e) {
            throw new InvalidEventException("occurredAt is not an ISO-8601 timestamp");
        }

        JsonNode payload = root.get("payload");
        if (payload == null || !payload.isObject()) throw new InvalidEventException("payload missing");

        Map<String, Object> values = switch (eventType) {
            case "payment.recorded", "payment.confirmed", "payment.reversed" -> {
                requireAggregate(aggregateType, "payment");
                exactFields(payload, PAYMENT_FIELDS);
                Map<String, Object> m = new LinkedHashMap<>();
                m.put("paymentId", positiveLong(payload, "paymentId"));
                m.put("loanId", positiveLong(payload, "loanId"));
                m.put("loanNumber", matching(payload, "loanNumber", LOAN_NUMBER));
                m.put("customerId", positiveLong(payload, "customerId"));
                m.put("amount", positiveLong(payload, "amount"));
                m.put("currency", currency(payload));
                String channel = text(payload, "channel");
                if (!CHANNELS.contains(channel)) throw new InvalidEventException("unknown payment channel");
                m.put("channel", channel);
                if (!aggregateId.equals(String.valueOf(m.get("paymentId")))) throw new InvalidEventException("aggregateId does not match paymentId");
                yield m;
            }
            case "loan.approved" -> {
                requireAggregate(aggregateType, "loan");
                exactFields(payload, LOAN_FIELDS);
                Map<String, Object> m = new LinkedHashMap<>();
                m.put("loanId", positiveLong(payload, "loanId"));
                m.put("loanNumber", matching(payload, "loanNumber", LOAN_NUMBER));
                m.put("customerId", positiveLong(payload, "customerId"));
                m.put("principalAmount", positiveLong(payload, "principalAmount"));
                m.put("currency", currency(payload));
                m.put("termMonths", positiveLong(payload, "termMonths"));
                m.put("firstDueDate", matching(payload, "firstDueDate", ISO_DATE));
                if (!aggregateId.equals(String.valueOf(m.get("loanId")))) throw new InvalidEventException("aggregateId does not match loanId");
                yield m;
            }
            default -> throw new InvalidEventException("unknown eventType");
        };

        return new EventEnvelope(eventId, eventType, SCHEMA_VERSION, aggregateType, aggregateId, occurredAt, correlationId, values);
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

    private static String matching(JsonNode node, String field, Pattern p) {
        String s = text(node, field);
        if (!p.matcher(s).matches()) throw new InvalidEventException(field + " has the wrong format");
        return s;
    }

    private static String currency(JsonNode node) {
        if (!"KES".equals(text(node, "currency"))) throw new InvalidEventException("unsupported currency");
        return "KES";
    }

    private static void requireAggregate(String actual, String expected) {
        if (!expected.equals(actual)) throw new InvalidEventException("aggregateType does not match eventType");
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
