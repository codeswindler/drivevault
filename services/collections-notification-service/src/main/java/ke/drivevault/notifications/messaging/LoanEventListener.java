package ke.drivevault.notifications.messaging;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.amqp.AmqpRejectAndDontRequeueException;
import org.springframework.amqp.core.Message;
import org.springframework.amqp.rabbit.annotation.RabbitListener;
import org.springframework.stereotype.Component;

import ke.drivevault.notifications.events.EventEnvelope;
import ke.drivevault.notifications.events.EventParser;
import ke.drivevault.notifications.events.InvalidEventException;
import ke.drivevault.notifications.jobs.NotificationJobRepository;
import ke.drivevault.notifications.jobs.NotificationPlanner;

/**
 * Consumes loan lifecycle events and records one notification job per event.
 *
 * <ul>
 *   <li>Idempotent: a redelivered or duplicated event finds its job already there and is acked.</li>
 *   <li>Invalid events are rejected without requeue, so RabbitMQ dead-letters them.</li>
 *   <li>Other failures are retried a bounded number of times, then dead-lettered.</li>
 *   <li>Logs event ID, type, correlation ID and outcome only, never the message body.</li>
 *   <li>Never touches loans, payments or balances: the loan API owns those.</li>
 * </ul>
 */
@Component
public class LoanEventListener {

    private static final Logger log = LoggerFactory.getLogger(LoanEventListener.class);

    private final EventParser parser;
    private final NotificationPlanner planner;
    private final NotificationJobRepository jobs;
    private final EventMetrics metrics;

    public LoanEventListener(EventParser parser, NotificationPlanner planner, NotificationJobRepository jobs, EventMetrics metrics) {
        this.parser = parser;
        this.planner = planner;
        this.jobs = jobs;
        this.metrics = metrics;
    }

    @RabbitListener(id = "loanEvents", queues = "${notifications.queue}")
    public void onMessage(Message message) {
        String messageId = message.getMessageProperties().getMessageId();
        EventEnvelope event;
        try {
            event = parser.parse(message.getBody());
        } catch (InvalidEventException e) {
            log.warn("event rejected to dead-letter queue: messageId={} reason=\"{}\"", messageId, e.getMessage());
            throw new AmqpRejectAndDontRequeueException("invalid event", e);
        }
        boolean created = jobs.createIfAbsent(event, planner.plan(event));
        metrics.handled(event.eventType(), created);
        log.info("event handled: eventId={} type={} correlationId={} outcome={}",
                event.eventId(), event.eventType(), event.correlationId(), created ? "job_created" : "duplicate_ignored");
    }
}
