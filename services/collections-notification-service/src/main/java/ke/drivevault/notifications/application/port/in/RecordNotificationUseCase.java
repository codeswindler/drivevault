package ke.drivevault.notifications.application.port.in;

import ke.drivevault.notifications.domain.LoanEvent;

/** Inbound port: turn a loan event into its notification job, exactly once per event. */
public interface RecordNotificationUseCase {

    enum Outcome { JOB_CREATED, DUPLICATE_IGNORED }

    Outcome record(LoanEvent event);
}
