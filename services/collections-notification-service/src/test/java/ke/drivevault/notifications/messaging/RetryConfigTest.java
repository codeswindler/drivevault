package ke.drivevault.notifications.messaging;

import static org.assertj.core.api.Assertions.assertThat;

import org.junit.jupiter.api.Test;
import org.springframework.amqp.AmqpRejectAndDontRequeueException;
import org.springframework.amqp.rabbit.support.ListenerExecutionFailedException;
import org.springframework.dao.DataAccessResourceFailureException;

import ke.drivevault.notifications.events.InvalidEventException;

class RetryConfigTest {

    @Test
    void invalidEventsAreNeverRetried() {
        Throwable wrapped = new ListenerExecutionFailedException("x", new AmqpRejectAndDontRequeueException("invalid", new InvalidEventException("bad")));
        assertThat(RetryConfig.isRetryable(wrapped)).isFalse();
    }

    @Test
    void databaseOutagesAreRetried() {
        Throwable wrapped = new ListenerExecutionFailedException("x", new DataAccessResourceFailureException("db down"));
        assertThat(RetryConfig.isRetryable(wrapped)).isTrue();
    }
}
