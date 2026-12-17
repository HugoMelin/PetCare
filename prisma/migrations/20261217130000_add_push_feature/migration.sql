-- Preserve existing push behavior while allowing administrators to disable it.
-- Do not overwrite an existing administrator choice.
INSERT INTO `feature` (`key`, `name`, `description`, `enabled`, `updatedAt`)
VALUES ('push-notifications', 'Notifications push', 'Active les abonnements, les tests et les rappels push sur les appareils.', true, CURRENT_TIMESTAMP(3))
ON DUPLICATE KEY UPDATE `key` = `key`;
