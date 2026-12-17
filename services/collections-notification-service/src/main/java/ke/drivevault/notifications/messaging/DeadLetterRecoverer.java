package ke.drivevault.notifications.messaging;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.amqp.AmqpRejectAndDontRequeueException;
import org.springframework.amqp.core.Message;
import org.springframework.amqp.rabbit.retry.MessageRecoverer;
import org.springframework.stereotype.Component;

import ke.drivevault.notifications.events.InvalidEventException;

/**
 * Runs when a message will not be retried any more: rejects it without requeue so
 * RabbitMQ moves it to the dead-letter queue. Replaces Spring's default recoverer,
 * which logs the message body; this one logs only the message ID and an error category.
 */
@Component
public class DeadLetterRecoverer implements MessageRecoverer {

    private static final Logger log = LoggerFactory.getLogger(DeadLetterRecoverer.class);

    private final EventMetrics metrics;

    public DeadLetterRecoverer(EventMetrics metrics) {
        this.metrics = metrics;
    }

    @Override
    public void recover(Message message, Throwable cause) {
        String category = rootCategory(cause);
        metrics.deadLettered(category);
        log.warn("message dead-lettered: messageId={} type={} category={}",
                message.getMessageProperties().getMessageId(), message.getMessageProperties().getType(), category);
        throw new AmqpRejectAndDontRequeueException("dead-lettered: " + category);
    }

    static String rootCategory(Throwable t) {
        Throwable root = t;
        for (Throwable c = t; c != null; c = c.getCause()) {
            if (c instanceof InvalidEventException) return "invalid_event";
            root = c;
            if (c.getCause() == c) break;
        }
        return root.getClass().getSimpleName();
    }
}
