package ke.drivevault.notifications;

import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.boot.testcontainers.service.connection.ServiceConnection;
import java.time.Duration;

import org.springframework.context.annotation.Bean;
import org.testcontainers.mysql.MySQLContainer;
import org.testcontainers.rabbitmq.RabbitMQContainer;
import org.testcontainers.utility.DockerImageName;

/** Real, throwaway MySQL and RabbitMQ for integration tests (needs Docker). */
@TestConfiguration(proxyBeanMethods = false)
public class TestcontainersConfiguration {

	/** RabbitMQ can take over a minute to boot on a loaded CI runner or laptop. */
	private static final Duration STARTUP_TIMEOUT = Duration.ofMinutes(4);

	@Bean
	@ServiceConnection
	MySQLContainer mysqlContainer() {
		// The service's own database is "notifications", created by Flyway, so it connects as root here.
		return new MySQLContainer(DockerImageName.parse("mysql:8.4"))
				.withDatabaseName("notifications")
				.withUsername("root")
				.withUrlParam("connectionTimeZone", "UTC")
				.withUrlParam("forceConnectionTimeZoneToSession", "true")
				.withStartupTimeout(STARTUP_TIMEOUT);
	}

	@Bean
	@ServiceConnection
	RabbitMQContainer rabbitContainer() {
		return new RabbitMQContainer(DockerImageName.parse("rabbitmq:4-management")).withStartupTimeout(STARTUP_TIMEOUT);
	}

}
