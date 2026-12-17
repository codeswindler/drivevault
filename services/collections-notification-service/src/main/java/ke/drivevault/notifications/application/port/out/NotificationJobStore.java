package ke.drivevault.notifications.application.port.out;

import java.util.List;

import ke.drivevault.notifications.domain.NotificationJob;

/** Outbound port: durable storage for jobs, unique per event ID. */
public interface NotificationJobStore {

    /** @return true if stored, false if a job for the same event already exists */
    boolean saveIfAbsent(NotificationJob job);

    List<NotificationJob> recent(int limit);

    long count();
}
