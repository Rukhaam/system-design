/*
 * Algorithm
 * 1. Launch two separate servers on OS-assigned ports and an isolated channel.
 * 2. Connect a browser-style socket to each, then send in both directions.
 * 3. Check sender echo, cross-port delivery, message order and invalid input.
 * 4. Clean up both processes even when an assertion fails.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { fork } from "node:child_process";
import { once } from "node:events";
import WebSocket from "ws";

test("Redis relays chat between separate processes", { timeout: 15000 }, async t => {
  const channel = "test:" + crypto.randomUUID();
  async function launch() {
    const child = fork(new URL("./server.js", import.meta.url), ["0"], {
      env: { ...process.env, CHAT_CHANNEL: channel }
    });
    t.after(() => child.kill());
    const [port] = await once(child, "message", { signal: AbortSignal.timeout(10000) });
    const socket = new WebSocket("ws://127.0.0.1:" + port + "/chat");
    t.after(() => socket.terminate());
    await once(socket, "open");
    return { port, socket };
  }

  const clients = await Promise.all([launch(), launch()]);
  for (const { port, socket } of clients) {
    const received = clients.map(client => once(client.socket, "message"));
    socket.send(JSON.stringify({ name: "Ada", text: "Hello from " + port }));
    for (const [data] of await Promise.all(received)) {
      const message = JSON.parse(data);
      assert.equal(message.name, "Ada");
      assert.equal(message.text, "Hello from " + port);
      assert.equal(message.port, port);
    }
  }

  const { socket } = clients[0];
  const closed = once(socket, "close");
  socket.send(JSON.stringify({ name: "Ada", text: "  " }));
  assert.equal((await closed)[0], 1008);
});
