package ke.drivevault.notifications.messaging;

import java.util.List;

import org.springframework.amqp.core.Binding;
import org.springframework.amqp.core.BindingBuilder;
import org.springframework.amqp.core.Declarables;
import org.springframework.amqp.core.FanoutExchange;
import org.springframework.amqp.core.Queue;
import org.springframework.amqp.core.QueueBuilder;
import org.springframework.amqp.core.TopicExchange;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

import ke.drivevault.notifications.NotificationProperties;

/**
 * Durable topology, declared idempotently on startup:
 *
 * <pre>
 *   drivevault.events (topic) --payment.recorded|confirmed|reversed, loan.approved--> notifications.loan-events
 *   notifications.loan-events --rejected--> drivevault.events.dlx (fanout) --> notifications.loan-events.dlq
 * </pre>
 *
 * The routing keys are listed explicitly (not "#") so an event type this service does
 * not understand is never routed here; the API's relay then sees it as unroutable and
 * keeps it pending instead of losing it.
 */
@Configuration
public class RabbitTopology {

    public static final List<String> ROUTING_KEYS = List.of("payment.recorded", "payment.confirmed", "payment.reversed", "loan.approved");

    @Bean
    Declarables loanEventTopology(NotificationProperties props) {
        TopicExchange events = new TopicExchange(props.exchange(), true, false);
        FanoutExchange dlx = new FanoutExchange(props.deadLetterExchange(), true, false);
        Queue queue = QueueBuilder.durable(props.queue())
                .deadLetterExchange(props.deadLetterExchange())
                .build();
        Queue dlq = QueueBuilder.durable(props.deadLetterQueue()).build();
        List<Binding> bindings = ROUTING_KEYS.stream().map(k -> BindingBuilder.bind(queue).to(events).with(k)).toList();
        Declarables d = new Declarables(events, dlx, queue, dlq, BindingBuilder.bind(dlq).to(dlx));
        d.getDeclarables().addAll(bindings);
        return d;
    }
}
