import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import ts from "typescript";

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
    URL,
    require: (name) => {
      if (!(name in imports)) throw new Error(`Unexpected import: ${name}`);
      return imports[name];
    },
    ...globals,
  });
  return exports;
}
const { personalReminderEmail } = load("../server/mails/personal-reminder.ts", {
  "./email-card": load("../server/mails/email-card.ts", {}, { URL }),
});

function harness(options = {}) {
  const rows = Array.from({ length: options.users ?? 1 }, (_, index) => ({
    reminderId: "reminder",
    userId: `recipient-${index}`,
    notificationStatus: options.status ?? "pending",
    notificationChannel: null,
    notificationError: null,
    notificationUpdatedAt: new Date(Date.now() - (options.stale ? 3600000 : 0)),
    user: {
      id: `recipient-${index}`,
      name: "Alex",
      email: `recipient-${index}@example.test`,
      emailVerified: true,
      wantsRemindersMails: true,
      banned: false,
      ...options.user,
    },
    reminder: {
      id: "reminder",
      cancelled: options.cancelled ?? false,
      scheduledAt: new Date(Date.now() + (options.past ? -3600000 : 3600000)),
      title: "Vétérinaire",
      notes: "Carnet",
      timeZone: "Europe/Paris",
      user: { name: "Camille" },
      pet: {
        name: "Oslo",
        createdByUserId: "creator",
        owner: options.lostAccess
          ? []
          : Array.from({ length: options.users ?? 1 }, (_, i) => ({
              id: `recipient-${i}`,
            })),
      },
    },
  }));
  const pushes = [];
  const emails = [];
  let feature = options.feature ?? true;
  let writes = 0;
  const matches = (row, where) =>
    Object.entries(where).every(([key, value]) =>
      value?.lt ? row[key] < value.lt : row[key] === value,
    );
  const db = {
    $transaction: async (callback) => callback(db),
    reminder: { updateMany: async () => ({ count: options.deleted ? 0 : 1 }) },
    reminderRecipient: {
      findMany: async ({ where }) =>
        rows
          .filter((r) => matches(r, where))
          .map(({ reminderId, userId }) => ({ reminderId, userId })),
      findUniqueOrThrow: async ({ where }) =>
        rows.find((r) => matches(r, where.reminderId_userId)),
      updateMany: async ({ where, data }) => {
        writes++;
        let count = 0;
        for (const row of rows)
          if (matches(row, where)) {
            Object.assign(row, data, { notificationUpdatedAt: new Date() });
            count++;
          }
        return { count };
      },
    },
  };
  const worker = load(
    "../server/utils/reminders/sharing-notifications.ts",
    {
      "../prisma": { prisma: db },
      "./feature": {
        isPersonalRemindersEnabled: async () =>
          typeof feature === "function" ? feature() : feature,
      },
      "../push": {
        isPushEnabled: async () => options.pushEnabled !== false,
        sendUserPush: async (userId, notification) => {
          pushes.push({ userId, notification });
          await new Promise((resolve) => setImmediate(resolve));
          if (options.pushThrows) throw new Error("push timeout");
          return (
            options.pushResults ?? [
              { subscriptionId: "device", status: "accepted" },
            ]
          );
        },
      },
      "../email-reminders": {
        isEmailRemindersEnabled: async () => options.emailEnabled !== false,
      },
      "../resend": {
        sendEmail: async (from, to, subject, html) => {
          emails.push({ from, to, subject, html });
          if (options.emailThrows || to === options.failEmail)
            throw new Error("email timeout");
          return options.emailResult ?? { error: null };
        },
      },
      "../../mails/personal-reminder": { personalReminderEmail },
    },
    {
      process: {
        env: {
          MAIL_FROM: "petcare@example.test",
          CLIENT_URL: "https://petcare.example",
        },
      },
    },
  );
  return {
    run: worker.processReminderSharingNotifications,
    rows,
    pushes,
    emails,
    writes: () => writes,
    setFeature: (value) => {
      feature = value;
    },
  };
}

test("a new share notifies subscribed devices once with the creator and pet, without an email", async () => {
  const h = harness();
  await Promise.all([h.run(), h.run()]);
  await h.run();
  assert.equal(h.pushes.length, 1);
  assert.equal(h.emails.length, 0);
  assert.equal(
    h.pushes[0].notification.body,
    "Camille a partagé un rappel pour votre animal Oslo.",
  );
  assert.equal(h.pushes[0].notification.url, "/rappels");
  assert.equal(h.rows[0].notificationStatus, "accepted");
  assert.equal(h.rows[0].notificationChannel, "push");
});

