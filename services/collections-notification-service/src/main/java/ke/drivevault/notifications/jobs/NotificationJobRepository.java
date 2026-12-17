package ke.drivevault.notifications.jobs;

import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Repository;

import ke.drivevault.notifications.events.EventEnvelope;
import tools.jackson.core.type.TypeReference;
import tools.jackson.databind.json.JsonMapper;

@Repository
public class NotificationJobRepository {

    private final JdbcClient jdbc;
    private final JsonMapper json;

    public NotificationJobRepository(JdbcClient jdbc, JsonMapper json) {
        this.jdbc = jdbc;
        this.json = json;
    }

    /**
     * Insert the job for this event unless one already exists. The unique event_id
     * constraint makes this safe under redelivery and concurrent consumers.
     *
     * @return true if a new job was created, false if the event was already handled
     */
    public boolean createIfAbsent(EventEnvelope e, NotificationPlanner.Plan plan) {
        int rows = jdbc.sql("""
                insert into notifications.notification_jobs
                  (event_id, event_type, schema_version, aggregate_type, aggregate_id, correlation_id,
                   recipient_type, customer_id, loan_id, template, channel, params, occurred_at)
                values (:eventId, :eventType, :schemaVersion, :aggregateType, :aggregateId, :correlationId,
                   :recipientType, :customerId, :loanId, :template, :channel, cast(:params as jsonb), :occurredAt)
                on conflict (event_id) do nothing
                """)
                .param("eventId", e.eventId())
                .param("eventType", e.eventType())
                .param("schemaVersion", e.schemaVersion())
                .param("aggregateType", e.aggregateType())
                .param("aggregateId", e.aggregateId())
                .param("correlationId", e.correlationId())
                .param("recipientType", plan.recipientType())
                .param("customerId", plan.customerId())
                .param("loanId", plan.loanId())
                .param("template", plan.template())
                .param("channel", plan.channel())
                .param("params", json.writeValueAsString(plan.params()))
                .param("occurredAt", e.occurredAt())
                .update();
        return rows == 1;
    }

    public List<NotificationJob> recent(int limit) {
        return jdbc.sql("select * from notifications.notification_jobs order by id desc limit :limit")
                .param("limit", Math.max(1, Math.min(limit, 200)))
                .query(this::map)
                .list();
    }

    public long countForEvent(UUID eventId) {
        return jdbc.sql("select count(*) from notifications.notification_jobs where event_id = :id").param("id", eventId).query(Long.class).single();
    }

    public long count() {
        return jdbc.sql("select count(*) from notifications.notification_jobs").query(Long.class).single();
    }

    private NotificationJob map(ResultSet rs, int n) throws SQLException {
        long customer = rs.getLong("customer_id");
        Long customerId = rs.wasNull() ? null : customer;
        Map<String, Object> params = json.readValue(rs.getString("params"), new TypeReference<Map<String, Object>>() { });
        return new NotificationJob(
                rs.getLong("id"),
                rs.getObject("event_id", UUID.class),
                rs.getString("event_type"),
                rs.getString("recipient_type"),
                customerId,
                rs.getLong("loan_id"),
                rs.getString("template"),
                rs.getString("channel"),
                rs.getString("status"),
                params,
                rs.getObject("occurred_at", OffsetDateTime.class),
                rs.getObject("created_at", OffsetDateTime.class));
    }
}
