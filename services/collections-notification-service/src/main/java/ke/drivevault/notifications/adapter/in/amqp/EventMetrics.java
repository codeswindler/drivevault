package ke.drivevault.notifications.adapter.in.amqp;

import io.micrometer.core.instrument.Counter;
import io.micrometer.core.instrument.MeterRegistry;
import org.springframework.stereotype.Component;

/**
 * Business metrics, exported at /actuator/prometheus:
 * {@code notification_events_total{event_type,outcome}} and
 * {@code notification_events_dead_lettered_total{category}}. Labels are bounded, never IDs.
 */
@Component
public class EventMetrics {

    private final MeterRegistry registry;

    public EventMetrics(MeterRegistry registry) {
        this.registry = registry;
    }

    public void handled(String eventType, String outcome) {
        Counter.builder("notification.events").description("Loan events consumed, by outcome")
                .tag("event_type", eventType).tag("outcome", outcome).register(registry).increment();
    }

    public void deadLettered(String category) {
        Counter.builder("notification.events.dead.lettered").description("Messages sent to the dead-letter queue")
                .tag("category", category).register(registry).increment();
    }
}