test("disabled push, no devices or only expired devices fall back to the usual reminder email template", async () => {
  for (const options of [
    { pushEnabled: false },
    { pushResults: [] },
    { pushResults: [{ status: "expired" }] },
  ]) {
    const h = harness(options);
    await h.run();
    await h.run();
    assert.equal(h.emails.length, 1);
    assert.equal(h.rows[0].notificationStatus, "accepted");
    assert.equal(h.rows[0].notificationChannel, "email");
    assert.match(h.emails[0].subject, /Camille.*Oslo/);
    assert.match(
      h.emails[0].html,
      /Camille<\/strong> a partagé un rappel.*Oslo/,
    );
    assert.match(h.emails[0].html, /Vétérinaire/);
    assert.match(h.emails[0].html, /Carnet/);
    assert.match(h.emails[0].html, /Consulter mes rappels/);
    assert.match(h.emails[0].html, /https:\/\/petcare.example\/rappels/);
    assert.doesNotMatch(
      h.emails[0].html,
      /rappel personnel que vous avez créé/,
    );
  }
});

test("email fallback respects consent, verification and the channel feature", async () => {
  for (const options of [
    { user: { wantsRemindersMails: false } },
    { user: { emailVerified: false } },
    { emailEnabled: false },
  ]) {
    const h = harness({ pushEnabled: false, ...options });
    await h.run();
    assert.equal(h.emails.length, 0);
    assert.equal(h.rows[0].notificationStatus, "skipped");
  }
});

test("a push-enabled recipient is notified even when reminder emails are disabled", async () => {
  const h = harness({
    user: { wantsRemindersMails: false },
    emailEnabled: false,
  });
  await h.run();
  assert.equal(h.pushes.length, 1);
  assert.equal(h.rows[0].notificationStatus, "accepted");
});

test("push failures never trigger a second channel after an ambiguous send", async () => {
  for (const options of [
    { pushThrows: true },
    { pushResults: [{ status: "failed" }] },
    { pushResults: [{ status: "accepted" }, { status: "failed" }] },
  ]) {
    const h = harness(options);
    await h.run();
    await h.run();
    assert.equal(h.pushes.length, 1);
    assert.equal(h.emails.length, 0);
    assert.equal(
      h.rows[0].notificationStatus,
      options.pushResults?.some((r) => r.status === "accepted")
        ? "partial"
        : "failed",
    );
  }
});

test("unavailable accounts, revoked animal access and finished reminders cannot notify", async () => {
  for (const options of [
    { user: { banned: true } },
    { lostAccess: true },
    { cancelled: true },
    { past: true },
    { deleted: true },
  ]) {
    const h = harness(options);
    await h.run();
    assert.equal(h.pushes.length + h.emails.length, 0);
    if (!options.deleted) assert.equal(h.rows[0].notificationStatus, "skipped");
  }
  const revoked = harness();
  revoked.rows.splice(0);
  await revoked.run();
  assert.equal(revoked.pushes.length, 0);
});

test("provider errors do not deprive other recipients of their notification and are not retried", async () => {
  const h = harness({
    pushEnabled: false,
    users: 2,
    failEmail: "recipient-0@example.test",
  });
  await h.run();
  await h.run();
  assert.equal(h.emails.length, 2);
  assert.equal(h.rows[0].notificationStatus, "failed");
  assert.equal(h.rows[1].notificationStatus, "accepted");
});

test("interrupted sends become unknown and are never retried", async () => {
  const h = harness({ status: "sending", stale: true });
  await h.run();
  assert.equal(h.rows[0].notificationStatus, "unknown");
  assert.equal(h.pushes.length + h.emails.length, 0);
});

test("the personal reminders flag pauses queued shares and a claimed share can safely resume", async () => {
  const disabled = harness({ feature: false });
  await disabled.run();
  assert.equal(disabled.writes(), 0);
  disabled.setFeature(true);
  await disabled.run();
  assert.equal(disabled.pushes.length, 1);
  let checks = 0;
  const paused = harness({ feature: () => ++checks < 3 });
  await paused.run();
  assert.equal(paused.rows[0].notificationStatus, "pending");
  assert.equal(paused.pushes.length, 0);
  paused.setFeature(true);
  await paused.run();
  assert.equal(paused.pushes.length, 1);
});

test("shared email escapes names and notes, with wording appropriate for a read-only recipient", () => {
  const html = personalReminderEmail({
    title: "<title>",
    petName: "<pet>",
    dateLabel: "date",
    notes: "<script>\nNote",
    clientName: "<client>",
    sharedBy: "<creator>",
    sharingNotification: true,
    appUrl: "https://petcare.example",
  });
  for (const name of ["title", "pet", "client", "creator", "script"])
    assert.ok(html.includes(`&lt;${name}&gt;`));
  assert.doesNotMatch(html, /<script>/);
  assert.match(html, /Seul son créateur peut le modifier/);
  assert.match(html, /&lt;script&gt;<br>Note/);
});
