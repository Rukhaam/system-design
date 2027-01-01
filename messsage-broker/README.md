# RabbitMQ work queues with Node.js

Imagine a web app that takes five seconds to generate a report. The producer
submits a request and exits. A worker can pick it up later, even if the two
programs never run at the same time. This demo simulates the work with a timer.
It doesn't create a report file.

## Try it in PowerShell

Start Docker Desktop and use Node.js 18 or newer. Run these commands from the
repository root. You only need `npm.cmd ci` on a fresh checkout.

```powershell
Set-Location .\messsage-broker
npm.cmd ci
npm.cmd run up
npm.cmd run send -- "January sales"
```

Open [RabbitMQ Management](http://127.0.0.1:15672/) and sign in with
`guest` as both username and password. These credentials are for local practice.
Under **Queues and Streams**, select **reports**. Give the dashboard a few
seconds to refresh. With one request and no workers, **Ready** should be 1.

Now run this in the same terminal.

```powershell
npm.cmd run worker -- --once
```

The worker prints the same ID as the producer. During the five-second delay
the message is **Unacked**. Once acknowledged, it leaves the queue. Both
counts return to zero. The dashboard may refresh too slowly to show the middle step.

## Follow the code

1. [broker.js](broker.js) defines the AMQP address and the durable queue.
2. [producer.js](producer.js) sends a persistent JSON message through RabbitMQ's
   default exchange. A publisher confirm tells the producer the broker accepted it.
3. [consumer.js](consumer.js) receives the message, simulates work, then sends
   an acknowledgement. This tells the broker it can remove that delivery.

## Experiments

- **Share work.** Start `npm.cmd run worker` in two terminals in this folder.
  In a third, run `1..4 | ForEach-Object { node producer.js "Report $_" }`.
  Each job goes to one worker. Prefetch limits each worker to one unfinished job.
- **See a retry.** Stop both workers with Ctrl+C. Send one request and start
  `node consumer.js`. Press Ctrl+C during the delay, then restart the worker.
  Look for the same ID and `Redelivered? true`. If work finished just before a
  crash, a retry could repeat it. A real app can record completed IDs to prevent this.
- **Test persistence.** Stop the workers, send a request, run `npm.cmd run down`,
  then `npm.cmd run up`. Run the worker and check the ID. The named Docker volume
  keeps broker data between container runs.

Stop workers with Ctrl+C and run `npm.cmd run down` when finished. If you see
`ECONNREFUSED`, start Docker Desktop and run `npm.cmd run up` again.

## Official documentation

- [RabbitMQ Hello World in JavaScript](https://www.rabbitmq.com/tutorials/tutorial-one-javascript)
- [Work queues, acknowledgements and prefetch](https://www.rabbitmq.com/tutorials/tutorial-two-javascript)
- [Publisher confirms and consumer acknowledgements](https://www.rabbitmq.com/docs/confirms)
- [amqplib channel API](https://amqp-node.github.io/amqplib/channel_api.html)
