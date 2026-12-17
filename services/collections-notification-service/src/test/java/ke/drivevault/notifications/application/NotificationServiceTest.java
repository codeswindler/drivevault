package ke.drivevault.notifications.application;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import org.junit.jupiter.api.Test;

import ke.drivevault.notifications.application.port.in.RecordNotificationUseCase.Outcome;
import ke.drivevault.notifications.application.port.out.NotificationJobStore;
import ke.drivevault.notifications.application.service.NotificationService;
import ke.drivevault.notifications.domain.EventDetails;
import ke.drivevault.notifications.domain.EventType;
import ke.drivevault.notifications.domain.LoanEvent;
import ke.drivevault.notifications.domain.LoanReference;
import ke.drivevault.notifications.domain.Money;
import ke.drivevault.notifications.domain.NotificationJob;
import ke.drivevault.notifications.domain.NotificationPolicy;
import ke.drivevault.notifications.domain.PaymentChannel;

/** The use case with an in-memory store: no Spring, no database, no broker. */
class NotificationServiceTest {

    static class InMemoryStore implements NotificationJobStore {
        final Map<UUID, NotificationJob> jobs = new LinkedHashMap<>();

        @Override
        public synchronized boolean saveIfAbsent(NotificationJob job) {
            return jobs.putIfAbsent(job.eventId(), job) == null;
        }

        @Override
        public List<NotificationJob> recent(int limit) {
            List<NotificationJob> all = new ArrayList<>(jobs.values());
            return all.subList(Math.max(0, all.size() - limit), all.size());
        }

        @Override
        public long count() {
            return jobs.size();
        }
    }

    private final InMemoryStore store = new InMemoryStore();
    private final NotificationService service = new NotificationService(new NotificationPolicy(), store);

    private LoanEvent event(UUID id) {
        return new LoanEvent(id, EventType.PAYMENT_RECORDED, OffsetDateTime.now(), "loan-7",
                new EventDetails.Payment(42, new LoanReference(7, "LN-2026-0129", 3), Money.kes(5000), PaymentChannel.CASH));
    }

    @Test
    void theSameEventTwiceIsOneJob() {
        UUID id = UUID.randomUUID();
        assertThat(service.record(event(id))).isEqualTo(Outcome.JOB_CREATED);
        assertThat(service.record(event(id))).isEqualTo(Outcome.DUPLICATE_IGNORED);
        assertThat(store.count()).isEqualTo(1);
    }

    @Test
    void listingIsCappedAt200() {
        for (int i = 0; i < 205; i++) service.record(event(UUID.randomUUID()));
        assertThat(service.recent(10_000).jobs()).hasSize(200);
        assertThat(service.recent(0).jobs()).hasSize(1);
        assertThat(service.recent(5).total()).isEqualTo(205);
    }
}
