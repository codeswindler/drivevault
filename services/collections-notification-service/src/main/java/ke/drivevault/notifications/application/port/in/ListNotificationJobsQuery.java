package ke.drivevault.notifications.application.port.in;

import java.util.List;

import ke.drivevault.notifications.domain.NotificationJob;

/** Inbound port: read recent jobs (read-only). */
public interface ListNotificationJobsQuery {

    record Page(long total, List<NotificationJob> jobs) {
    }

    Page recent(int limit);
}
