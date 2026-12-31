// Optional integration test against a disposable MySQL server. It creates and
// removes its own uniquely named database; it never uses the application's DB.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import vm from "node:vm";
import ts from "typescript";
import mariadb from "mariadb";
import { PrismaMariaDb } from "@prisma/adapter-mariadb";
import { createJiti } from "jiti";
import { createError } from "h3";
import * as photoMeta from "../server/utils/pet-photo-meta.mjs";

function load(path, imports, globals = {}) {
  const exports = {};
  const source = ts.transpileModule(
    readFileSync(new URL(path, import.meta.url), "utf8"),
    {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
      },
    },
  ).outputText;
  vm.runInNewContext(source, {
    exports,
    require: (name) => {
      if (!(name in imports)) throw new Error(`Unexpected import: ${name}`);
      return imports[name];
    },
    console,
    process,
    ...globals,
  });
  return exports;
}

const port = process.env.REMINDER_TEST_MYSQL_PORT;
test(
  "MySQL migration, shared permissions, delivery concurrency and owner removal",
  { skip: !port },
  async (t) => {
    const config = {
      host: "127.0.0.1",
      allowPublicKeyRetrieval: true,
      port: Number(port),
      user: "root",
      password:
        process.env.REMINDER_TEST_MYSQL_PASSWORD ?? "reminder-test-only",
    };
    const database = `petcare_reminders_test_${process.pid}_${Date.now()}`;
    const connection = await mariadb.createConnection({
      ...config,
      multipleStatements: true,
    });
    let prisma;
    try {
      await connection.query(`CREATE DATABASE \`${database}\``);
      await connection.query(`USE \`${database}\``);
      const migrations = new URL("../prisma/migrations/", import.meta.url);
      const sharingMigration = "20261231130000_share_personal_reminders";
      for (const migration of readdirSync(migrations).sort()) {
        if (migration >= sharingMigration || !/^\d/.test(migration)) continue;
        await connection.query(
          readFileSync(
            new URL(`${migration}/migration.sql`, migrations),
            "utf8",
          ),
        );
      }
      await connection.query(
        "INSERT INTO user (id, name, email, emailVerified, createdAt, updatedAt) VALUES ('creator', 'Camille', 'creator@example.test', true, NOW(3), NOW(3))",
      );
      await connection.query(
        "INSERT INTO Pet (id, name, createdByUserId) VALUES (1, 'Oslo', 'creator')",
      );
      await connection.query(
        "INSERT INTO _PetOwners (A, B) VALUES (1, 'creator')",
      );
      await connection.query(
        "INSERT INTO Reminder (id, userId, petId, title, notes, scheduledAt, noticeMinutes, channels, updatedAt) VALUES ('legacy', 'creator', 1, 'Legacy', '', '2099-01-01 12:00:00', '[60]', '[\"email\"]', NOW(3))",
      );
      for (const [index, status] of [
        "pending",
        "accepted",
        "sending",
        "unknown",
        "cancelled",
      ].entries()) {
        await connection.query(
          "INSERT INTO ReminderDelivery (id, reminderId, revision, noticeMinutes, channel, dueAt, status, updatedAt) VALUES (?, 'legacy', ?, 60, 'email', '2099-01-01 11:00:00', ?, NOW(3))",
          [`legacy-${index}`, index + 1, status],
        );
      }
      const before = await connection.query(
        "SELECT * FROM ReminderDelivery ORDER BY id",
      );
      await connection.query(
        readFileSync(
          new URL(`${sharingMigration}/migration.sql`, migrations),
          "utf8",
        ),
      );
      await t.test(
        "backfill preserves every legacy slot and delivery state",
        async () => {
          const after = await connection.query(
            "SELECT * FROM ReminderDelivery ORDER BY id",
          );
          assert.equal(after.length, before.length);
          for (let i = 0; i < after.length; i++) {
            const { userId, ...unchanged } = after[i];
            assert.equal(userId, "creator");
            assert.deepEqual(unchanged, before[i]);
          }
          const shares = await connection.query(
            "SELECT * FROM ReminderRecipient",
          );
          assert.equal(shares.length, 0);
        },
      );

      const { PrismaClient } = await createJiti(import.meta.url).import(
        "../generated/prisma/client.ts",
      );
      await connection.query(
        "INSERT INTO ReminderRecipient (reminderId, userId) VALUES ('legacy', 'creator')",
      );
      for (const migration of readdirSync(migrations).sort()) {
        if (/^\d/.test(migration) && migration > sharingMigration) {
          await connection.query(
            readFileSync(
              new URL(`${migration}/migration.sql`, migrations),
              "utf8",
            ),
          );
        }
      }
      const existingShares = await connection.query(
        "SELECT notificationStatus FROM ReminderRecipient WHERE reminderId = 'legacy'",
      );
      assert.equal(existingShares[0].notificationStatus, "skipped");
      await connection.query(
        "DELETE FROM ReminderRecipient WHERE reminderId = 'legacy'",
      );
      prisma = new PrismaClient({
        adapter: new PrismaMariaDb({
          ...config,
          database,
          connectionLimit: 10,
        }),
      });
      const validation = load("../server/utils/reminders/validation.ts", {
        h3: { createError },
      });
      const service = load("../server/utils/reminders/service.ts", {
        h3: { createError },
        "../prisma": { prisma },
        "./validation": validation,
      });
      const pets = load(
        "../server/utils/pets.js",
        { "./prisma": { prisma }, "./pet-photo-meta.mjs": photoMeta },
        { createError },
      );
      for (const id of ["recipient", "other", "outsider"]) {
        await prisma.user.create({
          data: {
            id,
            name: id,
            email: `${id}@example.test`,
            emailVerified: true,
          },
        });
      }
      await prisma.pet.update({
        where: { id: 1 },
        data: { owner: { connect: [{ id: "recipient" }, { id: "other" }] } },
      });
      const input = {
        title: "Vétérinaire",
        petId: "1",
        notes: "Carnet",
        scheduledAt: new Date(Date.now() + 3 * 86400000).toISOString(),
        timeZone: "Europe/Paris",
        noticeMinutes: [60],
        channels: ["email"],
      };
      const reminder = await service.createReminder("creator", {
        ...input,
        recipientIds: ["recipient", "other"],
      });

      await t.test(
        "list and counts expose only authorized participants; recipients cannot manage",
        async () => {
          let viewer = "recipient";
          const route = load(
            "../server/api/reminders.get.ts",
            {
              "../utils/auth": {
                requireAuth: async () => ({ user: { id: viewer } }),
              },
              "../utils/reminders/feature": {
                requirePersonalRemindersEnabled: async () => {},
              },
              "../utils/prisma": { prisma },
              "../utils/reminders/service": service,
              "../utils/reminders/list-query": load(
                "../server/utils/reminders/list-query.ts",
                { h3: { createError } },
              ),
              "../utils/pet-photo-meta.mjs": photoMeta,
            },
            {
              defineEventHandler: (fn) => fn,
              setHeader() {},
              getQuery: () => ({ search: "Vétérinaire" }),
            },
          );
          const result = await route.default({});
          assert.equal(result.reminders.length, 1);
          assert.equal(result.stats.upcoming, 1);
          assert.equal(result.reminders[0].canManage, false);
          assert.equal("recipients" in result.reminders[0], false);
          for (const operation of [
            "updateReminder",
            "cancelReminder",
            "deleteReminder",
          ]) {
            await assert.rejects(
              () => service[operation]("recipient", reminder.id, input),
              { statusCode: 404 },
            );
          }
          viewer = "outsider";
          const denied = await route.default({});
          assert.equal(denied.reminders.length, 0);
          assert.equal(denied.stats.upcoming, 0);
          await assert.rejects(
            () =>
              service.updateReminder("creator", reminder.id, {
                ...input,
                recipientIds: ["outsider"],
              }),
            { statusCode: 403 },
          );
          assert.equal(
            await prisma.reminderRecipient.count({
              where: { reminderId: reminder.id },
            }),
            2,
          );
        },
      );

      await t.test(
        "parallel workers send once per participant and isolate provider failures",
        async () => {
          await prisma.reminderDelivery.updateMany({
            where: { reminderId: reminder.id },
            data: { dueAt: new Date(Date.now() - 1000) },
          });
          const addresses = [];
          const worker = load(
            "../server/utils/reminders/worker.ts",
            {
              "../prisma": { prisma },
              "./sharing-notifications": {
                processReminderSharingNotifications: async () => {},
              },
              "./feature": { isPersonalRemindersEnabled: async () => true },
              "../email-reminders": {
                isEmailRemindersEnabled: async () => true,
              },
              "../push": {
                isPushEnabled: async () => true,
                sendUserPush: async () => [],
              },
              "../resend": {
                sendEmail: async (_from, email) => {
                  addresses.push(email);
                  if (email === "other@example.test")
                    throw new Error("provider error");
                  return { error: null };
                },
              },
              "../../mails/personal-reminder": {
                personalReminderEmail: () => "test",
              },
            },
            { process: { env: { MAIL_FROM: "test@example.test" } } },
          );
          await Promise.all([
            worker.processReminders(),
            worker.processReminders(),
          ]);
          await worker.processReminders();
          assert.equal(addresses.length, 3);
          assert.equal(new Set(addresses).size, 3);
          const slots = await prisma.reminderDelivery.findMany({
            where: { reminderId: reminder.id },
          });
          assert.equal(slots.filter((d) => d.status === "accepted").length, 2);
          assert.equal(slots.filter((d) => d.status === "failed").length, 1);
          await service.updateReminder("creator", reminder.id, {
            ...input,
            recipientIds: [],
          });
          await service.updateReminder("creator", reminder.id, {
            ...input,
            recipientIds: ["recipient", "other"],
          });
          await worker.processReminders();
          assert.equal(addresses.length, 3);
        },
      );

      await t.test(
        "share notifications choose push or email once, and edits do not reannounce the share",
        async () => {
          const notifications = [];
          const sharingWorker = load(
            "../server/utils/reminders/sharing-notifications.ts",
            {
              "../prisma": { prisma },
              "./feature": { isPersonalRemindersEnabled: async () => true },
              "../push": {
                isPushEnabled: async () => true,
                sendUserPush: async (id, notification) => {
                  if (id !== "recipient") return [];
                  notifications.push({ id, channel: "push", notification });
                  return [{ subscriptionId: "device", status: "accepted" }];
                },
              },
              "../email-reminders": {
                isEmailRemindersEnabled: async () => true,
              },
              "../resend": {
                sendEmail: async (_from, email, subject) => {
                  notifications.push({ email, channel: "email", subject });
                  return { error: null };
                },
              },
              "../../mails/personal-reminder": {
                personalReminderEmail: () => "test",
              },
            },
            { process: { env: { MAIL_FROM: "test@example.test" } } },
          );
          assert.equal(
            await prisma.reminderRecipient.count({
              where: { reminderId: reminder.id, notificationStatus: "pending" },
            }),
            2,
          );
          await Promise.all([
            sharingWorker.processReminderSharingNotifications(),
            sharingWorker.processReminderSharingNotifications(),
          ]);
          await sharingWorker.processReminderSharingNotifications();
          assert.equal(notifications.length, 2);
          assert.equal(
            notifications.filter((n) => n.channel === "push").length,
            1,
          );
          assert.equal(
            notifications.filter((n) => n.channel === "email").length,
            1,
          );
          assert.equal(
            await prisma.reminderRecipient.count({
              where: {
                reminderId: reminder.id,
                notificationStatus: "accepted",
              },
            }),
            2,
          );
          await service.updateReminder("creator", reminder.id, {
            ...input,
            title: "Nouvel intitulé",
          });
          await sharingWorker.processReminderSharingNotifications();
          assert.equal(notifications.length, 2);
          await service.updateReminder("creator", reminder.id, {
            ...input,
            recipientIds: ["other"],
          });
          await service.updateReminder("creator", reminder.id, {
            ...input,
            recipientIds: ["recipient", "other"],
          });
          await sharingWorker.processReminderSharingNotifications();
          assert.equal(notifications.length, 3);
          await prisma.reminderRecipient.updateMany({
            where: { reminderId: reminder.id, userId: "recipient" },
            data: { notificationStatus: "sending" },
          });
          await assert.rejects(
            () => service.updateReminder("creator", reminder.id, input),
            { statusCode: 409 },
          );
          await assert.rejects(() => pets.removePetOwner(1, "recipient"), {
            statusCode: 409,
          });
          await prisma.reminderRecipient.updateMany({
            where: { reminderId: reminder.id },
            data: { notificationStatus: "accepted" },
          });
          const cancelled = await service.createReminder("creator", {
            ...input,
            recipientIds: ["other"],
          });
          await service.cancelReminder("creator", cancelled.id);
          await sharingWorker.processReminderSharingNotifications();
          assert.equal(notifications.length, 3);
          assert.equal(
            await prisma.reminderRecipient.count({
              where: {
                reminderId: cancelled.id,
                notificationStatus: "cancelled",
              },
            }),
            1,
          );
        },
      );

      await t.test(
        "owner removal revokes access and future sends and never restores old shares",
        async () => {
          const pending = await service.createReminder("creator", {
            ...input,
            recipientIds: ["recipient", "other"],
          });
          await prisma.reminderDelivery.updateMany({
            where: { reminderId: pending.id, userId: "recipient" },
            data: { status: "sending" },
          });
          await assert.rejects(() => pets.removePetOwner(1, "recipient"), {
            statusCode: 409,
          });
          assert.equal(
            await prisma.reminderRecipient.count({
              where: { reminderId: pending.id, userId: "recipient" },
            }),
            1,
          );
          await prisma.reminderDelivery.updateMany({
            where: { reminderId: pending.id, userId: "recipient" },
            data: { status: "pending" },
          });
          await pets.removePetOwner(1, "recipient");
          assert.equal(
            await prisma.reminderRecipient.count({
              where: { userId: "recipient" },
            }),
            0,
          );
          assert.equal(
            await prisma.reminderDelivery.count({
              where: { userId: "recipient", status: "pending" },
            }),
            0,
          );
          assert.equal(
            await prisma.reminderDelivery.count({
              where: {
                reminderId: pending.id,
                userId: "other",
                status: "pending",
              },
            }),
            1,
          );
          await prisma.pet.update({
            where: { id: 1 },
            data: { owner: { connect: { id: "recipient" } } },
          });
          assert.equal(
            await prisma.reminderRecipient.count({
              where: { userId: "recipient" },
            }),
            0,
          );
        },
      );

      await t.test(
        "concurrent sharing and ownership removal cannot leave a revived share",
        async () => {
          const concurrent = await service.createReminder("creator", input);
          const results = await Promise.allSettled([
            service.updateReminder("creator", concurrent.id, {
              ...input,
              recipientIds: ["recipient"],
            }),
            pets.removePetOwner(1, "recipient"),
          ]);
          assert.equal(results[1].status, "fulfilled");
          if (results[0].status === "rejected")
            assert.equal(results[0].reason.statusCode, 403);
          assert.equal(
            await prisma.reminderRecipient.count({
              where: { userId: "recipient" },
            }),
            0,
          );
          assert.equal(
            await prisma.reminderDelivery.count({
              where: { userId: "recipient", status: "pending" },
            }),
            0,
          );
        },
      );
    } finally {
      await prisma?.$disconnect();
      await connection.query(`DROP DATABASE IF EXISTS \`${database}\``);
      await connection.end();
    }
  },
);
