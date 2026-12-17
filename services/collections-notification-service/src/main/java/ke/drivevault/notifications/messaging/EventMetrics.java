package ke.drivevault.notifications.messaging;

import io.micrometer.core.instrument.Counter;
import io.micrometer.core.instrument.MeterRegistry;
import org.springframework.stereotype.Component;

/**
 * Business metrics, exported at /actuator/prometheus:
 * <ul>
 *   <li>{@code notification_events_total{event_type,outcome="job_created|duplicate_ignored"}}</li>
 *   <li>{@code notification_events_dead_lettered_total{category}}</li>
 * </ul>
 * Labels are bounded (known event types and categories), never IDs.
 */
@Component
public class EventMetrics {

    private final MeterRegistry registry;

    public EventMetrics(MeterRegistry registry) {
        this.registry = registry;
    }

    public void handled(String eventType, boolean created) {
        Counter.builder("notification.events")
                .description("Loan events consumed, by outcome")
                .tag("event_type", eventType)
                .tag("outcome", created ? "job_created" : "duplicate_ignored")
                .register(registry)
                .increment();
    }

    public void deadLettered(String category) {
        Counter.builder("notification.events.dead.lettered")
                .description("Messages sent to the dead-letter queue")
                .tag("category", category)
                .register(registry)
                .increment();
    }
}
