package ke.drivevault.notifications.application.service;

import ke.drivevault.notifications.application.port.in.ListNotificationJobsQuery;
import ke.drivevault.notifications.application.port.in.RecordNotificationUseCase;
import ke.drivevault.notifications.application.port.out.NotificationJobStore;
import ke.drivevault.notifications.domain.LoanEvent;
import ke.drivevault.notifications.domain.NotificationPolicy;

/**
 * Application service. Framework-free: wired as a bean in config, tested with a fake store.
 * Idempotency lives in the store's unique event ID, so concurrent or repeated
 * deliveries of the same event cannot produce two jobs.
 */
public class NotificationService implements RecordNotificationUseCase, ListNotificationJobsQuery {

    private static final int MAX_PAGE = 200;

    private final NotificationPolicy policy;
    private final NotificationJobStore store;

    public NotificationService(NotificationPolicy policy, NotificationJobStore store) {
        this.policy = policy;
        this.store = store;
    }

    @Override
    public Outcome record(LoanEvent event) {
        return store.saveIfAbsent(policy.jobFor(event)) ? Outcome.JOB_CREATED : Outcome.DUPLICATE_IGNORED;
    }

    @Override
    public Page recent(int limit) {
        return new Page(store.count(), store.recent(Math.max(1, Math.min(limit, MAX_PAGE))));
    }
}
