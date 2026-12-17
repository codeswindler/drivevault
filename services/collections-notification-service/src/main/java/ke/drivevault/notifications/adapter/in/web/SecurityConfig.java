package ke.drivevault.notifications.adapter.in.web;

import java.util.Collection;
import java.util.List;
import java.util.Map;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.core.convert.converter.Converter;
import org.springframework.security.authentication.AbstractAuthenticationToken;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.config.http.SessionCreationPolicy;
import org.springframework.security.core.GrantedAuthority;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.security.oauth2.jwt.JwtDecoder;
import org.springframework.security.oauth2.jwt.NimbusJwtDecoder;
import org.springframework.security.oauth2.jwt.SupplierJwtDecoder;
import org.springframework.security.oauth2.server.resource.authentication.JwtAuthenticationToken;
import org.springframework.security.web.SecurityFilterChain;

/**
 * OAuth2 resource server. Operators call /internal/** with a bearer JWT from the
 * identity provider (Keycloak in local development) carrying the realm role
 * {@value #READER_ROLE}. Without OAUTH2_ISSUER_URI there is no way to authenticate,
 * so /internal/** is closed: the service never serves job data anonymously.
 * Health, Prometheus and API docs stay open; the port binds to 127.0.0.1 by default.
 */
@Configuration
public class SecurityConfig {

    public static final String READER_ROLE = "notifications-reader";

    private static final Logger log = LoggerFactory.getLogger(SecurityConfig.class);

    @Bean
    SecurityFilterChain api(HttpSecurity http, @Value("${notifications.security.issuer-uri:}") String issuer) throws Exception {
        boolean jwt = !issuer.isBlank();
        http.csrf(c -> c.disable()) // stateless bearer-token API, no cookies
                .sessionManagement(s -> s.sessionCreationPolicy(SessionCreationPolicy.STATELESS))
                .authorizeHttpRequests(a -> {
                    a.requestMatchers("/actuator/health/**", "/actuator/health", "/actuator/prometheus", "/actuator/info").permitAll();
                    a.requestMatchers("/v3/api-docs/**", "/swagger-ui/**", "/swagger-ui.html").permitAll();
                    if (jwt) a.requestMatchers("/internal/**").hasRole(READER_ROLE);
                    else a.requestMatchers("/internal/**").denyAll();
                    a.anyRequest().denyAll();
                });
        if (jwt) {
            http.oauth2ResourceServer(o -> o.jwt(j -> j.jwtAuthenticationConverter(new KeycloakRealmRoles())));
            log.info("/internal endpoints require a JWT from the configured issuer with role {}", READER_ROLE);
        } else {
            http.httpBasic(b -> b.disable());
            log.info("/internal endpoints are closed (no OAuth2 issuer configured)");
        }
        return http.build();
    }

    /** Lazy: the issuer's keys are fetched on first use, so startup never waits on the identity provider. */
    @Bean
    JwtDecoder jwtDecoder(@Value("${notifications.security.issuer-uri:}") String issuer) {
        if (issuer.isBlank()) return token -> { throw new org.springframework.security.oauth2.jwt.BadJwtException("no issuer configured"); };
        return new SupplierJwtDecoder(() -> NimbusJwtDecoder.withIssuerLocation(issuer).build());
    }

    /** Maps Keycloak's realm_access.roles claim to Spring ROLE_* authorities. */
    static final class KeycloakRealmRoles implements Converter<Jwt, AbstractAuthenticationToken> {
        @Override
        public AbstractAuthenticationToken convert(Jwt jwt) {
            return new JwtAuthenticationToken(jwt, authorities(jwt), jwt.getClaimAsString("azp"));
        }

        static Collection<GrantedAuthority> authorities(Jwt jwt) {
            Map<String, Object> realm = jwt.getClaimAsMap("realm_access");
            Collection<?> roles = realm == null ? List.of() : (Collection<?>) realm.getOrDefault("roles", List.of());
            return roles.stream().map(r -> (GrantedAuthority) new SimpleGrantedAuthority("ROLE_" + r)).toList();
        }
    }

}
