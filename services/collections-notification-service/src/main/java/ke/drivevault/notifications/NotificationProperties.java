package ke.drivevault.notifications;

import org.springframework.boot.context.properties.ConfigurationProperties;

@ConfigurationProperties("notifications")
public record NotificationProperties(
        boolean inspectionEnabled,
        String exchange,
        String queue,
        String deadLetterExchange,
        String deadLetterQueue) {
}
