import { test } from "node:test";
import assert from "node:assert/strict";
import { registerOutboxBacklogGauge, registry } from "./telemetry";

test("outbox backlog gauges report what the reader returns on each scrape", async () => {
  let calls = 0;
  registerOutboxBacklogGauge(async () => {
    calls++;
    return { pending: 7, oldestAgeSeconds: 42 };
  });
  const text = await registry.metrics();
  assert.match(text, /outbox_pending_events\{[^}]*\} 7/);
  assert.match(text, /outbox_oldest_pending_age_seconds\{[^}]*\} 42/);
  assert.ok(calls >= 2);
});
