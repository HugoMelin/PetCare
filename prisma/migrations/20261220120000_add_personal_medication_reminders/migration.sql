CREATE TABLE `MedicationReminderPreference` (
  `id` INTEGER NOT NULL AUTO_INCREMENT,
  `userId` VARCHAR(191) NOT NULL,
  `medicationId` INTEGER NOT NULL,
  `daysBefore` JSON NOT NULL,
  UNIQUE INDEX `MedicationReminderPreference_userId_medicationId_key` (`userId`, `medicationId`),
  INDEX `MedicationReminderPreference_medicationId_idx` (`medicationId`),
  PRIMARY KEY (`id`),
  CONSTRAINT `MedicationReminderPreference_userId_fkey` FOREIGN KEY (`userId`) REFERENCES `user` (`id`) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT `MedicationReminderPreference_medicationId_fkey` FOREIGN KEY (`medicationId`) REFERENCES `Medication` (`id`) ON DELETE CASCADE ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
