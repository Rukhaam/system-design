const mysql = require("mysql2/promise");

const shardPorts = [
  [3307, 3308],
  [3309, 3310],
  [3311, 3312],
];

function createShards() {
  const host = process.env.DB_HOST || "127.0.0.1";
  const options = {
    host,
    user: process.env.DB_USER || "root",
    password: process.env.DB_PASSWORD || "learning",
    database: "sharding_lab",
    allowPublicKeyRetrieval: host === "127.0.0.1" || host === "::1",
    connectionLimit: 5,
    connectTimeout: 3000,
  };

  const shards= shardPorts.map(([primaryPort, replicaPort], index) => ({
    number: index + 1,
    primary: { port: primaryPort, pool: mysql.createPool({ ...options, port: primaryPort }) },
    replica: { port: replicaPort, pool: mysql.createPool({ ...options, port: replicaPort }) },
  }));
  console.log(shards)
  return shards;
}

function shardIndex(id) {
  return Number((BigInt(id) - 1n) % BigInt(shardPorts.length));
}

module.exports = { createShards, shardIndex };
