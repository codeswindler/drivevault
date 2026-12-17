package ke.drivevault.notifications.adapter.in.amqp;

/**
 * The message is not a valid loan lifecycle event (bad JSON, unknown type or version,
 * missing or malformed fields). Retrying cannot fix it, so it goes straight to the
 * dead-letter queue. The message says which rule failed, never the message content.
 */
public class InvalidEventException extends RuntimeException {
    public InvalidEventException(String reason) {
        super(reason);
    }
}
