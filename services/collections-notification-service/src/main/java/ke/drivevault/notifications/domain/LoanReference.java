package ke.drivevault.notifications.domain;

import java.util.regex.Pattern;

/** Identifies a loan and its borrower. Identifiers only: no names or contact details. */
public record LoanReference(long loanId, String loanNumber, long customerId) {

    private static final Pattern LOAN_NUMBER = Pattern.compile("^LN-\\d{4}-\\d{4}$");

    public LoanReference {
        if (loanId <= 0) throw new DomainViolation("loanId must be positive");
        if (customerId <= 0) throw new DomainViolation("customerId must be positive");
        if (loanNumber == null || !LOAN_NUMBER.matcher(loanNumber).matches()) throw new DomainViolation("loanNumber has the wrong format");
    }
}
