SET SESSION sql_log_bin = 0;
CREATE USER IF NOT EXISTS 'root'@'localhost' IDENTIFIED BY 'learning';
ALTER USER 'root'@'localhost' IDENTIFIED WITH caching_sha2_password BY 'learning' ACCOUNT UNLOCK;
GRANT ALL PRIVILEGES ON *.* TO 'root'@'localhost' WITH GRANT OPTION;
