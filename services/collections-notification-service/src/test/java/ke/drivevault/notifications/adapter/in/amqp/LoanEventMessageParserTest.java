package ke.drivevault.notifications.adapter.in.amqp;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.nio.charset.StandardCharsets;

import org.junit.jupiter.api.Test;

import ke.drivevault.notifications.domain.EventDetails;
import ke.drivevault.notifications.domain.EventType;
import ke.drivevault.notifications.domain.LoanEvent;

import tools.jackson.databind.json.JsonMapper;

public class LoanEventMessageParserTest {

    private final LoanEventMessageParser parser = new LoanEventMessageParser(JsonMapper.builder().build());

    public static String payment(String type, String extraPayload) {
        return """
                {"eventId":"0b6f1b8e-9d7c-4a7e-9a39-3f0c2a5d1e11","eventType":"%s","schemaVersion":1,
                 "aggregateType":"payment","aggregateId":"42","occurredAt":"2026-12-17T08:30:00.000Z",
                 "correlationId":"loan-7",
                 "payload":{"paymentId":42,"loanId":7,"loanNumber":"LN-2026-0129","customerId":3,"amount":5000,"currency":"KES","channel":"mpesa"%s}}
                """.formatted(type, extraPayload);
    }

    private LoanEvent parse(String s) {
        return parser.parse(s.getBytes(StandardCharsets.UTF_8));
    }

    @Test
    void parsesAValidPaymentEvent() {
        LoanEvent e = parse(payment("payment.recorded", ""));
        assertThat(e.type()).isEqualTo(EventType.PAYMENT_RECORDED);
        var p = (EventDetails.Payment) e.details();
        assertThat(p.amount().amount()).isEqualTo(5000L);
        assertThat(p.loan().loanId()).isEqualTo(7L);
        assertThat(p.loan().loanNumber()).isEqualTo("LN-2026-0129");
    }

    @Test
    void parsesAValidLoanApproval() {
        LoanEvent e = parse("""
                {"eventId":"0b6f1b8e-9d7c-4a7e-9a39-3f0c2a5d1e12","eventType":"loan.approved","schemaVersion":1,
                 "aggregateType":"loan","aggregateId":"7","occurredAt":"2026-12-17T08:30:00+03:00","correlationId":"loan-7",
                 "payload":{"loanId":7,"loanNumber":"LN-2026-0129","customerId":3,"principalAmount":800000,"currency":"KES","termMonths":12,"firstDueDate":"2027-01-17"}}
                """);
        assertThat(((EventDetails.LoanApproval) e.details()).termMonths()).isEqualTo(12);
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
