package ke.drivevault.notifications;

import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.boot.testcontainers.service.connection.ServiceConnection;
import java.time.Duration;

import org.springframework.context.annotation.Bean;
import org.testcontainers.postgresql.PostgreSQLContainer;
import org.testcontainers.rabbitmq.RabbitMQContainer;
import org.testcontainers.utility.DockerImageName;

/** Real, throwaway PostgreSQL and RabbitMQ for integration tests (needs Docker). */
@TestConfiguration(proxyBeanMethods = false)
public class TestcontainersConfiguration {

	/** RabbitMQ can take over a minute to boot on a loaded CI runner or laptop. */
	private static final Duration STARTUP_TIMEOUT = Duration.ofMinutes(4);

	@Bean
	@ServiceConnection
	PostgreSQLContainer postgresContainer() {
		return new PostgreSQLContainer(DockerImageName.parse("postgres:17")).withStartupTimeout(STARTUP_TIMEOUT);
	}

	@Bean
	@ServiceConnection
	RabbitMQContainer rabbitContainer() {
		return new RabbitMQContainer(DockerImageName.parse("rabbitmq:4-management")).withStartupTimeout(STARTUP_TIMEOUT);
	}

}
