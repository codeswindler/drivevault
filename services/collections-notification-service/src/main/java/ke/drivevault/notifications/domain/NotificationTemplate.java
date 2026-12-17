package ke.drivevault.notifications.domain;

public enum NotificationTemplate {
    PAYMENT_RECEIVED("payment_received"),
    PAYMENT_REVERSED("payment_reversed"),
    LOAN_APPROVED("loan_approved");

    private final String code;

    NotificationTemplate(String code) {
        this.code = code;
    }

    public String code() {
        return code;
    }
}
