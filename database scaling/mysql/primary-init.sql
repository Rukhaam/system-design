CREATE USER IF NOT EXISTS 'replicator'@'%' IDENTIFIED BY 'replicate-learning';
GRANT REPLICATION SLAVE ON *.* TO 'replicator'@'%';
