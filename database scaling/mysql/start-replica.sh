#!/bin/bash
# Runs separately, so an initialization error cannot stop the MySQL server.
set -euo pipefail
export MYSQL_PWD=learning
primary_host=${PRIMARY_HOST:-mysql-primary}
replica_host=${REPLICA_HOST:-mysql-replica}
primary() { mysql --get-server-public-key -h "$primary_host" -uroot "$@"; }
replica() { mysql --get-server-public-key -h "$replica_host" -uroot "$@"; }
primary <<'SQL'
CREATE DATABASE IF NOT EXISTS sharding_lab;
CREATE TABLE IF NOT EXISTS sharding_lab.users (id BIGINT PRIMARY KEY, name VARCHAR(100) NOT NULL);
SET SESSION sql_log_bin=0;
CREATE USER IF NOT EXISTS 'replicator'@'%' IDENTIFIED BY 'replicate-learning';
GRANT REPLICATION SLAVE ON *.* TO 'replicator'@'%';
SQL
# Persisted channels resume from their saved position. Never re-seed on restart.
configured=$(replica -Nse "SELECT COUNT(*) FROM performance_schema.replication_connection_configuration WHERE HOST <> ''")
if [ "$configured" = "0" ]; then
  echo "Seeding replica from a consistent primary snapshot..."
  mysqldump --get-server-public-key -h "$primary_host" -uroot --single-transaction --source-data=2 --set-gtid-purged=OFF --databases sharding_lab > /tmp/seed.sql
  coordinates=$(sed -n "s/^-- CHANGE REPLICATION SOURCE TO \(SOURCE_LOG_FILE='[[:alnum:]_.-]*', SOURCE_LOG_POS=[0-9][0-9]*\);$/\1/p" /tmp/seed.sql)
  if [ -z "$coordinates" ]; then
    echo "The primary snapshot did not include binary log coordinates." >&2
    exit 1
  fi
  replica -e "SET GLOBAL super_read_only=OFF;"
  replica < /tmp/seed.sql
  # Setting SOURCE_HOST resets the position unless both coordinates are supplied.
  replica -e "CHANGE REPLICATION SOURCE TO SOURCE_HOST='$primary_host', SOURCE_USER='replicator', SOURCE_PASSWORD='replicate-learning', SOURCE_AUTO_POSITION=0, GET_SOURCE_PUBLIC_KEY=1, $coordinates;"
fi
# Apply protection after first-time initialization, and on subsequent restarts.
replica -e "SET GLOBAL super_read_only=ON; START REPLICA;"
for attempt in $(seq 1 60); do
  status=$(replica -e "SHOW REPLICA STATUS\G")
  if echo "$status" | grep -q 'Replica_IO_Running: Yes' && echo "$status" | grep -q 'Replica_SQL_Running: Yes'; then
    echo "Asynchronous replication is running."
    exit 0
  fi
  sleep 2
done
echo "Replication did not become ready:" >&2
replica -e "SHOW REPLICA STATUS\G" >&2
exit 1
