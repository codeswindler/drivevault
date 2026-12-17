package ke.drivevault.notifications.events;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.nio.charset.StandardCharsets;

import org.junit.jupiter.api.Test;

import tools.jackson.databind.json.JsonMapper;

public class EventParserTest {

    private final EventParser parser = new EventParser(JsonMapper.builder().build());

    public static String payment(String type, String extraPayload) {
        return """
                {"eventId":"0b6f1b8e-9d7c-4a7e-9a39-3f0c2a5d1e11","eventType":"%s","schemaVersion":1,
                 "aggregateType":"payment","aggregateId":"42","occurredAt":"2026-12-17T08:30:00.000Z",
                 "correlationId":"loan-7",
                 "payload":{"paymentId":42,"loanId":7,"loanNumber":"LN-2026-0129","customerId":3,"amount":5000,"currency":"KES","channel":"mpesa"%s}}
                """.formatted(type, extraPayload);
    }

    private EventEnvelope parse(String s) {
        return parser.parse(s.getBytes(StandardCharsets.UTF_8));
    }

    @Test
    void parsesAValidPaymentEvent() {
        EventEnvelope e = parse(payment("payment.recorded", ""));
        assertThat(e.eventType()).isEqualTo("payment.recorded");
        assertThat(e.payload()).containsEntry("amount", 5000L).containsEntry("loanId", 7L).containsEntry("loanNumber", "LN-2026-0129");
    }

    @Test
    void parsesAValidLoanApproval() {
        EventEnvelope e = parse("""
                {"eventId":"0b6f1b8e-9d7c-4a7e-9a39-3f0c2a5d1e12","eventType":"loan.approved","schemaVersion":1,
                 "aggregateType":"loan","aggregateId":"7","occurredAt":"2026-12-17T08:30:00+03:00","correlationId":"loan-7",
                 "payload":{"loanId":7,"loanNumber":"LN-2026-0129","customerId":3,"principalAmount":800000,"currency":"KES","termMonths":12,"firstDueDate":"2027-01-17"}}
                """);
        assertThat(e.payload()).containsEntry("termMonths", 12L);
    }

    @Test
    void rejectsOtherSchemaVersions() {
        assertThatThrownBy(() -> parse(payment("payment.recorded", "").replace("\"schemaVersion\":1", "\"schemaVersion\":2")))
                .isInstanceOf(InvalidEventException.class).hasMessageContaining("unsupported schemaVersion 2");
    }

    @Test
    void rejectsUnknownEventTypes() {
        assertThatThrownBy(() -> parse(payment("payment.deleted", ""))).isInstanceOf(InvalidEventException.class);
    }

    @Test
    void rejectsExtraPayloadFieldsSoPersonalDataCannotSlipIn() {
        assertThatThrownBy(() -> parse(payment("payment.recorded", ",\"phone\":\"254700000000\"")))
                .isInstanceOf(InvalidEventException.class).hasMessage("unknown payload field");
    }

    @Test
    void rejectsMalformedJsonAndWrongShapes() {
        assertThatThrownBy(() -> parse("not json")).isInstanceOf(InvalidEventException.class);
        assertThatThrownBy(() -> parse("[1,2]")).isInstanceOf(InvalidEventException.class);
        assertThatThrownBy(() -> parse(payment("payment.recorded", "").replace("\"amount\":5000", "\"amount\":-5")))
                .isInstanceOf(InvalidEventException.class);
        assertThatThrownBy(() -> parse(payment("payment.recorded", "").replace("\"aggregateId\":\"42\"", "\"aggregateId\":\"43\"")))
                .isInstanceOf(InvalidEventException.class);
        assertThatThrownBy(() -> parse(payment("payment.recorded", "").replace("\"aggregateType\":\"payment\"", "\"aggregateType\":\"loan\"")))
                .isInstanceOf(InvalidEventException.class);
    }

    @Test
    void errorMessagesNeverEchoTheBody() {
        try {
            parse(payment("payment.recorded", ",\"secretNote\":\"Jane Wanjiru 0712345678\""));
        } catch (InvalidEventException e) {
            assertThat(e.getMessage()).doesNotContain("Jane").doesNotContain("0712345678");
        }
    }
}
