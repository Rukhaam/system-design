const $ = (selector) => document.querySelector(selector);
let active = null;
async function refresh() {
  try {
    const data = await (await fetch("/api/shards")).json();
    const groups = new Map();
    for (const database of data) {
      const { shard, role, port, online, count } = database;
      if (!groups.has(shard)) {
        const group = document.createElement("section");
        group.className = "shard-group";
        const title = document.createElement("h3");
        title.textContent = `Shard ${shard}`;
        group.append(title);
        groups.set(shard, group);
      }
      const card = document.createElement("div");
      card.className = `shard ${active?.shard === shard && active.role === role ? "active" : ""}`;
      card.innerHTML = `<div class="shard-top"><h4>${role}</h4><span class="dot ${online ? "" : "off"}"></span></div><p>Port ${port} / ${online ? "Online" : "Offline"}</p><strong>${count ?? "&mdash;"}</strong><p>stored users</p>`;
      groups.get(shard).append(card);
    }
    $("#shards").replaceChildren(...groups.values());
  } catch {
    $("#shards").textContent = "API unavailable. Start the server and refresh.";
  }
}
async function request(write) {
  const id = $("#id").value;
  const name = $("#name").value;
  if (!$("#id").reportValidity()) return;
  if (write && !name.trim()) {
    $("#name").setCustomValidity("Enter a name to save.");
    $("#name").reportValidity();
    $("#name").setCustomValidity("");
    return;
  }
  const trace = $("#trace");
  trace.className = "trace";
  trace.textContent = "Sending request…";
  const readPath = `/api/users/${encodeURIComponent(id)}${$("#strong").checked ? "?consistency=strong" : ""}`;
  try {
    const response = await fetch(
      write ? "/api/users" : readPath,
      write
        ? {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ id, name }),
          }
        : {},
    );
    const data = await response.json();
    active = data.role ? { shard: data.shard, role: data.role } : null;
    trace.replaceChildren();
    const route = active ? `Shard ${active.shard} ${active.role}` : "Routing unavailable";
    for (const line of [
      write ? "POST /api/users" : `GET ${readPath}`,
      data.fallback === "replica_miss" && `Shard ${data.shard} replica did not have this user.`,
      data.fallback === "replica_unavailable" && `Shard ${data.shard} replica was unavailable.`,
      active ? `API → ${route} (${write ? "write" : "read"})` : route,
      data.error || `${data.operation} → ${data.name} (ID ${data.id})`,
    ].filter(Boolean)) {
      const item = document.createElement("div");
      item.textContent = line;
      trace.append(item);
    }
    await refresh();
  } catch {
    trace.textContent = "Could not reach the API server.";
  }
  
}
$("#form").addEventListener("submit", (e) => {
  e.preventDefault();
  request(true);
});
$("#read").addEventListener("click", () => request(false));
$("#refresh").addEventListener("click", refresh);
refresh();
