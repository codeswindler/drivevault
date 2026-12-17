package ke.drivevault.notifications.domain;

/** A value broke a domain rule (e.g. a negative amount). The message names the rule, never the value. */
public class DomainViolation extends RuntimeException {
    public DomainViolation(String rule) {
        super(rule);
    }
}
