package ke.drivevault.notifications.adapter.out.persistence;

import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Repository;

import ke.drivevault.notifications.application.port.out.NotificationJobStore;
import ke.drivevault.notifications.domain.EventType;
import ke.drivevault.notifications.domain.LoanReference;
import ke.drivevault.notifications.domain.NotificationJob;
import ke.drivevault.notifications.domain.NotificationTemplate;
import tools.jackson.core.type.TypeReference;
import tools.jackson.databind.json.JsonMapper;

/**
 * Outbound persistence adapter over the service-owned {@code notifications} schema.
 * {@code ON CONFLICT (event_id) DO NOTHING} makes saves idempotent under redelivery
 * and concurrent consumers.
 */
@Repository
public class JdbcNotificationJobStore implements NotificationJobStore {

    private final JdbcClient jdbc;
    private final JsonMapper json;

    public JdbcNotificationJobStore(JdbcClient jdbc, JsonMapper json) {
        this.jdbc = jdbc;
        this.json = json;
    }

    @Override
    public boolean saveIfAbsent(NotificationJob job) {
        int rows = jdbc.sql("""
                insert into notifications.notification_jobs
                  (event_id, event_type, schema_version, aggregate_type, aggregate_id, correlation_id,
                   recipient_type, customer_id, loan_id, template, channel, status, params, occurred_at)
                values (:eventId, :eventType, 1, :aggregateType, :aggregateId, :correlationId,
                   :recipientType, :customerId, :loanId, :template, :channel, :status, cast(:params as jsonb), :occurredAt)
                on conflict (event_id) do nothing
                """)
                .param("eventId", job.eventId())
                .param("eventType", job.eventType().wireName())
                .param("aggregateType", job.eventType().aggregateType().name().toLowerCase())
                .param("aggregateId", String.valueOf(job.aggregateId()))
                .param("correlationId", job.correlationId())
                .param("recipientType", job.recipient().name().toLowerCase())
                .param("customerId", job.loan().customerId())
                .param("loanId", job.loan().loanId())
                .param("template", job.template().code())
                .param("channel", job.channel().name().toLowerCase())
                .param("status", job.status().name())
                .param("params", json.writeValueAsString(job.params()))
                .param("occurredAt", job.occurredAt())
                .update();
        return rows == 1;
    }

    @Override
    public List<NotificationJob> recent(int limit) {
        return jdbc.sql("select * from notifications.notification_jobs order by id desc limit :limit").param("limit", limit).query(this::map).list();
    }

    @Override
    public long count() {
        return jdbc.sql("select count(*) from notifications.notification_jobs").query(Long.class).single();
    }

    private NotificationJob map(ResultSet rs, int n) throws SQLException {
        Map<String, Object> params = json.readValue(rs.getString("params"), new TypeReference<Map<String, Object>>() { });
        EventType type = EventType.fromWireName(rs.getString("event_type")).orElseThrow();
        String templateCode = rs.getString("template");
        NotificationTemplate template = java.util.Arrays.stream(NotificationTemplate.values())
                .filter(t -> t.code().equals(templateCode)).findFirst().orElseThrow();
        return new NotificationJob(
                rs.getLong("id"),
                rs.getObject("event_id", UUID.class),
                type,
                Long.parseLong(rs.getString("aggregate_id")),
                rs.getString("correlation_id"),
                NotificationJob.Recipient.valueOf(rs.getString("recipient_type").toUpperCase()),
                new LoanReference(rs.getLong("loan_id"), String.valueOf(params.get("loanNumber")), rs.getLong("customer_id")),
                template,
                NotificationJob.Channel.valueOf(rs.getString("channel").toUpperCase()),
                NotificationJob.Status.valueOf(rs.getString("status")),
                params,
                rs.getObject("occurred_at", OffsetDateTime.class),
                rs.getObject("created_at", OffsetDateTime.class));
    }
}
