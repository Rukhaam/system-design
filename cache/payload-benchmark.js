const { randomBytes, randomUUID } = require("node:crypto");
const { performance } = require("node:perf_hooks");
const { promisify } = require("node:util");

const payloadSizes = [64 * 1024, 1024 ** 2, 4 * 1024 ** 2, 8 * 1024 ** 2];
const readsPerStore = 20;
const makeRandomBytes = promisify(randomBytes);

async function timeRead(read, bytes) {
  const startedAt = performance.now();
  const payload = await read();
  const milliseconds = performance.now() - startedAt;
  if (payload?.length !== bytes) throw new Error("Benchmark payload is missing or has the wrong size.");
  return milliseconds;
}

function summarize(samples) {
  const sorted = [...samples].sort((a, b) => a - b);
  const middle = sorted.length / 2;
  return {
    medianMs: (sorted[middle - 1] + sorted[middle]) / 2,
    p95Ms: sorted[Math.ceil(sorted.length * 0.95) - 1],
  };
}

async function benchmarkSize(database, cache, bytes) {
  const readPostgres = async () => {
    const result = await database.query({
      name: "fetch-benchmark-payload",
      text: "SELECT payload FROM benchmark_payloads WHERE payload_bytes = $1",
      values: [bytes],
    });
    return result.rows[0]?.payload;
  };

  let payload = await readPostgres();
  if (!payload) {
    const fixture = (await makeRandomBytes(bytes * 3 / 4)).toString("base64");
    await database.query(`
      INSERT INTO benchmark_payloads (payload_bytes, payload) VALUES ($1, $2)
      ON CONFLICT (payload_bytes) DO NOTHING
    `, [bytes, fixture]);
    payload = await readPostgres();
  }

  const key = `cache-lab:benchmark:${randomUUID()}`;
  const readRedis = () => cache.get(key);
  await cache.set(key, payload, { expiration: { type: "EX", value: 120 } });
  if (Buffer.byteLength(payload, "utf8") !== bytes || await readRedis() !== payload) {
    throw new Error("Benchmark stores returned different payloads.");
  }

  const postgresSamples = [];
  const redisSamples = [];

  // Alternate which store goes first so both are measured throughout each run.
  for (let read = 0; read < readsPerStore; read++) {
    if (read % 2 === 0) {
      postgresSamples.push(await timeRead(readPostgres, bytes));
      redisSamples.push(await timeRead(readRedis, bytes));
    } else {
      redisSamples.push(await timeRead(readRedis, bytes));
      postgresSamples.push(await timeRead(readPostgres, bytes));
    }
  }
  await cache.del(key);

  return { bytes, postgres: summarize(postgresSamples), redis: summarize(redisSamples) };
}

async function runPayloadBenchmark(postgres, redis) {
  const cache = redis.duplicate({
    socket: { connectTimeout: 1_000, socketTimeout: 5_000, reconnectStrategy: false },
  });
  cache.on("error", () => {});

  const database = await postgres.connect();
  try {
    await cache.connect();
    const results = [];
    for (const bytes of payloadSizes) {
      results.push(await benchmarkSize(database, cache, bytes));
    }
    return { readsPerStore, results };
  } finally {
    database.release();
    if (cache.isOpen) cache.destroy();
  }
}

module.exports = { runPayloadBenchmark };
