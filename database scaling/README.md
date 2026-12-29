# MySQL sharding and asynchronous replication lab

The API routes positive user IDs with `1 + ((id - 1) % 3)`. Each shard has a primary for writes and a replica that receives changes asynchronously.

| Shard | Example IDs | Primary port | Replica port |
| --- | --- | --- | --- |
| 1 | 1, 4, 7 | 3307 | 3308 |
| 2 | 2, 5, 8 | 3309 | 3310 |
| 3 | 3, 6, 9 | 3311 | 3312 |

`POST /api/users` writes to the assigned primary. `GET /api/users/:id` reads from that shard’s replica first. When the replica is unavailable or has no matching row, the same request falls back to that shard’s primary. A `404` means the primary confirmed the user was absent. The response identifies the shard, the server that answered, and any reason for falling back.

Use `GET /api/users/:id?consistency=strong` or the **Read directly from the primary** checkbox when you need the latest value. A successful replica read can still return older data under asynchronous replication.

## Start or upgrade

Run from this folder or its `system-design-01` parent in PowerShell with Docker Desktop running. Stop any running copy of the app before upgrading from the single-pair layout, so it cannot write to the old layout during migration.

```powershell
npm.cmd run db:up
npm.cmd start
```

`db:up` starts all six databases, verifies lab account access, and configures one replication channel per pair. It uses the existing primary and replica volumes for shard 1. The migration copies existing users on shard 1 to their assigned shard, verifies a matching row on retry, then removes the source row. It can be rerun after an interruption. Rows in older, disconnected shard volumes require a separate import.

Open http://localhost:3000. The status panel shows each pair, and the request trace shows when a read falls back to the primary.

## Repair shard 1 access

If `db:up` reports `ERROR 1045` for `root@localhost` on `mysql-replica`, restore that replica’s local root account to the password in `compose.yaml`:

```powershell
npm.cmd run db:recover-replica
```

The command starts the first replica with TCP and replication disabled, updates the local account on the existing volume, then restores normal startup and runs `db:up`.

## Inspect replication

```powershell
docker compose ps -a
docker compose exec mysql-replica mysql -uroot -plearning -e "SHOW REPLICA STATUS\G"
docker compose exec mysql-replica-2 mysql -uroot -plearning -e "SHOW REPLICA STATUS\G"
docker compose exec mysql-replica-3 mysql -uroot -plearning -e "SHOW REPLICA STATUS\G"
```

Both `Replica_IO_Running` and `Replica_SQL_Running` should say `Yes` for each replica. The setup jobs seed new replicas from consistent snapshots and resume existing channels from their saved positions.

For a stale Docker network, run `docker compose down --remove-orphans` followed by `npm.cmd run db:up`. This recreates the network and preserves the database volumes.
