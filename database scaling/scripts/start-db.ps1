param([switch]$RecoverReplicaRoot)

$ErrorActionPreference = 'Stop'
Set-Location (Split-Path $PSScriptRoot -Parent)
$databases = @('mysql-primary', 'mysql-replica', 'mysql-primary-2', 'mysql-replica-2', 'mysql-primary-3', 'mysql-replica-3')
$setupJobs = @('replication-setup', 'replication-setup-2', 'replication-setup-3')
& docker compose stop @setupJobs
if ($LASTEXITCODE -ne 0) { throw 'Could not stop the previous setup job.' }

if ($RecoverReplicaRoot) {
    Write-Host 'Restoring the replica local root account to the lab password...'
    & docker compose -f compose.yaml -f compose.replica-recovery.yaml up -d --no-deps --wait --wait-timeout 90 mysql-replica
    if ($LASTEXITCODE -ne 0) {
        & docker compose logs --tail 50 mysql-replica
        & docker compose up -d --no-deps mysql-replica
        throw 'Replica root recovery failed. See the recovery container logs above.'
    }
}

& docker compose up -d --wait --wait-timeout 180 @databases
if ($LASTEXITCODE -ne 0) {
    & docker compose logs --tail 30 @databases
    throw 'MySQL did not open its TCP listener. See the container logs above.'
}

# MYSQL_ROOT_HOST does not update users in existing volumes. Local socket
# authentication lets us grant access without requiring remote access first.
$sql = @"
SET @previous_super_read_only = @@GLOBAL.super_read_only;
SET GLOBAL super_read_only = OFF;
SET SESSION sql_log_bin = 0;
CREATE USER IF NOT EXISTS 'root'@'%' IDENTIFIED BY 'learning';
GRANT ALL PRIVILEGES ON *.* TO 'root'@'%' WITH GRANT OPTION;
SET GLOBAL super_read_only = @previous_super_read_only;
SELECT CONCAT(User, '@', Host) FROM mysql.user WHERE User = 'root' AND Host = '%';
"@
foreach ($service in $databases) {
    Write-Host "Configuring local lab access on $service..."
    $account = & docker compose exec -T $service mysql --protocol=SOCKET -uroot -plearning --batch --skip-column-names --execute $sql
    if ($LASTEXITCODE -ne 0 -or $account -notcontains 'root@%') {
        throw "Could not verify the root grant on $service through the local socket. See the MySQL error above."
    }
    & docker compose exec -T $service mysql --protocol=TCP --get-server-public-key --host $service -uroot -plearning --execute 'SELECT 1'
    if ($LASTEXITCODE -ne 0) { throw "The root grant exists, but $service still rejects TCP access. See the MySQL error above." }
}
foreach ($job in $setupJobs) {
    Write-Host "Starting $job..."
    & docker compose run --rm --no-deps $job
    if ($LASTEXITCODE -ne 0) { throw "Setup failed for $job. See the MySQL error printed above." }
}

& node scripts/migrate-users.js
if ($LASTEXITCODE -ne 0) { throw 'The shard migration did not finish. See the error printed above.' }
Write-Host 'Databases are ready. Run npm.cmd start.'
