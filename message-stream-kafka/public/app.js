import { drawMap } from "./map.js";

const $ = (selector) => document.querySelector(selector);
const paths = {
  book: "M12 6Q7 3 2 5V20Q7 18 12 21Q17 18 22 20V5Q17 3 12 6V21",
  pause: "M8 5V19M16 5V19",
  play: "M6 4L20 12L6 20Z",
  pin: "M12 22Q4 14 4 9A8 8 0 1 1 20 9Q20 14 12 22ZM15 9A3 3 0 1 1 9 9A3 3 0 1 1 15 9",
  plus: "M5 12H19M12 5V19",
  minus: "M5 12H19",
  close: "M5 5L19 19M19 5L5 19",
  focus: "M12 2V6M12 18V22M2 12H6M18 12H22M19 12A7 7 0 1 1 5 12A7 7 0 1 1 19 12",
  layers: "M12 2L22 7L12 12L2 7ZM2 12L12 17L22 12M2 17L12 22L22 17",
  box: "M12 2L22 7V17L12 22L2 17V7ZM2 7L12 12L22 7M12 12V22M7 4.5L17 9.5V14",
  db: "M3 6C3 1 21 1 21 6S3 11 3 6V18C3 23 21 23 21 18V6M3 12C3 17 21 17 21 12",
  signal:
    "M8 8Q4 12 8 16M16 8Q20 12 16 16M5 5Q-2 12 5 19M19 5Q26 12 19 19M14 12A2 2 0 1 1 10 12A2 2 0 1 1 14 12",
};
function icon(name, size = 17) {
  return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${name === "pause" ? 3 : 1.8}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${paths[name]}"/></svg>`;
}
document.querySelectorAll("[data-icon]").forEach((el) => (el.innerHTML = icon(el.dataset.icon)));

let routes = [],
  active,
  online = false,
  lastEvent = 0;
const latest = { events: new Map(), panel: {} };
let frozen;
const view = () => frozen || latest;

function buildList() {
  $("#count").textContent = routes.length;
  $("#deliveries").innerHTML = routes
    .map(
      (route) => `
    <button class="delivery" id="${route.id}" style="--c:${route.color}">
      <span class="symbol">${icon("box", 24)}</span>
      <span><b>${route.id}</b><small>${route.destination}</small></span>
      <span class="eta"></span><span class="track"><span></span></span>
    </button>`,
    )
    .join("");
  for (const route of routes) {
    $("#" + route.id).onclick = () => {
      active = route;
      render();
    };
  }
}

function pill(partition) {
  const route = routes.find((r) => r.partition === partition);
  return `<span class="pill ${route === active ? "active" : ""}" style="--c:${route.color}" title="${route.id}">P${partition}</span>`;
}

function renderPanel() {
  $("#partitions").innerHTML = routes.map((r) => pill(r.partition)).join("");
  const { groups, logs } = view().panel;
  if (!groups) $("#members").textContent = "Waiting for Kafka assignments…";
  else
    $("#members").innerHTML = groups
      .map((group) => {
        const writers = group.name === "delivery-logs";
        const members = group.members.sort((a, b) => a.name.localeCompare(b.name));
        return `<div class="group">
      <div class="groupIcon">${icon(writers ? "db" : "signal", 22)}</div>
      <div><h3>${group.name}</h3><small>${writers ? "PostgreSQL" : "WebSocket"} · ${members.length} consumer${members.length === 1 ? "" : "s"}</small></div>
      <div class="workers">${
        group.state !== "Stable"
          ? group.state
          : members
              .map(
                (m) =>
                  `<div class="worker"><span>${m.name.replace(/[^a-zA-Z0-9._-]/g, "")}</span>${m.partitions.sort().map(pill).join("")}</div>`,
              )
              .join("")
      }</div>
    </div>`;
      })
      .join("");

  const tbody = $("tbody");
  tbody.replaceChildren();
  for (const row of logs || []) {
    const tr = tbody.insertRow();
    for (const value of [
      new Date(row.recorded_at).toLocaleTimeString(),
      row.delivery_id,
      "P" + row.partition_id,
      row.kafka_offset,
      row.latitude + ", " + row.longitude,
      row.writer,
    ]) {
      tr.insertCell().textContent = value;
    }
  }
  if (!logs?.length) tbody.insertRow().insertCell().textContent = "Waiting for database logs…";
}

function renderMap() {
  const events = view().events;
  for (const route of routes) {
    const event = events.get(route.id);
    const item = $("#" + route.id);
    item.setAttribute("aria-pressed", route === active);
    item.querySelector(".eta").textContent = event
      ? Math.ceil(event.secondsLeft / 60) + " min"
      : "—";
    item.querySelector(".track span").style.width = (event?.progress || 0) * 100 + "%";
  }
  const event = events.get(active.id);
  $(".caption").style.setProperty("--c", active.color);
  $("#current").textContent = active.id;
  $("#offset").textContent = event
    ? "P" + event.partition + " · Offset " + event.offset
    : "Waiting";
  $("#remaining").textContent = event
    ? (event.metersLeft / 1000).toFixed(1) + " km left"
    : "Locating…";
  drawMap(routes, events, active);
}

function render() {
  if (!active) return;
  renderMap();
  renderPanel();
}

function status() {
  const live = online && Date.now() - lastEvent < 7000;
  $("#status").textContent = frozen ? "Paused" : live ? "Live" : online ? "Waiting" : "Connecting";
  $("#status").classList.toggle("live", live && !frozen);
}
setInterval(status, 1000);

function connect() {
  const ws = new WebSocket("ws://" + location.host + "/live");
  ws.onopen = () => {
    online = true;
    status();
  };
  ws.onclose = () => {
    online = false;
    status();
    setTimeout(connect, 1500);
  };
  ws.onmessage = ({ data }) => {
    const message = JSON.parse(data);
    if (message.type === "snapshot") {
      routes = message.routes;
      active = routes.find((r) => r.id === active?.id) || routes[0];
      for (const event of message.events) latest.events.set(event.id, event);
      if (message.events.length) lastEvent = Date.now();
      buildList();
      render();
    } else if (message.type === "location") {
      latest.events.set(message.event.id, message.event);
      lastEvent = Date.now();
      if (!frozen) renderMap();
    } else if (message.type === "panel") {
      latest.panel = message;
      if (!frozen) renderPanel();
    }
    status();
  };
}
connect();

$("#pause").onclick = () => {
  frozen = frozen ? null : structuredClone(latest);
  $("#pause").innerHTML = frozen ? icon("play") + "Resume view" : icon("pause") + "Pause view";
  status();
  render();
};
$("#guide").onclick = () => $("dialog").showModal();
$("#close").onclick = () => $("dialog").close();
for (const id of ["groups", "logs"]) {
  $("#" + id + "Tab").onclick = () => {
    for (const target of ["groups", "logs"]) {
      $("#" + target).hidden = id !== target;
      $("#" + target + "Tab").setAttribute("aria-pressed", id === target);
    }
  };
}
