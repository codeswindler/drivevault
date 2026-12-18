-- Local development only (runs once, when the MySQL data volume is first created).
-- The loan API owns the "drivevault" database (created by MYSQL_DATABASE). The
-- collections-notification-service owns "notifications"; Flyway creates its tables.
CREATE DATABASE IF NOT EXISTS notifications CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci;
GRANT ALL PRIVILEGES ON notifications.* TO 'drivevault'@'%';
FLUSH PRIVILEGES;
