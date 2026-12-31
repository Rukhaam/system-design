const express = require("express");
const { Pool } = require("pg");
const { createClient } = require("redis");
const { randomBytes, randomUUID, scrypt, timingSafeEqual } = require("node:crypto");
const { performance } = require("node:perf_hooks");
const { promisify } = require("node:util");
const path = require("node:path");
const { runPayloadBenchmark } = require("./payload-benchmark");

const demoUser = { name: "demo", password: "cache-demo" };
const cacheRefillDelayMs = 30_000;
const redisTimeoutMs = 50;
const redisTimeout = Symbol("Redis timeout");
const sessionCookie = "cache_session";
const cookieOptions = { httpOnly: true, sameSite: "strict", path: "/api" };
const sessions = new Map();
const deriveKey = promisify(scrypt);
let benchmarkRunning = false;

const postgres = new Pool({
  connectionString: process.env.DATABASE_URL || "postgres://cache_lab:cache_lab@127.0.0.1:5433/cache_lab",
  connectionTimeoutMillis: 3000,
});
postgres.on("error", (error) => console.error("PostgreSQL connection error:", error.message));

const redis = createClient({
  url: process.env.REDIS_URL || "redis://127.0.0.1:6380",
  disableOfflineQueue: true,
  commandsQueueMaxLength: 128,
});
redis.on("error", () => {
  // A cache outage is reported in the lookup results while PostgreSQL serves the token.
});

const app = express();
app.use("/api", (req, res, next) => {
  res.set("Cache-Control", "no-store");
  next();
});
app.use(express.json({ limit: "4kb" }));
app.use(express.static(path.join(__dirname, "public")));

async function initializeDatabase() {
  await postgres.query(`
    CREATE TABLE IF NOT EXISTS users (
      id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
      name text UNIQUE NOT NULL,
      password_hash text NOT NULL,
      token uuid,
      token_expires_at timestamptz
    )
  `);
  await postgres.query("ALTER TABLE users ADD COLUMN IF NOT EXISTS token_cache_after timestamptz");
  await postgres.query(`
    CREATE TABLE IF NOT EXISTS benchmark_payloads (
      payload_bytes integer PRIMARY KEY,
      payload text NOT NULL
    )
  `);

  const salt = randomBytes(16).toString("hex");
  const hash = await deriveKey(demoUser.password, salt, 64);
  await postgres.query(`
    INSERT INTO users (name, password_hash) VALUES ($1, $2)
    ON CONFLICT (name) DO NOTHING
  `, [demoUser.name, `${salt}:${hash.toString("hex")}`]);
}

async function readCachedToken(key) {
  if (!redis.isReady) return { status: "unavailable", milliseconds: null };

  const startedAt = performance.now();
  let timer;
  try {
    const timeout = new Promise((resolve) => {
      timer = setTimeout(resolve, redisTimeoutMs, redisTimeout);
    });
    const stored = await Promise.race([redis.get(key), timeout]);
    const milliseconds = performance.now() - startedAt;
    if (stored === redisTimeout) return { status: "timeout", milliseconds };

    const value = stored ? JSON.parse(stored) : null;
    if (value && Date.parse(value.expiresAt) > Date.now()) {
      return { status: "hit", milliseconds, value };
    }
    return { status: "miss", milliseconds };
  } catch {
    return { status: "unavailable", milliseconds: performance.now() - startedAt };
  } finally {
    clearTimeout(timer);
  }
}

async function readDatabaseToken(userId) {
  const startedAt = performance.now();
  const result = await postgres.query(`
    SELECT token, token_expires_at AS "expiresAt", token_cache_after AS "cacheAfter"
    FROM users
    WHERE id = $1 AND token_expires_at > clock_timestamp()
  `, [userId]);
  return { milliseconds: performance.now() - startedAt, value: result.rows[0] };
}

