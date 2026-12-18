-- Notification jobs created from loan lifecycle events (MySQL 8.4).
-- One job per event: the UNIQUE event_id makes redelivery harmless.
-- status is PENDING until a delivery provider exists; this service never marks a
-- job as delivered because it does not send anything.
create table notification_jobs (
    id              bigint       not null auto_increment primary key,
    event_id        char(36)     not null,
    event_type      varchar(64)  not null,
    schema_version  int          not null,
    aggregate_type  varchar(32)  not null,
    aggregate_id    varchar(64)  not null,
    correlation_id  varchar(64)  not null,
    recipient_type  varchar(16)  not null,
    customer_id     bigint,
    loan_id         bigint       not null,
    template        varchar(64)  not null,
    channel         varchar(16)  not null default 'sms',
    status          varchar(16)  not null default 'PENDING',
    params          json         not null,
    occurred_at     datetime(3)  not null,
    created_at      datetime(3)  not null default current_timestamp(3),
    constraint notification_jobs_event_id_key unique (event_id),
    constraint notification_jobs_recipient_chk check (recipient_type in ('borrower', 'staff')),
    constraint notification_jobs_status_chk check (status in ('PENDING')),
    index notification_jobs_loan_idx (loan_id, created_at desc)
) engine = InnoDB default charset = utf8mb4 collate = utf8mb4_0900_ai_ci;
