package ke.drivevault.notifications.domain;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.util.UUID;

import org.junit.jupiter.api.Test;

class NotificationPolicyTest {

    private final NotificationPolicy policy = new NotificationPolicy();
    private final LoanReference loan = new LoanReference(7, "LN-2026-0129", 3);

    private LoanEvent payment(EventType type) {
        return new LoanEvent(UUID.randomUUID(), type, OffsetDateTime.now(), "loan-7",
                new EventDetails.Payment(42, loan, Money.kes(5000), PaymentChannel.MPESA));
    }

    @Test
    void paymentsBecomeABorrowerReceipt() {
        NotificationJob job = policy.jobFor(payment(EventType.PAYMENT_CONFIRMED));
        assertThat(job.template()).isEqualTo(NotificationTemplate.PAYMENT_RECEIVED);
        assertThat(job.recipient()).isEqualTo(NotificationJob.Recipient.BORROWER);
        assertThat(job.status()).isEqualTo(NotificationJob.Status.PENDING);
        assertThat(job.aggregateId()).isEqualTo(42L);
        assertThat(job.params()).containsEntry("amount", 5000L).containsEntry("loanNumber", "LN-2026-0129").containsEntry("channel", "mpesa");
    }

    @Test
    void reversalsGetTheirOwnTemplate() {
        assertThat(policy.jobFor(payment(EventType.PAYMENT_REVERSED)).template()).isEqualTo(NotificationTemplate.PAYMENT_REVERSED);
    }

    @Test
    void approvalsCarryTheScheduleStart() {
        LoanEvent e = new LoanEvent(UUID.randomUUID(), EventType.LOAN_APPROVED, OffsetDateTime.now(), "loan-7",
                new EventDetails.LoanApproval(loan, Money.kes(400_000), 6, LocalDate.of(2027, 1, 17)));
        NotificationJob job = policy.jobFor(e);
        assertThat(job.template()).isEqualTo(NotificationTemplate.LOAN_APPROVED);
        assertThat(job.aggregateId()).isEqualTo(7L);
        assertThat(job.params()).containsEntry("firstDueDate", "2027-01-17").containsEntry("principalAmount", 400_000L);
    }

    @Test
    void valueObjectsRefuseBadValues() {
        assertThatThrownBy(() -> Money.kes(0)).isInstanceOf(DomainViolation.class);
        assertThatThrownBy(() -> new Money(10, "USD")).isInstanceOf(DomainViolation.class);
        assertThatThrownBy(() -> new LoanReference(7, "7", 3)).isInstanceOf(DomainViolation.class);
        assertThatThrownBy(() -> new LoanEvent(UUID.randomUUID(), EventType.LOAN_APPROVED, OffsetDateTime.now(), "x",
                new EventDetails.Payment(1, loan, Money.kes(1), PaymentChannel.CASH))).isInstanceOf(DomainViolation.class);
    }
}
