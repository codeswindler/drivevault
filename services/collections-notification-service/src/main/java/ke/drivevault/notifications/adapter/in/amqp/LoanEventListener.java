package ke.drivevault.notifications.adapter.in.amqp;

import java.util.Locale;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.amqp.AmqpRejectAndDontRequeueException;
import org.springframework.amqp.core.Message;
import org.springframework.amqp.rabbit.annotation.RabbitListener;
import org.springframework.stereotype.Component;

import ke.drivevault.notifications.application.port.in.RecordNotificationUseCase;
import ke.drivevault.notifications.domain.LoanEvent;

/**
 * Inbound AMQP adapter: parse, hand to the use case, ack. Invalid messages are rejected
 * without requeue (dead-lettered); other failures are retried a bounded number of
 * times. Logs event ID, type, correlation ID and outcome only, never the body.
 */
@Component
public class LoanEventListener {

    private static final Logger log = LoggerFactory.getLogger(LoanEventListener.class);

    private final LoanEventMessageParser parser;
    private final RecordNotificationUseCase useCase;
    private final EventMetrics metrics;

    public LoanEventListener(LoanEventMessageParser parser, RecordNotificationUseCase useCase, EventMetrics metrics) {
        this.parser = parser;
        this.useCase = useCase;
        this.metrics = metrics;
    }

    @RabbitListener(id = "loanEvents", queues = "${notifications.queue}")
    public void onMessage(Message message) {
        String messageId = message.getMessageProperties().getMessageId();
        LoanEvent event;
        try {
            event = parser.parse(message.getBody());
        } catch (InvalidEventException e) {
            log.warn("event rejected to dead-letter queue: messageId={} reason=\"{}\"", messageId, e.getMessage());
            throw new AmqpRejectAndDontRequeueException("invalid event", e);
        }
        RecordNotificationUseCase.Outcome outcome = useCase.record(event);
        String o = outcome.name().toLowerCase(Locale.ROOT);
        metrics.handled(event.type().wireName(), o);
        log.info("event handled: eventId={} type={} correlationId={} outcome={}", event.eventId(), event.type().wireName(), event.correlationId(), o);
    }
}
