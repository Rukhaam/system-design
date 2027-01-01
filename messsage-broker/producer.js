import amqp from "amqplib";
import { randomUUID } from "node:crypto";
import { brokerUrl, queueName, queueOptions } from "./broker.js";

async function sendReportRequest() {
  // Step 1. Read the words after "node producer.js" as one report title.
  // Give each request an ID so you can follow it through both terminals.
  const report = {
    id: randomUUID(),
    title: process.argv.slice(2).join(" ").trim() || "Monthly sales",
  };

  // Step 2. Open a TCP connection. A channel is a logical session inside it.
  // A confirm channel lets us ask whether RabbitMQ accepted our publication.
  const connection = await amqp.connect(brokerUrl);
  try {
    const channel = await connection.createConfirmChannel();

    // Step 3. Create the queue if it doesn't exist. This also means we can
    // run the producer before starting any workers.
    await channel.assertQueue(queueName, queueOptions);

    // Step 4. RabbitMQ carries bytes. Encode the object as JSON, then UTF-8.
    const body = Buffer.from(JSON.stringify(report), "utf8");

    // sendToQueue uses the default exchange with the queue name as routing key.
    // "durable" preserves the queue on restart. "persistent" asks RabbitMQ
    // to preserve this particular message too.
    channel.sendToQueue(queueName, body, {
      contentType: "application/json",
      persistent: true,
    });

    // Step 5. Wait for the broker's confirmation before closing the socket.
    // A worker may still be offline or busy when this line finishes.
    await channel.waitForConfirms();
    console.log("RabbitMQ accepted", report);
  } finally {
    // Closing the connection closes its channels as well.
    await connection.close();
  }
}

sendReportRequest().catch((error) => {
  console.error("Could not publish the report request.", error.message);
  process.exitCode = 1;
});
