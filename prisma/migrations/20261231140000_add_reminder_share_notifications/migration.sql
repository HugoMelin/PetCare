-- Existing shares must not send a new invitation when this migration is deployed.
ALTER TABLE `ReminderRecipient`
    ADD COLUMN `notificationStatus` VARCHAR(20) NOT NULL DEFAULT 'skipped',
    ADD COLUMN `notificationChannel` VARCHAR(10) NULL,
    ADD COLUMN `notificationError` VARCHAR(500) NULL,
    ADD COLUMN `notificationUpdatedAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3);
ALTER TABLE `ReminderRecipient` ALTER COLUMN `notificationStatus` SET DEFAULT 'pending';
CREATE INDEX `ReminderRecipient_notificationStatus_notificationUpdatedAt_idx`
    ON `ReminderRecipient` (`notificationStatus`, `notificationUpdatedAt`);
