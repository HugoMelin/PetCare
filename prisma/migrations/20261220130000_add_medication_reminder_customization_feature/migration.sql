-- Preserve the existing behavior and any administrator choice.
INSERT INTO `feature` (`key`, `name`, `description`, `enabled`, `updatedAt`)
VALUES ('medication-reminder-customization', 'Personnalisation des alertes médicaments', 'Permet à chaque propriétaire de personnaliser ses alertes. Si désactivé, les rappels utilisent J−7 et les retards quotidiens ; les préférences sont conservées.', true, CURRENT_TIMESTAMP(3))
ON DUPLICATE KEY UPDATE `key` = `key`;
