package ke.drivevault.notifications.adapter.in.web;

import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.Mockito.when;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.jwt;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.util.List;
import java.util.Map;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Nested;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.webmvc.test.autoconfigure.WebMvcTest;
import org.springframework.context.annotation.Import;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;

import ke.drivevault.notifications.application.port.in.ListNotificationJobsQuery;

/** Who may read /internal/notification-jobs. */
class NotificationJobSecurityTest {

    @WebMvcTest(NotificationJobController.class)
    @Import(SecurityConfig.class)
    @TestPropertySource(properties = { "notifications.inspection-enabled=true", "notifications.security.issuer-uri=http://issuer.invalid/realms/drivevault" })
    @Nested
    class WithIssuer {
        @Autowired MockMvc mvc;
        @MockitoBean ListNotificationJobsQuery query;

        @BeforeEach
        void stub() {
            when(query.recent(anyInt())).thenReturn(new ListNotificationJobsQuery.Page(0, List.of()));
        }

        @Test
        void noTokenIsUnauthorized() throws Exception {
            mvc.perform(get("/internal/notification-jobs")).andExpect(status().isUnauthorized());
        }

        @Test
        void tokenWithoutTheRoleIsForbidden() throws Exception {
            mvc.perform(get("/internal/notification-jobs").with(jwt().jwt(j -> j.claim("realm_access", Map.of("roles", List.of("offline_access"))))
                    .authorities(SecurityConfig.KeycloakRealmRoles::authorities)))
                    .andExpect(status().isForbidden());
        }

        @Test
        void readerRoleCanList() throws Exception {
            mvc.perform(get("/internal/notification-jobs").with(jwt().jwt(j -> j.claim("realm_access", Map.of("roles", List.of(SecurityConfig.READER_ROLE))))
                    .authorities(SecurityConfig.KeycloakRealmRoles::authorities)))
                    .andExpect(status().isOk()).andExpect(jsonPath("$.total").value(0));
        }

        @Test
        void anythingElseIsDenied() throws Exception {
            mvc.perform(get("/internal/replay").with(jwt().jwt(j -> j.claim("realm_access", Map.of("roles", List.of(SecurityConfig.READER_ROLE))))
                    .authorities(SecurityConfig.KeycloakRealmRoles::authorities)))
                    .andExpect(status().is4xxClientError());
        }
    }

    @WebMvcTest(NotificationJobController.class)
    @Import(SecurityConfig.class)
    @TestPropertySource(properties = "notifications.inspection-enabled=true")
    @Nested
    class WithoutIssuer {
        @Autowired MockMvc mvc;
        @MockitoBean ListNotificationJobsQuery query;

        @Test
        void closedEvenToAValidLookingToken() throws Exception {
            mvc.perform(get("/internal/notification-jobs").with(jwt().jwt(j -> j.claim("realm_access", Map.of("roles", List.of(SecurityConfig.READER_ROLE))))
                    .authorities(SecurityConfig.KeycloakRealmRoles::authorities)))
                    .andExpect(status().isForbidden());
        }
    }
}
