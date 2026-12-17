package ke.drivevault.notifications.adapter.in.web;

import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

import io.swagger.v3.oas.models.Components;
import io.swagger.v3.oas.models.OpenAPI;
import io.swagger.v3.oas.models.security.SecurityRequirement;
import io.swagger.v3.oas.models.security.SecurityScheme;
import io.swagger.v3.oas.models.info.Info;
import io.swagger.v3.oas.models.info.License;

/** OpenAPI document at /v3/api-docs, Swagger UI at /swagger-ui.html. */
@Configuration
public class OpenApiConfig {

    @Bean
    OpenAPI notificationServiceApi() {
        return new OpenAPI()
                .components(new Components().addSecuritySchemes("bearer", new SecurityScheme()
                        .type(SecurityScheme.Type.HTTP).scheme("bearer").bearerFormat("JWT")
                        .description("Access token from the identity provider (Keycloak realm 'drivevault') with role " + SecurityConfig.READER_ROLE)))
                .addSecurityItem(new SecurityRequirement().addList("bearer"))
                .info(new Info()
                .title("DriveVault collections-notification-service")
                .version("1.0")
                .description("Consumes loan lifecycle events from RabbitMQ and records one notification job per event. "
                        + "The event contract (v1) is documented in the service README.")
                .license(new License().name("Proprietary")));
    }
}
