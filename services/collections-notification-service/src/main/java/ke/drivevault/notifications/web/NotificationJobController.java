package ke.drivevault.notifications.web;

import java.util.List;
import java.util.Map;

import org.springframework.boot.autoconfigure.condition.ConditionalOnBooleanProperty;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import ke.drivevault.notifications.jobs.NotificationJob;
import ke.drivevault.notifications.jobs.NotificationJobRepository;

/**
 * Development-only, read-only view of notification jobs. Registered only when
 * notifications.inspection-enabled=true, and the server binds to 127.0.0.1 by default.
 * There is deliberately no endpoint to replay, delete or change anything.
 */
@RestController
@ConditionalOnBooleanProperty("notifications.inspection-enabled")
public class NotificationJobController {

    private final NotificationJobRepository jobs;

    public NotificationJobController(NotificationJobRepository jobs) {
        this.jobs = jobs;
    }

    @GetMapping("/internal/notification-jobs")
    public Map<String, Object> list(@RequestParam(defaultValue = "50") int limit) {
        List<NotificationJob> recent = jobs.recent(limit);
        return Map.of(
                "total", jobs.count(),
                "note", "PENDING means queued for a future sender. Nothing has been delivered: no SMS, email or WhatsApp provider is configured.",
                "jobs", recent);
    }
}
