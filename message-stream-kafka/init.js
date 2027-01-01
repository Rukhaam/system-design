const { client, topic } = require("./kafka");
const { routes } = require("./routes");

async function setup() {
  const admin = client("topic-setup").admin();
  await admin.connect();
  // createTopics is safe to repeat when restarting the demo.
  await admin.createTopics({
    waitForLeaders: true,
    topics: [
      {
        topic,
        numPartitions: routes.length,
        replicationFactor: 1,
        configEntries: [{ name: "retention.ms", value: "86400000" }],
      },
    ],
  });
  await admin.disconnect();
}

setup().catch((error) => {
  console.error(error);
  process.exit(1);
});
