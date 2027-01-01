CREATE TABLE locations (
  partition_id smallint NOT NULL,
  kafka_offset bigint NOT NULL,
  delivery_id text NOT NULL,
  latitude double precision NOT NULL,
  longitude double precision NOT NULL,
  recorded_at timestamptz NOT NULL,
  writer text NOT NULL,
  -- An offset is unique only within a partition of this one topic.
  PRIMARY KEY (partition_id, kafka_offset)
);
CREATE INDEX recent_locations ON locations (recorded_at DESC, partition_id);
