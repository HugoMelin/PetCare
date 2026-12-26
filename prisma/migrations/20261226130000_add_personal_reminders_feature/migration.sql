-- Preserve the existing behavior and any administrator choice.
INSERT INTO `feature` (`key`, `name`, `description`, `enabled`, `updatedAt`)
VALUES ('personal-reminders', 'Rappels personnels', 'Active la page Rappels, ses API et les envois programmés. La désactivation conserve les rappels et suspend la file d’envoi.', true, CURRENT_TIMESTAMP(3))
ON DUPLICATE KEY UPDATE `key` = `key`;
