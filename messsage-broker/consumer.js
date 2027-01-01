import amqp from "amqplib";
import { setTimeout as sleep } from "node:timers/promises";
import { brokerUrl, queueName, queueOptions } from "./broker.js";

async function startWorker() {
  // Step 1. A worker keeps its connection open while waiting for new work.
  const connection = await amqp.connect(brokerUrl);
  connection.on("error", (error) => console.error("Connection error", error.message));

  try {
    const channel = await connection.createChannel();
    await channel.assertQueue(queueName, queueOptions);

    // Step 2. Allow just one unacknowledged job per consumer. If you start
    // two workers, a free worker can take another job while its peer is busy.
    await channel.prefetch(1);

    async function handleDelivery(message) {
      // RabbitMQ can cancel the subscription, for example if the queue is deleted.
      if (message === null) {
        console.log("RabbitMQ cancelled the subscription.");
        await connection.close();
        return;
      }

      // Step 3. Reverse the producer's encoding. Reject invalid input once.
      // Requeuing broken JSON would deliver the same broken message forever.
      let report;
      try {
        report = JSON.parse(message.content.toString("utf8"));
        if (typeof report?.id !== "string" || typeof report.title !== "string") {
          throw new Error("Expected a report ID and title.");
        }
      } catch (error) {
        console.error("Discarding invalid request", error.message);
        channel.reject(message, false); // false means do not requeue
        return;
      }

      // Step 4. Simulate a slow task. Watch "Unacked" in the dashboard here.
      // Stop this process with Ctrl+C now to try a redelivery.
      console.log("Preparing", report, "Redelivered?", message.fields.redelivered);
      await sleep(5000);

      // In one-job mode stop future deliveries before ack frees our slot.
      const stopAfterJob = process.argv.includes("--once");
      if (stopAfterJob) {
        await channel.cancel(message.fields.consumerTag);
      }

      // Step 5. Acknowledge on the same channel that received the delivery.
      // If the connection dies before ack, RabbitMQ can deliver the job again.
      // A real worker should use report.id to avoid repeating side effects.
      channel.ack(message);

      // ack is buffered. Wait for the channel close handshake so the ack
      // reaches RabbitMQ before we tear down the underlying connection.
      if (stopAfterJob) {
        await channel.close();
        await connection.close();
      }
      console.log("Finished and acknowledged", report.id);
    }

    // noAck: false means the worker takes responsibility for acknowledging.
    // consume registers the callback and returns once the subscription is ready.
    console.log("Listening on", queueName, "- press Ctrl+C to stop.");
    await channel.consume(queueName, handleDelivery, { noAck: false });
  } catch (error) {
    await connection.close();
    throw error;
  }
}

startWorker().catch((error) => {
  console.error("Could not start the worker.", error.message);
  process.exitCode = 1;
});
