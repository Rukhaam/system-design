const http = require("node:http");
const fs = require("node:fs/promises");
const { WebSocketServer, WebSocket } = require("ws");
const { AssignerProtocol } = require("kafkajs");
const { client, subscribe, topic, writerGroup, socketGroup } = require("./kafka");
const { routes } = require("./routes");
const db = require("./db");

const kafka = client("socket");
const admin = kafka.admin();
const latest = new Map();

const files = {
  "/": ["index.html", "text/html"],
  "/style.css": ["style.css", "text/css"],
  "/app.js": ["app.js", "text/javascript"],
  "/map.js": ["map.js", "text/javascript"],
};

const server = http.createServer(async (request, response) => {
  const path = request.url.split("?")[0];
  if (!Object.hasOwn(files, path)) return response.writeHead(404).end();
  const [file, type] = files[path];
  try {
    const body = await fs.readFile(__dirname + "/public/" + file);
    response.writeHead(200, { "Content-Type": type + "; charset=utf-8" });
    response.end(body);
  } catch {
    response.writeHead(500).end();
  }
});

const sockets = new WebSocketServer({
  server,
  path: "/live",
  maxPayload: 1024,
  verifyClient: ({ origin, req }) => !origin || origin === "http://" + req.headers.host,
});

function broadcast(data) {
  const json = JSON.stringify(data);
  for (const browser of sockets.clients) {
    if (browser.readyState !== WebSocket.OPEN) continue;
    if (browser.bufferedAmount > 1000000) browser.terminate();
    else browser.send(json);
  }
}

sockets.on("connection", (browser) => {
  browser.on("error", console.error);
  // New tabs get the current positions without creating more Kafka consumers.
  browser.send(JSON.stringify({ type: "snapshot", routes, events: [...latest.values()] }));
});

// This is the live path. No database query is needed to move a courier.
function relay(event) {
  latest.set(event.id, event);
  broadcast({ type: "location", event });
}

// The learning panel is separate. Ask Kafka who owns each partition now,
// and show actual PostgreSQL rows so the two groups can be compared.
async function inspectGroups() {
  const { groups } = await admin.describeGroups([writerGroup, socketGroup]);
  return groups.map((group) => ({
    name: group.groupId,
    state: group.state,
    members: group.members.map((member) => {
      const decoded = AssignerProtocol.MemberAssignment.decode(member.memberAssignment);
      return { name: member.clientId, partitions: decoded?.assignment[topic] || [] };
    }),
  }));
}

async function inspectLogs() {
  const result = await db.query(
    "SELECT * FROM locations ORDER BY recorded_at DESC, partition_id LIMIT 12",
  );
  return result.rows;
}

async function refreshPanel() {
  try {
    if (sockets.clients.size) {
      const [groups, logs] = await Promise.allSettled([inspectGroups(), inspectLogs()]);
      broadcast({ type: "panel", groups: groups.value, logs: logs.value });
      for (const result of [groups, logs]) {
        if (result.status === "rejected") console.error(result.reason);
      }
    }
  } finally {
    setTimeout(refreshPanel, 2000);
  }
}

async function start() {
  await admin.connect();
  await subscribe(kafka, socketGroup, relay);
  server.listen(3080, () => console.log("Tracker running on port 3080"));
  refreshPanel();
}

start().catch((error) => {
  console.error(error);
  process.exit(1);
});
