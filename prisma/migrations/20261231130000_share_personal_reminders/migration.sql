CREATE TABLE `ReminderRecipient` (
    `reminderId` VARCHAR(191) NOT NULL,
    `userId` VARCHAR(191) NOT NULL,
    PRIMARY KEY (`reminderId`, `userId`),
    INDEX `ReminderRecipient_userId_idx` (`userId`),
    CONSTRAINT `ReminderRecipient_reminderId_fkey` FOREIGN KEY (`reminderId`) REFERENCES `Reminder` (`id`) ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT `ReminderRecipient_userId_fkey` FOREIGN KEY (`userId`) REFERENCES `user` (`id`) ON DELETE CASCADE ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

ALTER TABLE `ReminderDelivery` ADD COLUMN `userId` VARCHAR(191) NULL;
UPDATE `ReminderDelivery` d JOIN `Reminder` r ON r.id = d.reminderId SET d.userId = r.userId;
ALTER TABLE `ReminderDelivery`
    MODIFY `userId` VARCHAR(191) NOT NULL,
    ADD INDEX `ReminderDelivery_userId_idx` (`userId`),
    ADD CONSTRAINT `ReminderDelivery_userId_fkey` FOREIGN KEY (`userId`) REFERENCES `user` (`id`) ON DELETE CASCADE ON UPDATE CASCADE;
-- Keep a reminderId-leading index for the existing foreign key before dropping the old one.
CREATE UNIQUE INDEX `ReminderDelivery_recipient_slot_key` ON `ReminderDelivery` (`reminderId`, `revision`, `userId`, `noticeMinutes`, `channel`);
DROP INDEX `ReminderDelivery_reminderId_revision_noticeMinutes_channel_key` ON `ReminderDelivery`;
