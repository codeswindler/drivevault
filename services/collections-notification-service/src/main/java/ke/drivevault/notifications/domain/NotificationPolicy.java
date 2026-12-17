package ke.drivevault.notifications.domain;

import java.util.LinkedHashMap;
import java.util.Map;

/**
 * Domain service: decides which notification a loan event calls for.
 * Pure (no I/O, no framework) and never touches money.
 */
public final class NotificationPolicy {

    public NotificationJob jobFor(LoanEvent event) {
        LoanReference loan = event.details().loan();
        Map<String, Object> params = new LinkedHashMap<>();
        params.put("loanNumber", loan.loanNumber());

        NotificationTemplate template = switch (event.details()) {
            case EventDetails.Payment p -> {
                params.put("amount", p.amount().amount());
                params.put("currency", p.amount().currency());
                params.put("paymentId", p.paymentId());
                params.put("channel", p.channel().wireName());
                yield event.type() == EventType.PAYMENT_REVERSED ? NotificationTemplate.PAYMENT_REVERSED : NotificationTemplate.PAYMENT_RECEIVED;
            }
            case EventDetails.LoanApproval a -> {
                params.put("principalAmount", a.principal().amount());
                params.put("currency", a.principal().currency());
                params.put("termMonths", a.termMonths());
                params.put("firstDueDate", a.firstDueDate().toString());
                yield NotificationTemplate.LOAN_APPROVED;
            }
        };

        return new NotificationJob(null, event.eventId(), event.type(), event.aggregateId(), event.correlationId(),
                NotificationJob.Recipient.BORROWER, loan, template, NotificationJob.Channel.SMS,
                NotificationJob.Status.PENDING, params, event.occurredAt(), null);
    }
}
