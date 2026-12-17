package ke.drivevault.notifications.config;

import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

import ke.drivevault.notifications.application.port.out.NotificationJobStore;
import ke.drivevault.notifications.application.service.NotificationService;
import ke.drivevault.notifications.domain.NotificationPolicy;

/** Wires the framework-free domain and application layers into Spring. */
@Configuration
public class ApplicationConfig {

    @Bean
    NotificationPolicy notificationPolicy() {
        return new NotificationPolicy();
    }

    @Bean
    NotificationService notificationService(NotificationPolicy policy, NotificationJobStore store) {
        return new NotificationService(policy, store);
    }
}