async function getToken(userId) {
  const key = `cache-lab:token:${userId}`;
  const cached = await readCachedToken(key);
  const timings = {
    redis: { status: cached.status, milliseconds: cached.milliseconds },
    postgres: null,
  };
  if (cached.status === "hit") {
    return { ...cached.value, source: "redis", timings };
  }

  let database = await readDatabaseToken(userId);
  if (!database.value) {
    await postgres.query(`
      UPDATE users
      SET token = $2,
          token_expires_at = clock_timestamp() + interval '60 seconds',
          token_cache_after = token_expires_at + $3 * interval '1 millisecond'
      WHERE id = $1 AND (token_expires_at IS NULL OR token_expires_at <= clock_timestamp())
    `, [userId, randomUUID(), cacheRefillDelayMs]);
    database = await readDatabaseToken(userId);
  }

  const { token, expiresAt, cacheAfter } = database.value;
  const value = { token, expiresAt: expiresAt.toISOString() };
  if (cached.status === "miss" && redis.isReady && (!cacheAfter || cacheAfter.getTime() <= Date.now())) {
    redis.set(key, JSON.stringify(value), {
      expiration: { type: "PXAT", value: expiresAt.getTime() },
      condition: "NX",
    }).catch((error) => console.error("Unable to cache token:", error.message));
  }

  return {
    ...value,
    source: "postgres",
    timings: { ...timings, postgres: database.milliseconds },
  };
}

function sessionId(req) {
  const cookie = req.headers.cookie?.split(";").find((part) => part.trimStart().startsWith(`${sessionCookie}=`));
  return cookie?.trim().slice(sessionCookie.length + 1);
}

function endSession(id) {
  const session = sessions.get(id);
  if (session) clearTimeout(session.timer);
  sessions.delete(id);
}

app.post("/api/login", async (req, res, next) => {
  const { name, password } = req.body || {};
  if (typeof name !== "string" || typeof password !== "string" || !name.trim() || !password) {
    return res.status(400).json({ error: "Enter a name and password." });
  }

  try {
    const result = await postgres.query("SELECT id, name, password_hash FROM users WHERE name = $1", [name.trim()]);
    const user = result.rows[0];
    if (!user) return res.status(401).json({ error: "Invalid name or password." });

    const [salt, hash] = user.password_hash.split(":");
    const suppliedHash = await deriveKey(password, salt, 64);
    if (!timingSafeEqual(suppliedHash, Buffer.from(hash, "hex"))) {
      return res.status(401).json({ error: "Invalid name or password." });
    }

    const token = await getToken(user.id);
    const lifetime = Date.parse(token.expiresAt) - Date.now();
    if (lifetime <= 0) return res.status(409).json({ error: "The token just expired. Sign in again." });

    endSession(sessionId(req));
    const id = randomUUID();
    const session = { user: { id: user.id, name: user.name }, ...token };
    const timer = setTimeout(() => endSession(id), lifetime).unref();
    sessions.set(id, { session, timer });
    const cookieLifetime = Math.ceil(lifetime / 1000) * 1000;
    res.cookie(sessionCookie, id, { ...cookieOptions, maxAge: cookieLifetime }).json({ session });
  } catch (error) {
    next(error);
  }
});

app.get("/api/session", (req, res) => {
  const session = sessions.get(sessionId(req))?.session;
  res.json({ session: session && Date.parse(session.expiresAt) > Date.now() ? session : null });
});

app.post("/api/logout", (req, res) => {
  endSession(sessionId(req));
  res.clearCookie(sessionCookie, cookieOptions).json({ session: null });
});

app.post("/api/benchmark", async (req, res) => {
  if (benchmarkRunning) return res.status(409).json({ error: "A benchmark is already running. Try again shortly." });
  benchmarkRunning = true;
  try {
    res.json(await runPayloadBenchmark(postgres, redis));
  } catch (error) {
    console.error("Payload benchmark failed:", error.message);
    res.status(503).json({ error: "Benchmark failed. Check that PostgreSQL and Redis are running." });
  } finally {
    benchmarkRunning = false;
  }
});

app.use((error, req, res, next) => {
  if (error.status === 400 || error.status === 413) {
    return res.status(error.status).json({ error: "Invalid login request." });
  }
  console.error(error);
  res.status(500).json({ error: "Request failed. Check the server and PostgreSQL connection." });
});

async function start() {
  await initializeDatabase();
  redis.connect().catch((error) => console.error("Redis connection failed:", error.message));
  const port = Number(process.env.PORT || 3001);
  app.listen(port, "127.0.0.1", () => console.log(`Cache lab running at http://127.0.0.1:${port}`));
}

start().catch((error) => {
  console.error("Could not start the cache lab:", error.message);
  process.exitCode = 1;
});
