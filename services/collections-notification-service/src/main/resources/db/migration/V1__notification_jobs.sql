-- Notification jobs created from loan lifecycle events.
-- One job per event: the UNIQUE event_id makes redelivery harmless.
-- status is PENDING until a delivery provider exists; this service never marks a
-- job as delivered because it does not send anything.
create table notification_jobs (
    id              bigserial primary key,
    event_id        uuid        not null,
    event_type      text        not null,
    schema_version  integer     not null,
    aggregate_type  text        not null,
    aggregate_id    text        not null,
    correlation_id  text        not null,
    recipient_type  text        not null check (recipient_type in ('borrower', 'staff')),
    customer_id     bigint,
    loan_id         bigint      not null,
    template        text        not null,
    channel         text        not null default 'sms',
    status          text        not null default 'PENDING' check (status in ('PENDING')),
    params          jsonb       not null,
    occurred_at     timestamptz not null,
    created_at      timestamptz not null default now(),
    constraint notification_jobs_event_id_key unique (event_id)
);

create index notification_jobs_loan_idx on notification_jobs (loan_id, created_at desc);
