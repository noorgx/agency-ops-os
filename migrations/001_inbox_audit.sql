-- Webhook inbox: one row per provider event. The primary key is the dedupe.
CREATE TABLE inbox_events (
  source      text        NOT NULL,
  event_id    text        NOT NULL,
  received_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (source, event_id)
);
CREATE INDEX inbox_events_received_at ON inbox_events (received_at);

-- Append-only audit trail of business changes.
CREATE TABLE audit_log (
  id        bigint      GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  at        timestamptz NOT NULL DEFAULT now(),
  actor     text        NOT NULL,
  action    text        NOT NULL,
  entity    text        NOT NULL,
  entity_id text        NOT NULL,
  data      jsonb
);
CREATE INDEX audit_log_entity ON audit_log (entity, entity_id, at DESC);
