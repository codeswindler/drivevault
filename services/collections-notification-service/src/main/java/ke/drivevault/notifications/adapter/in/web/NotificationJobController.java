package ke.drivevault.notifications.adapter.in.web;

import java.util.List;

import org.springframework.boot.autoconfigure.condition.ConditionalOnBooleanProperty;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.Parameter;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import ke.drivevault.notifications.application.port.in.ListNotificationJobsQuery;

/**
 * Read-only view of notification jobs. Registered only when
 * notifications.inspection-enabled=true. There is deliberately no endpoint to replay,
 * delete or change anything.
 */
@RestController
@Tag(name = "Notification jobs", description = "Read-only inspection of queued notifications")
@ConditionalOnBooleanProperty("notifications.inspection-enabled")
public class NotificationJobController {

    public record JobPage(long total, String note, List<NotificationJobResponse> jobs) {
    }

    private final ListNotificationJobsQuery query;

    public NotificationJobController(ListNotificationJobsQuery query) {
        this.query = query;
    }

    @GetMapping("/internal/notification-jobs")
    @Operation(summary = "List the most recent notification jobs", description = "Newest first. Jobs are queued only: no SMS, email or WhatsApp provider is configured.")
    public JobPage list(@Parameter(description = "How many jobs to return (1-200)") @RequestParam(defaultValue = "50") @Min(1) @Max(200) int limit) {
        var page = query.recent(limit);
        return new JobPage(page.total(),
                "PENDING means queued for a future sender. Nothing has been delivered: no SMS, email or WhatsApp provider is configured.",
                page.jobs().stream().map(NotificationJobResponse::of).toList());
    }
}
