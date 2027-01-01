const db = require("./db");
const { client, subscribe, writerGroup } = require("./kafka");

// Compose starts this file twice, with different names but the SAME group.
// Kafka chooses which partitions each process receives. We never filter by ID.
const writer = process.argv[2];

async function saveLocation(event) {
  // PostgreSQL and Kafka cannot commit together here. If this worker dies
  // after INSERT but before committing its Kafka offset, a worker may retry.
  // The primary key keeps that retry from adding a duplicate row.
  await db.query(
    `INSERT INTO locations
       (partition_id, kafka_offset, delivery_id, latitude, longitude, recorded_at, writer)
     VALUES ($1, $2, $3, $4, $5, $6, $7)
     ON CONFLICT (partition_id, kafka_offset) DO NOTHING`,
    [event.partition, event.offset, event.id, event.lat, event.lng, event.time, writer],
  );
  console.log(writer, event.id, "partition", event.partition, "offset", event.offset);
}

subscribe(client(writer), writerGroup, saveLocation).catch((error) => {
  console.error(error);
  process.exit(1);
});
