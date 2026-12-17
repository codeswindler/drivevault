package ke.drivevault.notifications.messaging;

import static org.assertj.core.api.Assertions.assertThat;

import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.UUID;
import java.util.function.BooleanSupplier;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.springframework.boot.test.system.CapturedOutput;
import org.springframework.boot.test.system.OutputCaptureExtension;
import org.springframework.amqp.core.AmqpAdmin;
import org.springframework.amqp.core.Message;
import org.springframework.amqp.core.MessageBuilder;
import org.springframework.amqp.core.MessageDeliveryMode;
import org.springframework.amqp.rabbit.core.RabbitTemplate;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.annotation.Import;
import org.springframework.jdbc.core.simple.JdbcClient;

import ke.drivevault.notifications.NotificationProperties;
import ke.drivevault.notifications.TestcontainersConfiguration;
import ke.drivevault.notifications.events.EventParserTest;

/**
 * Runs the real listener against real RabbitMQ and PostgreSQL containers.
 */
@Import(TestcontainersConfiguration.class)
@ExtendWith(OutputCaptureExtension.class)
@SpringBootTest(properties = {
        "spring.rabbitmq.listener.simple.retry.initial-interval=100ms",
        "spring.rabbitmq.listener.simple.retry.max-interval=200ms",
})
class LoanEventFlowIntegrationTest {

    @Autowired RabbitTemplate rabbit;
    @Autowired AmqpAdmin admin;
    @Autowired JdbcClient jdbc;
    @Autowired NotificationProperties props;

    @BeforeEach
    void clean() {
        admin.purgeQueue(props.deadLetterQueue(), false);
        jdbc.sql("delete from notifications.notification_jobs").update();
    }

    private static String event(UUID id, String type) {
        return EventParserTest.payment(type, "").replace("0b6f1b8e-9d7c-4a7e-9a39-3f0c2a5d1e11", id.toString());
    }

    private void publish(String routingKey, String body, String messageId) {
        Message m = MessageBuilder.withBody(body.getBytes(StandardCharsets.UTF_8))
                .setContentType("application/json")
                .setDeliveryMode(MessageDeliveryMode.PERSISTENT)
                .setMessageId(messageId)
                .build();
        rabbit.send(props.exchange(), routingKey, m);
    }

    private long jobsFor(UUID id) {
        return jdbc.sql("select count(*) from notifications.notification_jobs where event_id = :id").param("id", id).query(Long.class).single();
    }

    private static void await(BooleanSupplier ok, Duration max) throws InterruptedException {
        long end = System.nanoTime() + max.toNanos();
        while (System.nanoTime() < end) {
            if (ok.getAsBoolean()) return;
            Thread.sleep(100);
        }
        assertThat(ok.getAsBoolean()).as("condition within " + max).isTrue();
    }

    @Test
    void aPublishedEventBecomesExactlyOneNotificationJob() throws Exception {
        UUID id = UUID.randomUUID();
        publish("payment.recorded", event(id, "payment.recorded"), id.toString());
        await(() -> jobsFor(id) == 1, Duration.ofSeconds(15));

        var row = jdbc.sql("select template, recipient_type, status, loan_id, params::text as params from notifications.notification_jobs where event_id = :id")
                .param("id", id).query().singleRow();
        assertThat(row.get("template")).isEqualTo("payment_received");
        assertThat(row.get("recipient_type")).isEqualTo("borrower");
        assertThat(row.get("status")).isEqualTo("PENDING");
        assertThat(((Number) row.get("loan_id")).longValue()).isEqualTo(7L);
        assertThat((String) row.get("params")).contains("LN-2026-0129").doesNotContain("254");
    }

    @Test
    void duplicateDeliveriesCreateOneJob() throws Exception {
        UUID id = UUID.randomUUID();
        String body = event(id, "payment.confirmed");
        for (int i = 0; i < 5; i++) publish("payment.confirmed", body, id.toString());
        await(() -> jobsFor(id) == 1, Duration.ofSeconds(15));
        Thread.sleep(1500); // let every copy be consumed
        assertThat(jobsFor(id)).isEqualTo(1);
        assertThat(rabbit.receive(props.deadLetterQueue(), 500)).as("duplicates are acked, not dead-lettered").isNull();
    }

    @Test
    void poisonMessagesGoToTheDeadLetterQueueWithoutCreatingJobs(CapturedOutput output) throws Exception {
        long before = jdbc.sql("select count(*) from notifications.notification_jobs").query(Long.class).single();
        publish("payment.recorded", "this is not json", "poison-1");
        UUID v2 = UUID.randomUUID();
        publish("payment.recorded", event(v2, "payment.recorded").replace("\"schemaVersion\":1", "\"schemaVersion\":2"), v2.toString());

        Message first = rabbit.receive(props.deadLetterQueue(), 15_000);
        Message second = rabbit.receive(props.deadLetterQueue(), 15_000);
        assertThat(first).isNotNull();
        assertThat(second).isNotNull();
        assertThat(first.getMessageProperties().getMessageId()).isIn("poison-1", v2.toString());
        // RabbitMQ records why and where it was dead-lettered.
        assertThat(first.getMessageProperties().getXDeathHeader()).isNotEmpty();
        assertThat(jdbc.sql("select count(*) from notifications.notification_jobs").query(Long.class).single()).isEqualTo(before);
        // Logs name the message and the reason, never its content.
        assertThat(output.getAll()).contains("messageId=poison-1").contains("invalid_event").doesNotContain("this is not json");
    }

    @Test
    void replayingADeadLetteredEventThatWasAlreadyHandledDoesNotDuplicateTheJob() throws Exception {
        // Simulates the operator replay procedure: a copy of an already-processed event
        // lands in the DLQ (e.g. after a timeout during ack) and is moved back to the main queue.
        UUID id = UUID.randomUUID();
        String body = event(id, "payment.reversed");
        publish("payment.reversed", body, id.toString());
        await(() -> jobsFor(id) == 1, Duration.ofSeconds(15));

        rabbit.send("", props.deadLetterQueue(), MessageBuilder.withBody(body.getBytes(StandardCharsets.UTF_8)).setMessageId(id.toString()).build());
        Message dead = rabbit.receive(props.deadLetterQueue(), 5_000);
        assertThat(dead).isNotNull();
        rabbit.send("", props.queue(), dead); // replay: move it back to the work queue
        Thread.sleep(2000);
        assertThat(jobsFor(id)).isEqualTo(1);
    }
}
