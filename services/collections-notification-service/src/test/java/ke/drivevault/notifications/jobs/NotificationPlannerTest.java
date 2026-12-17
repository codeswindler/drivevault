package ke.drivevault.notifications.jobs;

import static org.assertj.core.api.Assertions.assertThat;

import java.nio.charset.StandardCharsets;

import org.junit.jupiter.api.Test;

import ke.drivevault.notifications.events.EventParser;
import ke.drivevault.notifications.events.EventParserTest;
import tools.jackson.databind.json.JsonMapper;

class NotificationPlannerTest {

    private final EventParser parser = new EventParser(JsonMapper.builder().build());
    private final NotificationPlanner planner = new NotificationPlanner();

    private NotificationPlanner.Plan plan(String type) {
        return planner.plan(parser.parse(EventParserTest.payment(type, "").getBytes(StandardCharsets.UTF_8)));
    }

    @Test
    void paymentsBecomeABorrowerReceipt() {
        NotificationPlanner.Plan p = plan("payment.confirmed");
        assertThat(p.template()).isEqualTo("payment_received");
        assertThat(p.recipientType()).isEqualTo("borrower");
        assertThat(p.loanId()).isEqualTo(7L);
        assertThat(p.params()).containsEntry("amount", 5000L).containsEntry("loanNumber", "LN-2026-0129");
    }

    @Test
    void reversalsGetTheirOwnTemplate() {
        assertThat(plan("payment.reversed").template()).isEqualTo("payment_reversed");
    }
}
