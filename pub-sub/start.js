/*
 * Algorithm
 * 1. Validate the list of local ports before starting any servers.
 * 2. Fork one independent Node process per port with the same Redis settings.
 * 3. Stop the whole group on Ctrl+C or if any server exits unexpectedly.
 */
import { fork } from "node:child_process";

const ports = (process.env.PORTS ?? "3001,3002,3003").split(",").map(Number);
if (ports.some(p => !Number.isInteger(p) || p < 1 || p > 65535)
    || new Set(ports).size !== ports.length) {
  throw new Error("PORTS must contain unique comma-separated ports from 1 to 65535");
}

const children = ports.map(port => fork(new URL("./server.js", import.meta.url), [port]));
let stopping = false;

function stop(code) {
  if (stopping) return;
  stopping = true;
  process.exitCode = code;
  for (const child of children) {
    if (child.exitCode === null && !child.killed) child.kill();
  }
}

for (const child of children) {
  child.on("error", error => {
    console.error(error.message);
    stop(1);
  });
  child.on("exit", () => stop(1));
}
process.on("SIGINT", () => stop(0));
process.on("SIGTERM", () => stop(0));
