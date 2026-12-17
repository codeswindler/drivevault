package ke.drivevault.notifications.domain;

import java.util.Arrays;
import java.util.Optional;

public enum PaymentChannel {
    MPESA("mpesa"), BANK_TRANSFER("bank_transfer"), CARD("card"), CASH("cash");

    private final String wireName;

    PaymentChannel(String wireName) {
        this.wireName = wireName;
    }

    public String wireName() {
        return wireName;
    }

    public static Optional<PaymentChannel> fromWireName(String name) {
        return Arrays.stream(values()).filter(c -> c.wireName.equals(name)).findFirst();
    }
}
