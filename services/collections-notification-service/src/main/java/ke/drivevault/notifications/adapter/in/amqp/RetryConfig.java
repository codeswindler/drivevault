package ke.drivevault.notifications.adapter.in.amqp;

import org.springframework.boot.rabbitmq.autoconfigure.RabbitListenerRetrySettingsCustomizer;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

/**
 * Retry transient failures (e.g. the database briefly unavailable) a bounded number of
 * times, but never retry an invalid event: it cannot succeed, so it goes straight to
 * the dead-letter queue.
 */
@Configuration
public class RetryConfig {

    @Bean
    RabbitListenerRetrySettingsCustomizer skipRetryForInvalidEvents() {
        return settings -> settings.setExceptionPredicate(RetryConfig::isRetryable);
    }

    static boolean isRetryable(Throwable t) {
        for (Throwable c = t; c != null; c = c.getCause()) {
            if (c instanceof InvalidEventException) return false;
            if (c.getCause() == c) break;
        }
        return true;
    }
}
