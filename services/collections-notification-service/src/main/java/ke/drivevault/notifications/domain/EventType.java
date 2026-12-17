package ke.drivevault.notifications.domain;

import java.util.Arrays;
import java.util.Optional;

/** Loan lifecycle event types this service understands (contract version 1). */
public enum EventType {
    PAYMENT_RECORDED("payment.recorded", AggregateType.PAYMENT),
    PAYMENT_CONFIRMED("payment.confirmed", AggregateType.PAYMENT),
    PAYMENT_REVERSED("payment.reversed", AggregateType.PAYMENT),
    LOAN_APPROVED("loan.approved", AggregateType.LOAN);

    public enum AggregateType { PAYMENT, LOAN }

    private final String wireName;
    private final AggregateType aggregateType;

    EventType(String wireName, AggregateType aggregateType) {
        this.wireName = wireName;
        this.aggregateType = aggregateType;
    }

    public String wireName() {
        return wireName;
    }

    public AggregateType aggregateType() {
        return aggregateType;
    }

    public static Optional<EventType> fromWireName(String name) {
        return Arrays.stream(values()).filter(t -> t.wireName.equals(name)).findFirst();
    }
}
