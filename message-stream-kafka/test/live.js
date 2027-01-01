// Run against the local Compose stack with both writers running.
// Observe real messages without changing the offsets of either group.
const assert = require("node:assert/strict");
const { WebSocket } = require("ws");
const socket = new WebSocket("ws://127.0.0.1:3080/live");
const received = new Map();
const matched = new Set();
const timeout = setTimeout(() => {
  console.error("Timed out waiting for matching socket and database events.");
  socket.terminate();
  process.exitCode = 1;
}, 30000);

socket.on("message", (data) => {
  const message = JSON.parse(data);
  if (message.type === "location") {
    const { partition, offset, id } = message.event;
    received.set(partition + ":" + offset, id);
    return;
  }
  if (message.type !== "panel" || !message.groups || !message.logs) return;
  const writers = message.groups.find((group) => group.name === "delivery-logs");
  const live = message.groups.find((group) => group.name === "live-tracking");
  if (writers?.state !== "Stable" || live?.state !== "Stable" || writers.members.length !== 2)
    return;
  assert.equal(live.members.length, 1);
  for (const group of [writers, live]) {
    const partitions = group.members.flatMap((member) => member.partitions);
    assert.deepEqual(partitions.sort(), [0, 1, 2, 3]);
  }
  for (const writer of writers.members) assert.equal(writer.partitions.length, 2);

  // A SQL insert may happen before or after the corresponding socket update.
  for (const row of message.logs) {
    const key = row.partition_id + ":" + row.kafka_offset;
    if (received.get(key) === row.delivery_id) matched.add(row.partition_id);
  }
  if (matched.size === 4) {
    console.log("Both groups cover all four partitions. Live events match PostgreSQL rows.");
    clearTimeout(timeout);
    socket.close();
  }
});
