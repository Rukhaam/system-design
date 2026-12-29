const { createShards, shardIndex } = require("../shards");

const shards = createShards();

async function copyUser({ id, name }) {
  const target = shards[shardIndex(id)];
  try {
    await target.primary.pool.execute("INSERT INTO users (id, name) VALUES (?, ?)", [id, name]);
  } catch (error) {
    if (error.code !== "ER_DUP_ENTRY") throw error;
    const [[existing]] = await target.primary.pool.execute(
      "SELECT name FROM users WHERE id = CAST(? AS SIGNED)", [id],
    );
    if (existing?.name !== name) {
      throw new Error(`User ${id} has different data on shard ${target.number}. The original row was kept.`);
    }
  }
}

async function migrateUsers() {
  const source = await shards[0].primary.pool.getConnection();
  let moved = 0;
  try {
    for (;;) {
      await source.beginTransaction();
      try {
        const [users] = await source.execute(
          `SELECT CAST(id AS CHAR) AS id, name FROM users
           WHERE id > 0 AND MOD(id - 1, ?) <> 0
           ORDER BY id LIMIT 200 FOR UPDATE`,
          [shards.length],
        );
        for (const user of users) {
          await copyUser(user);
          await source.execute("DELETE FROM users WHERE id = CAST(? AS SIGNED)", [user.id]);
        }
        await source.commit();
        moved += users.length;
        if (users.length === 0) break;
      } catch (error) {
        await source.rollback();
        throw error;
      }
    }
  } finally {
    source.release();
  }
  console.log(`Moved ${moved} existing user(s) to their assigned shard.`);
}

migrateUsers()
  .catch((error) => {
    console.error(`User migration failed: ${error.message}`);
    process.exitCode = 1;
  })
  .finally(() => Promise.all(shards.flatMap(({ primary, replica }) => [primary.pool.end(), replica.pool.end()])));
