-- CreateTable
CREATE TABLE `Reminder` (
    `id` VARCHAR(191) NOT NULL,
    `userId` VARCHAR(191) NOT NULL,
    `petId` INTEGER NOT NULL,
    `title` VARCHAR(90) NOT NULL,
    `notes` TEXT NOT NULL,
    `scheduledAt` DATETIME(3) NOT NULL,
    `timeZone` VARCHAR(100) NOT NULL DEFAULT 'Europe/Paris',
    `noticeMinutes` JSON NOT NULL,
    `channels` JSON NOT NULL,
    `cancelled` BOOLEAN NOT NULL DEFAULT false,
    `revision` INTEGER NOT NULL DEFAULT 1,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `Reminder_userId_scheduledAt_idx`(`userId`, `scheduledAt`),
    INDEX `Reminder_petId_idx`(`petId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `ReminderDelivery` (
    `id` VARCHAR(191) NOT NULL,
    `reminderId` VARCHAR(191) NOT NULL,
    `revision` INTEGER NOT NULL,
    `noticeMinutes` INTEGER NOT NULL,
    `channel` VARCHAR(10) NOT NULL,
    `dueAt` DATETIME(3) NOT NULL,
    `status` VARCHAR(20) NOT NULL DEFAULT 'pending',
    `error` VARCHAR(500) NULL,
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `ReminderDelivery_status_dueAt_idx`(`status`, `dueAt`),
    INDEX `ReminderDelivery_status_updatedAt_idx`(`status`, `updatedAt`),
    UNIQUE INDEX `ReminderDelivery_reminderId_revision_noticeMinutes_channel_key`(`reminderId`, `revision`, `noticeMinutes`, `channel`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `Reminder` ADD CONSTRAINT `Reminder_userId_fkey` FOREIGN KEY (`userId`) REFERENCES `user`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `Reminder` ADD CONSTRAINT `Reminder_petId_fkey` FOREIGN KEY (`petId`) REFERENCES `Pet`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `ReminderDelivery` ADD CONSTRAINT `ReminderDelivery_reminderId_fkey` FOREIGN KEY (`reminderId`) REFERENCES `Reminder`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

