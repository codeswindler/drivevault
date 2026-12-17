package ke.drivevault.notifications.domain;

/** A positive amount in whole Kenyan shillings. */
public record Money(long amount, String currency) {

    public static final String KES = "KES";

    public Money {
        if (amount <= 0) throw new DomainViolation("amount must be positive");
        if (!KES.equals(currency)) throw new DomainViolation("unsupported currency");
    }

    public static Money kes(long amount) {
        return new Money(amount, KES);
    }
}
