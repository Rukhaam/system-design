/*
 * Algorithm for one chat server
 * 1. Open separate Redis connections for publishing and subscribing.
 * 2. Subscribe to the shared channel before accepting browser connections.
 * 3. Serve the chat page and upgrade /chat requests to WebSockets.
 * 4. Validate each incoming message and publish it once with this server's port.
 * 5. When Redis delivers a message, forward it to every local socket, including
 *    the sender. Sending a second local echo in step 4 would create duplicates.
 */
import { createServer } from "node:http";
import { readFileSync } from "node:fs";
import { createClient } from "redis";
import { WebSocket, WebSocketServer } from "ws";

const port = Number(process.argv[2] ?? 3001);
const channel = process.env.CHAT_CHANNEL ?? "lab:chat";
const publisher = createClient({
  url: process.env.REDIS_URL ?? "redis://127.0.0.1:6379",
  disableOfflineQueue: true
});
const subscriber = publisher.duplicate();
for (const client of [publisher, subscriber]) {
  client.on("error", error => console.error(port, "Redis unavailable. Check npm run redis:up", error.message));
}

const page = readFileSync(new URL("./index.html", import.meta.url));
const http = createServer((request, response) => {
  if (request.url !== "/") return response.writeHead(404).end();
  response.writeHead(200, { "Content-Type": "text/html; charset=utf-8" }).end(page);
});

const sockets = new WebSocketServer({
  server: http,
  path: "/chat",
  maxPayload: 8192,
  // Only accept browser connections from this local page.
  verifyClient: ({ origin }) => !origin || ["127.0.0.1", "localhost"].some(
    host => origin === "http://" + host + ":" + http.address().port
  )
});

await Promise.all([publisher.connect(), subscriber.connect()]);
await subscriber.subscribe(channel, message => {
  for (const socket of sockets.clients) {
    if (socket.readyState !== WebSocket.OPEN) continue;
    // Disconnect slow readers before their outgoing queues grow unbounded.
    if (socket.bufferedAmount > 1024 * 1024) socket.terminate();
    else socket.send(message);
  }
});

sockets.on("connection", socket => {
  socket.on("error", error => console.error("Socket error", error.message));
  socket.on("message", async (data, binary) => {
    let input;
    try {
      if (!binary) input = JSON.parse(data.toString());
    } catch {
      return socket.close(1007, "Invalid JSON");
    }
    const name = typeof input?.name === "string" && input.name.trim();
    const text = typeof input?.text === "string" && input.text.trim();
    if (!name || name.length > 24 || !text || text.length > 500) {
      return socket.close(1008, "Invalid name or message");
    }
    try {
      if (!subscriber.isReady) throw new Error("Subscription unavailable");
      await publisher.publish(channel, JSON.stringify({
        name, text, port: http.address().port, time: Date.now()
      }));
    } catch (error) {
      console.error("Publish failed", error.message);
      socket.close(1011, "Redis unavailable");
    }
  });
});

http.listen(port, "127.0.0.1", () => {
  const address = http.address();
  console.log("Chat ready at http://127.0.0.1:" + address.port);
  process.send?.(address.port);
});
