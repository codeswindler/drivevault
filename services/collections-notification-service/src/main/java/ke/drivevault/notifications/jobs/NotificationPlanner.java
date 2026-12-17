package ke.drivevault.notifications.jobs;

import java.util.LinkedHashMap;
import java.util.Map;

import org.springframework.stereotype.Component;

import ke.drivevault.notifications.events.EventEnvelope;

/**
 * Decides which notification an event calls for. Pure: no I/O, no money logic.
 * Template parameters are copied from the event (identifiers and amounts only);
 * contact details would be looked up by a future sender at delivery time.
 */
@Component
public class NotificationPlanner {

    public record Plan(String recipientType, String template, String channel, Long customerId, long loanId, Map<String, Object> params) {
    }

    public Plan plan(EventEnvelope e) {
        Map<String, Object> p = e.payload();
        long loanId = (Long) p.get("loanId");
        Long customerId = (Long) p.get("customerId");
        Map<String, Object> params = new LinkedHashMap<>();
        params.put("loanNumber", p.get("loanNumber"));
        params.put("currency", p.get("currency"));
        return switch (e.eventType()) {
            case "payment.recorded", "payment.confirmed" -> {
                params.put("amount", p.get("amount"));
                params.put("paymentId", p.get("paymentId"));
                params.put("channel", p.get("channel"));
                yield new Plan("borrower", "payment_received", "sms", customerId, loanId, params);
            }
            case "payment.reversed" -> {
                params.put("amount", p.get("amount"));
                params.put("paymentId", p.get("paymentId"));
                yield new Plan("borrower", "payment_reversed", "sms", customerId, loanId, params);
            }
            case "loan.approved" -> {
                params.put("principalAmount", p.get("principalAmount"));
                params.put("termMonths", p.get("termMonths"));
                params.put("firstDueDate", p.get("firstDueDate"));
                yield new Plan("borrower", "loan_approved", "sms", customerId, loanId, params);
            }
            default -> throw new IllegalStateException("No plan for validated event type " + e.eventType());
        };
    }
}
