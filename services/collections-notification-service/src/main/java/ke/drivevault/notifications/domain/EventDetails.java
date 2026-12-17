package ke.drivevault.notifications.domain;

import java.time.LocalDate;

/** What an event says happened. Each variant carries only identifiers and amounts. */
public sealed interface EventDetails permits EventDetails.Payment, EventDetails.LoanApproval {

    LoanReference loan();

    record Payment(long paymentId, LoanReference loan, Money amount, PaymentChannel channel) implements EventDetails {
        public Payment {
            if (paymentId <= 0) throw new DomainViolation("paymentId must be positive");
        }
    }

    record LoanApproval(LoanReference loan, Money principal, int termMonths, LocalDate firstDueDate) implements EventDetails {
        public LoanApproval {
            if (termMonths <= 0) throw new DomainViolation("termMonths must be positive");
            if (firstDueDate == null) throw new DomainViolation("firstDueDate missing");
        }
    }
}
