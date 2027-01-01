const { Pool } = require("pg");

// This database is reachable only on the Compose network.
module.exports = new Pool({ connectionString: "postgres://relay:local-demo@db/relay" });
