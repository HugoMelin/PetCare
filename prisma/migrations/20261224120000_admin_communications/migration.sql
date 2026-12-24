ALTER TABLE `user` ADD COLUMN `wantsCommunicationEmails` BOOLEAN NOT NULL DEFAULT false;
CREATE TABLE `AdminCommunication` (
 `id` VARCHAR(191) NOT NULL, `requestId` VARCHAR(64) NOT NULL,
 `createdById` VARCHAR(191) NOT NULL, `title` VARCHAR(100) NOT NULL,
 `body` TEXT NOT NULL, `audience` VARCHAR(191) NOT NULL,
 `userIds` JSON NOT NULL, `channels` JSON NOT NULL, `scheduledAt` DATETIME(3) NULL,
 `status` VARCHAR(191) NOT NULL DEFAULT 'draft', `recipientCount` INTEGER NOT NULL DEFAULT 0,
 `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
 PRIMARY KEY (`id`), UNIQUE INDEX `AdminCommunication_requestId_key` (`requestId`),
 INDEX `AdminCommunication_status_scheduledAt_idx` (`status`, `scheduledAt`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE TABLE `CommunicationDelivery` (
 `id` VARCHAR(191) NOT NULL, `communicationId` VARCHAR(191) NOT NULL,
 `userId` VARCHAR(191) NOT NULL, `channel` VARCHAR(191) NOT NULL,
 `status` VARCHAR(191) NOT NULL DEFAULT 'pending', `updatedAt` DATETIME(3) NOT NULL,
 PRIMARY KEY (`id`),
 UNIQUE INDEX `CommunicationDelivery_communicationId_userId_channel_key` (`communicationId`, `userId`, `channel`),
 INDEX `CommunicationDelivery_status_updatedAt_idx` (`status`, `updatedAt`),
 CONSTRAINT `CommunicationDelivery_communicationId_fkey` FOREIGN KEY (`communicationId`) REFERENCES `AdminCommunication` (`id`) ON DELETE CASCADE ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
