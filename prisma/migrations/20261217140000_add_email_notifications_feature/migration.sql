-- Preserve existing medication e-mail reminders without overwriting an administrator choice.
INSERT INTO `feature` (`key`, `name`, `description`, `enabled`, `updatedAt`)
VALUES ('email-notifications', 'Notifications par e-mail', 'Active les rappels de médicaments par e-mail, indépendamment des notifications push.', true, CURRENT_TIMESTAMP(3))
ON DUPLICATE KEY UPDATE `key` = `key`;
