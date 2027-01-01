const { setTimeout: sleep } = require("node:timers/promises");
const { Partitioners } = require("kafkajs");
const { client, topic } = require("./kafka");
const { routes, sample } = require("./routes");

async function publish() {
  const producer = client("courier-simulator").producer({
    createPartitioner: Partitioners.DefaultPartitioner,
  });
  await producer.connect();

  while (true) {
    const now = Date.now();
    const messages = routes.map((route) => ({
      key: route.id,
      // Explicit routing guarantees one active courier per partition in
      // this small demo. Removing this line lets KafkaJS hash the key instead.
      // A stable partition preserves order for a courier, not across couriers.
      partition: route.partition,
      value: JSON.stringify(sample(route, now)),
    }));
    await producer.send({ topic, messages });
    await sleep(2000);
  }
}

publish().catch((error) => {
  console.error(error);
  process.exit(1);
});
