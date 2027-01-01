const { Kafka, logLevel } = require("kafkajs");

const topic = "delivery.locations";
const writerGroup = "delivery-logs";
const socketGroup = "live-tracking";

function client(clientId) {
  // Docker's internal address is different from the host listener on 9092.
  return new Kafka({ clientId, brokers: ["kafka:29092"], logLevel: logLevel.WARN });
}

// All three consumers use the same code here. The groupId determines whether
// they divide the work with each other or read their own copy of the stream.
async function subscribe(kafka, groupId, handleLocation) {
  const consumer = kafka.consumer({ groupId, sessionTimeout: 15000 });
  consumer.on(consumer.events.GROUP_JOIN, ({ payload }) => {
    console.log(groupId, "now owns", payload.memberAssignment);
  });
  consumer.on(consumer.events.CRASH, ({ payload }) => {
    if (!payload.restart) process.exit(1); // let Compose replace a failed worker
  });

  await consumer.connect();
  // A brand new group starts at the oldest retained record. On restart,
  // Kafka resumes at the group's committed offset for each partition.
  await consumer.subscribe({ topic, fromBeginning: true });
  await consumer.run({
    eachMessage: async ({ partition, message }) => {
      const location = JSON.parse(message.value.toString());
      // KafkaJS resolves this offset after our handler succeeds. Await the
      // database write here so a failed INSERT cannot silently skip a record.
      await handleLocation({ ...location, partition, offset: message.offset });
    },
  });

  process.once("SIGTERM", async () => {
    await consumer.disconnect();
    process.exit(0);
  });
}

module.exports = { client, subscribe, topic, writerGroup, socketGroup };
