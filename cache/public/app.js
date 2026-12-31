const loginForm = document.querySelector("#login-form");
const loginButton = document.querySelector("#login-button");
const logoutButton = document.querySelector("#logout-button");
const activeSession = document.querySelector("#active-session");
const message = document.querySelector("#message");
const history = document.querySelector("#history");
const countdown = document.querySelector("#countdown");
const lifetime = document.querySelector("#lifetime");

let session = null;

function showMessage(text, isError = false) {
  if (message.textContent !== text) message.textContent = text;
  message.classList.toggle("error", isError);
}

async function request(endpoint, options) {
  const response = await fetch(`/api/${endpoint}`, options);
  const data = await response.json();
  if (!response.ok) throw new Error(data.error);
  return data;
}

function formatTime(milliseconds) {
  return `${milliseconds.toFixed(3)} ms`;
}

function recordLookup(lookup) {
  const { postgres, redis } = lookup.timings;
  if (postgres !== null) {
    document.querySelector("#postgres-time").textContent = formatTime(postgres);
    document.querySelector("#postgres-note").textContent = "Most recent database read";
  }
  if (redis.status === "hit") {
    document.querySelector("#redis-time").textContent = formatTime(redis.milliseconds);
    document.querySelector("#redis-note").textContent = "Most recent cache hit";
  }

  const item = document.createElement("li");
  const result = document.createElement("strong");
  const detail = document.createElement("span");
  const redisTime = redis.milliseconds === null ? "" : ` (${formatTime(redis.milliseconds)})`;
  const postgresTime = postgres === null ? "skipped" : formatTime(postgres);
  result.textContent = lookup.source === "redis" ? "Redis hit" : "PostgreSQL read";
  detail.textContent = `Redis ${redis.status}${redisTime} · PostgreSQL ${postgresTime}`;
  item.append(result, detail);
  history.prepend(item);
  if (history.children.length > 6) history.lastElementChild.remove();
  document.querySelector("#empty-history").hidden = true;
}

function showSession(value) {
  session = value;
  loginForm.hidden = Boolean(value);
  activeSession.hidden = !value;
  document.querySelector("#signed-in-user").textContent = value ? `Signed in as ${value.user.name}` : "";
  document.querySelector("#token").textContent = value?.token || "";
  document.querySelector("#source").textContent = value ? (value.source === "redis" ? "Redis" : "PostgreSQL") : "";
  updateCountdown();
}

function updateCountdown() {
  if (!session) return;
  const remaining = Date.parse(session.expiresAt) - Date.now();
  if (remaining <= 0) {
    showSession(null);
    showMessage("Token expired. Sign in to get a new one.");
    return;
  }
  countdown.textContent = `${Math.ceil(remaining / 1000)} s`;
  lifetime.value = remaining;
}

loginForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  loginButton.disabled = true;
  showMessage("");
  try {
    const credentials = Object.fromEntries(new FormData(loginForm));
    const { session: value } = await request("login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(credentials),
    });
    recordLookup(value);
    showSession(value);
  } catch (error) {
    showMessage(error.message, true);
  } finally {
    loginButton.disabled = false;
  }
});

logoutButton.addEventListener("click", async () => {
  logoutButton.disabled = true;
  try {
    const cachedUntil = Date.parse(session.expiresAt);
    await request("logout", { method: "POST" });
    showSession(null);
    showMessage(cachedUntil > Date.now()
      ? "Signed out. Sign in again before the token expires to reuse it."
      : "Signed out. Sign in to get a new token.");
    document.querySelector("#name").focus();
  } catch (error) {
    showMessage(error.message, true);
  } finally {
    logoutButton.disabled = false;
  }
});

async function restoreSession() {
  try {
    const { session: value } = await request("session");
    if (value) recordLookup(value);
    showSession(value);
  } catch (error) {
    showMessage(error.message, true);
  } finally {
    loginButton.disabled = false;
  }
}

restoreSession();
setInterval(updateCountdown, 200);

const benchmarkButton = document.querySelector("#benchmark-button");
const benchmarkStatus = document.querySelector("#benchmark-status");
const benchmarkResults = document.querySelector("#benchmark-results");
const benchmarkRows = document.querySelector("#benchmark-rows");

function renderBenchmarkRow(result) {
  const row = document.createElement("tr");
  const size = document.createElement("th");
  size.scope = "row";
  size.textContent = result.bytes >= 1024 ** 2 ? `${result.bytes / 1024 ** 2} MiB` : `${result.bytes / 1024} KiB`;
  row.append(size);

  for (const milliseconds of [result.postgres.medianMs, result.redis.medianMs, result.postgres.p95Ms, result.redis.p95Ms]) {
    const cell = document.createElement("td");
    cell.textContent = formatTime(milliseconds);
    row.append(cell);
  }
  return row;
}

benchmarkButton.addEventListener("click", async () => {
  benchmarkButton.disabled = true;
  benchmarkResults.hidden = true;
  benchmarkStatus.classList.remove("error");
  benchmarkStatus.textContent = "Running payload reads…";
  try {
    const { readsPerStore, results } = await request("benchmark", { method: "POST" });
    benchmarkRows.replaceChildren(...results.map(renderBenchmarkRow));
    benchmarkResults.hidden = false;
    benchmarkStatus.textContent = `${readsPerStore} warm reads per store at each size. Times include transfer and decoding.`;
  } catch (error) {
    benchmarkStatus.textContent = error.message;
    benchmarkStatus.classList.add("error");
  } finally {
    benchmarkButton.disabled = false;
  }
});
