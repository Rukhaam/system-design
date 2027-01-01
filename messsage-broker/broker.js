// Both programs must agree on the queue name and its settings.
// RabbitMQ rejects a declaration that changes an existing queue's durability.
export const queueName = "reports";
export const queueOptions = { durable: true };

// These are the default credentials for this local learning environment.
// Port 5672 speaks AMQP. The browser dashboard uses port 15672.
export const brokerUrl = "amqp://guest:guest@127.0.0.1:5672";
