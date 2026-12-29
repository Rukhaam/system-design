const express = require("express");
const path = require("path");
const { createShards, shardIndex } = require("./shards");
const app = express();
const shards = createShards();
const databases = shards.flatMap(({ number, primary, replica }) => [
  { shard: number, role: "Primary", ...primary },
  { shard: number, role: "Replica", ...replica },
]);
app.use(express.json());
app.use(express.static(path.join(__dirname, "public")));

function parseId(value) {
  const text = String(value ?? "");
  if (!/^[1-9]\d*$/.test(text) || !Number.isSafeInteger(Number(text)))
    return null;
  return Number(text);
}

app.get("/api/shards", async (_req, res) => {
  const status = await Promise.all(
    databases.map(async ({ shard, role, port, pool }) => {
      try {
        const [rows] = await pool.query("SELECT COUNT(*) AS count FROM users");
        return { shard, role, port, online: true, count: rows[0].count };
      } catch {
        return { shard, role, port, online: false, count: null };
      }
    }),
  );
  res.json(status);
});
app.post("/api/users", async (req, res) => {
  const { id: submittedId, name: submittedName } = req.body ?? {};
  const id = parseId(submittedId);
  const name = typeof submittedName === "string" ? submittedName.trim() : "";
  if (id === null || !name || name.length > 100)
    return res
      .status(400)
      .json({
        error: "Use a positive safe integer ID and a name of 1 to 100 characters.",
      });
  const { number: shard, primary } = shards[shardIndex(id)];
  const route = { id, shard, role: "Primary" };
  try {
    await primary.pool.execute(
      "INSERT INTO users (id, name) VALUES (?, ?)",
      [id, name],
    );
    res.status(201).json({ ...route, name, operation: "INSERT" });
  } catch (err) {
    if (err.code === "ER_DUP_ENTRY")
      return res
        .status(409)
        .json({ error: "That ID already exists.", ...route });
    res.status(503).json({ error: "Primary database is unavailable.", ...route });
  }
});
app.get("/api/users/:id", async (req, res) => {
  const id = parseId(req.params.id);
  if (id === null)
    return res
      .status(400)
      .json({ error: "ID must be a positive safe integer." });
  res.set("Cache-Control", "no-store");
  const { number: shard, primary, replica } = shards[shardIndex(id)];
  const query = "SELECT name FROM users WHERE id = ?";
  let fallback;

  if (req.query.consistency !== "strong") {
    try {
      const [[user]] = await replica.pool.execute(query, [id]);
      if (user) {
        return res.json({ id, shard, role: "Replica", name: user.name, operation: "SELECT" });
      }
      fallback = "replica_miss";
    } catch {
      fallback = "replica_unavailable";
    }
  }

  const route = { id, shard, role: "Primary", ...(fallback && { fallback }) };
  try {
    const [[user]] = await primary.pool.execute(query, [id]);
    if (!user) return res.status(404).json({ error: "User not found.", ...route });
    res.json({ ...route, name: user.name, operation: "SELECT" });
  } catch {
    res.status(503).json({ error: "Primary database is unavailable.", ...route });
  }
});

const port = process.env.PORT || 3000;
app.listen(port, () => console.log(`Open http://localhost:${port}`));
