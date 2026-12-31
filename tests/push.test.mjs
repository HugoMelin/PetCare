import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import vm from "node:vm";
import ts from "typescript";
const require = createRequire(import.meta.url);

function load(path, imports, globals = {}) {
  const source = ts.transpileModule(
    readFileSync(new URL(path, import.meta.url), "utf8").replaceAll(
      "import.meta.client",
      "true",
    ),
    {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
        esModuleInterop: true,
      },
    },
  ).outputText;
  const exports = {};
  vm.runInNewContext(source, {
    exports,
    require: (name) => {
      if (name === "./push" || name === "~~/server/utils/push") {
        return {
          isPushEnabled: async () => true,
          requirePushEnabled: async () => {},
          ...imports[name],
        };
      }
      if (name === "~~/server/utils/email-reminders") {
        return {
          isEmailRemindersEnabled: async () => true,
          requireEmailRemindersEnabled: async () => {},
          ...imports[name],
        };
      }
      if (name in imports) return imports[name];
      if (name.endsWith("/medication-reminder-customization"))
        return load("../server/utils/medication-reminder-customization.ts", {});

      if (name.endsWith("/shared/utils/push-notification"))
        return load("../shared/utils/push-notification.ts", {});
      if (name.endsWith("/shared/constants/medication"))
        return load("../shared/constants/medication.ts", {});
      if (name.endsWith("/shared/utils/calendar-day"))
        return load("../shared/utils/calendar-day.ts", {});
      if (name === "./featureEnabled")
        return { isFeatureEnabled: async () => ({ enabled: true }) };
      return require(name);
    },
    Buffer,
    setTimeout,
    clearTimeout,
    console,
    URL,
    ...globals,
  });
  return exports;
}
const createError = (options) =>
  Object.assign(new Error(options.message), options);

test("push validation rejects SSRF endpoints and malformed encryption keys", () => {
  const { validateEndpoint, validateSubscription } = load(
    "../server/utils/push.ts",
    {
      "./prisma": { prisma: {} },
      "web-push": {},
    },
    { createError },
  );
  for (const endpoint of [
    "http://fcm.googleapis.com/x",
    "https://localhost/x",
    "https://web.push.apple.com.evil.test/x",
    "https://fcm.googleapis.com:444/x",
    "https://name:secret@fcm.googleapis.com/x",
    null,
  ]) {
    assert.throws(() => validateEndpoint(endpoint), { statusCode: 400 });
  }
  for (const endpoint of [
    "https://fcm.googleapis.com/a",
    "https://updates.push.services.mozilla.com/a",
    "https://web.push.apple.com/a",
  ])
    assert.equal(validateEndpoint(endpoint), endpoint);
  const body = {
    endpoint: "https://fcm.googleapis.com/a",
    keys: {
      p256dh: Buffer.alloc(65, 1).toString("base64url"),
      auth: Buffer.alloc(16, 2).toString("base64url"),
    },
  };
  assert.equal(validateSubscription(body).endpointHash.length, 64);
  assert.throws(
    () =>
      validateSubscription({ ...body, keys: { ...body.keys, auth: "bad" } }),
    { statusCode: 400 },
  );
});

test("expired subscriptions are removed; other transport failures propagate", async () => {
  const deleted = [];
  let statusCode = 410;
  const { sendPush } = load(
    "../server/utils/push.ts",
    {
      "./prisma": {
        prisma: {
          pushSubscription: { deleteMany: async (args) => deleted.push(args) },
        },
      },
      "web-push": {
        sendNotification: async () => {
          throw Object.assign(new Error("transport"), { statusCode });
        },
      },
    },
    {
      createError,
      useRuntimeConfig: () => ({
        public: { vapidPublicKey: "public" },
        vapidPrivateKey: "private",
        vapidSubject: "mailto:a@example.com",
      }),
    },
  );
  const subscription = {
    id: "device",
    endpoint: "https://fcm.googleapis.com/a",
    p256dh: "key",
    auth: "auth",
  };
  assert.equal(await sendPush(subscription, "test"), false);
  assert.equal(deleted.length, 1);
  statusCode = 503;
  await assert.rejects(sendPush(subscription, "test"));
  assert.equal(deleted.length, 1);
});

function reminders(send) {
  const rows = new Map();
  const prisma = {
    pushDelivery: {
      create: async ({ data }) => {
        const key = `${data.subscriptionId}:${data.petId}:${data.day}`;
        if (rows.has(key))
          throw Object.assign(new Error("duplicate"), { code: "P2002" });
        const row = { ...data, id: key, status: "pending" };
        rows.set(key, row);
        return row;
      },
      updateMany: async ({ where, data }) =>
        Object.assign(rows.get(where.id), data),
    },
  };
  return {
    ...load("../server/utils/push-reminders.ts", {
      "./prisma": { prisma },
      "./push": { sendPush: send },
    }),
    rows,
  };
}
const pets = [
  {
    id: 1,
    name: "Oslo",
    medications: [{ id: 5 }],
    owner: [{ pushSubscriptions: [{ id: "phone" }, { id: "tablet" }] }],
  },
];

test("concurrent cron invocations send once per animal and device", async () => {
  let count = 0;
  const { sendMedicationPushReminders, rows } = reminders(async () => {
    count++;
    return true;
  });
  await Promise.all([
    sendMedicationPushReminders(pets),
    sendMedicationPushReminders(pets),
  ]);
  assert.equal(count, 2);
  assert.equal(rows.size, 2);
  assert.ok([...rows.values()].every((row) => row.status === "accepted"));
  assert.deepEqual(Array.from([...rows.values()][0].medicationIds), [5]);
});

test("a failed device does not block another, and is not retried that day", async () => {
  let count = 0;
  const { sendMedicationPushReminders, rows } = reminders(
    async (subscription) => {
      count++;
      if (subscription.id === "phone") throw new Error("offline");
      return true;
    },
  );
  await sendMedicationPushReminders(pets);
  await sendMedicationPushReminders(pets);
  assert.equal(count, 2);
  assert.deepEqual(
    [...rows.values()].map((row) => row.status),
    ["failed", "accepted"],
  );
});

test("deduplication day follows Paris across midnight and daylight saving", () => {
  const { reminderDay } = reminders(async () => true);
  assert.equal(reminderDay(new Date("2026-12-17T22:59:59Z")), "2026-12-17");
  assert.equal(reminderDay(new Date("2026-12-17T23:00:00Z")), "2026-12-18");
  assert.equal(reminderDay(new Date("2026-07-17T22:00:00Z")), "2026-07-18");
});

test("subscription registration cannot overwrite another account, including a creation race", async () => {
  const handler = load(
    "../server/api/push/subscriptions.post.ts",
    {
      "~~/server/utils/auth": {
        requireAuth: async () => ({ user: { id: "current" } }),
      },
      "~~/server/utils/push": {
        validateSubscription: () => ({
          endpointHash: "hash",
          p256dh: "key",
          auth: "auth",
        }),
      },
      "~~/server/utils/prisma": {
        prisma: {
          pushSubscription: {
            create: async () => {
              throw Object.assign(new Error("duplicate"), { code: "P2002" });
            },
            updateMany: async ({ where }) => {
              assert.equal(where.userId, "current");
              return { count: 0 };
            },
          },
        },
      },
    },
    {
      createError,
      defineEventHandler: (handler) => handler,
      readBody: async () => ({}),
    },
  ).default;
  await assert.rejects(handler({}), { statusCode: 409 });
});

test("push routes reject unauthenticated calls before accessing subscriptions", async () => {
  for (const route of [
    "subscriptions.post",
    "subscriptions.delete",
    "test.post",
  ]) {
    const handler = load(
      `../server/api/push/${route}.ts`,
      {
        "~~/server/utils/auth": {
          requireAuth: async () => {
            throw createError({ statusCode: 401 });
          },
        },
        "~~/server/utils/prisma": { prisma: {} },
        "~~/server/utils/push": {},
      },
      { defineEventHandler: (handler) => handler },
    ).default;
    await assert.rejects(handler({}), { statusCode: 401 });
  }
});

test("test notification rate limit uses an atomic reservation", async () => {
  let reserved = false;
  let sends = 0;
  const handler = load(
    "../server/api/push/test.post.ts",
    {
      "~~/server/utils/auth": {
        requireAuth: async () => ({ user: { id: "current" } }),
      },
      "~~/server/utils/prisma": {
        prisma: {
          pushSubscription: {
            findFirst: async ({ where }) => {
              assert.equal(where.userId, "current");
              return { id: "phone" };
            },
            updateMany: async () => {
              if (reserved) return { count: 0 };
              reserved = true;
              return { count: 1 };
            },
          },
        },
      },
      "~~/server/utils/push": {
        validateEndpoint: (value) => value,
        endpointHash: () => "hash",
        sendPush: async () => {
          sends++;
          return true;
        },
      },
    },
    {
      createError,
      defineEventHandler: (handler) => handler,
      readBody: async () => ({ endpoint: "endpoint" }),
      setHeader: (_event, name, value) => {
        assert.equal(name, "Retry-After");
        assert.ok(Number(value) > 0 && Number(value) <= 60);
      },
    },
  ).default;
  const results = await Promise.allSettled([handler({}), handler({})]);
  assert.equal(sends, 1);
  assert.equal(
    results.filter((result) => result.status === "fulfilled").length,
    1,
  );
  assert.equal(
    results.find((result) => result.status === "rejected").reason.statusCode,
    429,
  );
});

test("medication cron keeps e-mail and push recipients independent and requires a configured secret", async () => {
  let emails = 0;
  let pushOwners = 0;
  const pet = {
    id: 1,
    name: "Oslo",
    medications: [{ id: 5, medication: "Treatment", nextDoseDate: new Date() }],
    owner: [
      { id: "mail", email: "mail@example.com", wantsRemindersMails: true },
      { id: "push", email: "push@example.com", wantsRemindersMails: false },
    ],
  };
  const env = { CRON_SECRET: "secret", CLIENT_URL: "https://example.com" };
  const handler = load(
    "../server/api/medications/notifications.get.js",
    {
      "~~/server/utils/medicationsNotfications": {
        getAllMedicationsNotifications: async () => [pet],
        createMedicationNotificationLogs: async () => ({ count: 1 }),
      },
      "~~/server/utils/push-reminders": {
        sendMedicationPushReminders: async (pets) => {
          pushOwners = pets[0].owner.length;
          return [];
        },
      },
      "~~/server/mails/medications-reminder": {
        medicationsReminderEmail: () => "mail",
      },
      "~~/server/utils/resend": {
        sendEmail: async () => {
          emails++;
          return {};
        },
      },
    },
    {
      createError,
      defineEventHandler: (handler) => handler,
      getHeader: (event) => event.secret,
      process: { env },
    },
  ).default;
  await assert.rejects(handler({ secret: "wrong" }), { statusCode: 401 });
  await handler({ secret: "secret" });
  assert.equal(emails, 1);
  assert.equal(pushOwners, 2);
  delete env.CRON_SECRET;
  await assert.rejects(handler({}), { statusCode: 401 });
});

test("client displays the API error instead of the generic fetch status", () => {
  const { pushErrorMessage } = load("../app/lib/push-client.ts", {});
  assert.match(pushErrorMessage({ statusCode: 429 }), /Attendez une minute/);
  assert.equal(
    pushErrorMessage({
      data: { message: "Abonnement expiré" },
      message: "Server Error",
    }),
    "Abonnement expiré",
  );
});

test("local display test bypasses the remote push service and requires permission", async () => {
  const calls = [];
  const Notification = { permission: "granted" };
  const { showLocalPushNotification } = load(
    "../app/lib/push-client.ts",
    {},
    {
      Notification,
      navigator: {
        serviceWorker: {
          getRegistration: async () => ({
            active: {},
            showNotification: async (...args) => {
              calls.push(args);
            },
          }),
        },
      },
    },
  );
  await showLocalPushNotification();
  assert.equal(calls.length, 1);
  assert.match(calls[0][0], /Test d’affichage/);
  Notification.permission = "denied";
  await assert.rejects(
    showLocalPushNotification(),
    /Autorisez les notifications/,
  );
  assert.equal(calls.length, 1);
});

test("test endpoint exposes a safe error if the provider rejects the push", async () => {
  const handler = load(
    "../server/api/push/test.post.ts",
    {
      "~~/server/utils/auth": {
        requireAuth: async () => ({ user: { id: "current" } }),
      },
      "~~/server/utils/prisma": {
        prisma: {
          pushSubscription: {
            findFirst: async () => ({ id: "phone" }),
            updateMany: async () => ({ count: 1 }),
          },
        },
      },
      "~~/server/utils/push": {
        validateEndpoint: (value) => value,
        endpointHash: () => "hash",
        sendPush: async () => {
          throw Object.assign(new Error("private provider data"), {
            statusCode: 403,
          });
        },
      },
    },
    {
      createError,
      defineEventHandler: (handler) => handler,
      readBody: async () => ({ endpoint: "endpoint" }),
      console: { error: () => {} },
    },
  ).default;
  await assert.rejects(
    handler({}),
    (error) =>
      error.statusCode === 502 &&
      !error.message.includes("private provider data"),
  );
});

test("push registration waits for first activation instead of failing immediately", async () => {
  const active = { active: {} };
  const { pushRegistration } = load(
    "../app/lib/push-client.ts",
    {},
    {
      navigator: {
        serviceWorker: {
          getRegistration: async () => undefined,
          ready: Promise.resolve(active),
        },
      },
    },
  );
  assert.equal(await pushRegistration(), active);
});

test("push registration returns an already active worker without waiting", async () => {
  const active = { active: {} };
  const { pushRegistration } = load(
    "../app/lib/push-client.ts",
    {},
    {
      navigator: {
        serviceWorker: {
          getRegistration: async () => active,
          ready: new Promise(() => {}),
        },
      },
    },
  );
  assert.equal(await pushRegistration(), active);
});

test("push registration times out if the worker never starts", async () => {
  const { pushRegistration } = load(
    "../app/lib/push-client.ts",
    {},
    {
      navigator: {
        serviceWorker: {
          getRegistration: async () => ({ active: null }),
          ready: new Promise(() => {}),
        },
      },
    },
  );
  await assert.rejects(pushRegistration(5), /version compilée/);
});

test("global feature flag blocks push transport when disabled, missing, or unavailable", async () => {
  for (const feature of [{ enabled: false }, null, "unavailable"]) {
    let sends = 0;
    const { sendPush } = load(
      "../server/utils/push.ts",
      {
        "./prisma": { prisma: {} },
        "./featureEnabled": {
          isFeatureEnabled: async (key) => {
            assert.equal(key, "push-notifications");
            if (feature === "unavailable")
              throw new Error("database unavailable");
            return feature || { enabled: false };
          },
        },
        "web-push": {
          sendNotification: async () => {
            sends++;
          },
        },
      },
      { createError, console: { error: () => {} } },
    );
    await assert.rejects(
      sendPush(
        {
          id: "device",
          endpoint: "https://fcm.googleapis.com/a",
          p256dh: "key",
          auth: "auth",
        },
        "test",
      ),
      { statusCode: 503 },
    );
    assert.equal(sends, 0);
  }
});

test("disabled feature blocks subscription creation and testing before writes", async () => {
  for (const route of ["subscriptions.post", "test.post"]) {
    const handler = load(
      `../server/api/push/${route}.ts`,
      {
        "~~/server/utils/auth": {
          requireAuth: async () => ({ user: { id: "current" } }),
        },
        "~~/server/utils/prisma": { prisma: {} },
        "~~/server/utils/push": {
          requirePushEnabled: async () => {
            throw createError({
              statusCode: 503,
              data: { code: "PUSH_DISABLED" },
            });
          },
        },
      },
      { defineEventHandler: (handler) => handler },
    ).default;
    await assert.rejects(handler({}), { statusCode: 503 });
  }
});

test("disabled push leaves medication reservations untouched", async () => {
  const { sendMedicationPushReminders } = load(
    "../server/utils/push-reminders.ts",
    {
      "./prisma": { prisma: {} },
      "./push": { isPushEnabled: async () => false },
    },
  );
  const result = await sendMedicationPushReminders(pets);
  assert.equal(result.length, 1);
  assert.equal(result[0].status, "disabled");
});

test("switching push off during a batch releases the unused reservation", async () => {
  let released = 0;
  const { sendMedicationPushReminders } = load(
    "../server/utils/push-reminders.ts",
    {
      "./prisma": {
        prisma: {
          pushDelivery: {
            create: async () => ({ id: "reserved" }),
            deleteMany: async ({ where }) => {
              assert.equal(where.id, "reserved");
              released++;
            },
          },
        },
      },
      "./push": {
        sendPush: async () => {
          throw createError({
            statusCode: 503,
            data: { code: "PUSH_DISABLED" },
          });
        },
      },
    },
  );
  await sendMedicationPushReminders(pets);
  assert.equal(released, 1);
});

test("subscription deletion remains available when the global feature is off", async () => {
  let deleted = 0;
  const handler = load(
    "../server/api/push/subscriptions.delete.ts",
    {
      "~~/server/utils/auth": {
        requireAuth: async () => ({ user: { id: "current" } }),
      },
      "~~/server/utils/prisma": {
        prisma: {
          pushSubscription: {
            deleteMany: async ({ where }) => {
              assert.equal(where.userId, "current");
              deleted++;
            },
          },
        },
      },
      "~~/server/utils/push": {
        endpointHash: () => "hash",
        validateEndpoint: (value) => value,
        requirePushEnabled: async () => {
          throw new Error("must not gate deletion");
        },
      },
    },
    {
      defineEventHandler: (handler) => handler,
      readBody: async () => ({ endpoint: "endpoint" }),
    },
  ).default;
  await handler({});
  assert.equal(deleted, 1);
});

test("feature service respects missing flags and scheduled activation", async () => {
  let feature;
  const { isFeatureEnabled } = load(
    "../server/utils/featureEnabled.ts",
    {},
    {
      prisma: { feature: { findUnique: async () => feature } },
    },
  );
  assert.equal((await isFeatureEnabled("push-notifications")).enabled, false);
  feature = { enabled: true, enabledAt: new Date(Date.now() + 86400000) };
  assert.equal((await isFeatureEnabled("push-notifications")).enabled, false);
  feature.enabledAt = new Date(Date.now() - 86400000);
  assert.equal((await isFeatureEnabled("push-notifications")).enabled, true);
  feature.enabled = false;
  assert.equal((await isFeatureEnabled("push-notifications")).enabled, false);
});

test("email feature fails closed when disabled, absent, or unavailable", async () => {
  for (const state of [false, null, "unavailable"]) {
    const { isEmailRemindersEnabled, requireEmailRemindersEnabled } = load(
      "../server/utils/email-reminders.ts",
      {
        "./featureEnabled": {
          isFeatureEnabled: async (key) => {
            assert.equal(key, "email-notifications");
            if (state === "unavailable")
              throw new Error("database unavailable");
            return { enabled: state || false };
          },
        },
      },
      { createError, console: { error: () => {} } },
    );
    assert.equal(await isEmailRemindersEnabled(), false);
    await assert.rejects(requireEmailRemindersEnabled(), { statusCode: 503 });
  }
});

test("email feature can be re-enabled", async () => {
  let enabled = false;
  const { isEmailRemindersEnabled } = load(
    "../server/utils/email-reminders.ts",
    {
      "./featureEnabled": { isFeatureEnabled: async () => ({ enabled }) },
    },
  );
  assert.equal(await isEmailRemindersEnabled(), false);
  enabled = true;
  assert.equal(await isEmailRemindersEnabled(), true);
});

function emailCron(isEnabled, owners) {
  let mails = 0;
  let pushes = 0;
  let logs = 0;
  const handler = load(
    "../server/api/medications/notifications.get.js",
    {
      "~~/server/utils/medicationsNotfications": {
        getAllMedicationsNotifications: async () => [
          {
            id: 1,
            name: "Oslo",
            medications: [
              { id: 5, medication: "Treatment", nextDoseDate: new Date() },
            ],
            owner: owners,
          },
        ],
        createMedicationNotificationLogs: async () => {
          logs++;
          return { count: 1 };
        },
      },
      "~~/server/utils/push-reminders": {
        sendMedicationPushReminders: async () => {
          pushes++;
          return [];
        },
      },
      "~~/server/mails/medications-reminder": {
        medicationsReminderEmail: () => "mail",
      },
      "~~/server/utils/resend": {
        sendEmail: async () => {
          mails++;
          return {};
        },
      },
      "~~/server/utils/email-reminders": { isEmailRemindersEnabled: isEnabled },
    },
    {
      createError,
      defineEventHandler: (handler) => handler,
      getHeader: () => "secret",
      process: {
        env: { CRON_SECRET: "secret", CLIENT_URL: "https://example.com" },
      },
    },
  ).default;
  return { handler, counts: () => ({ mails, pushes, logs }) };
}

test("disabled email reminders do not send or log e-mails and preserve push execution", async () => {
  const cron = emailCron(
    async () => false,
    [{ email: "a@example.com", wantsRemindersMails: true }],
  );
  await cron.handler({});
  assert.deepEqual(cron.counts(), { mails: 0, pushes: 1, logs: 0 });
});

test("switching email off during a batch prevents the next recipient from being sent", async () => {
  let checks = 0;
  const cron = emailCron(
    async () => ++checks === 1,
    [
      { email: "a@example.com", wantsRemindersMails: true },
      { email: "b@example.com", wantsRemindersMails: true },
    ],
  );
  await cron.handler({});
  assert.deepEqual(cron.counts(), { mails: 1, pushes: 1, logs: 1 });
});

test("disabled email feature blocks opting in but still permits opting out", async () => {
  for (const status of [true, false]) {
    let updates = 0;
    const handler = load(
      "../server/api/users/[id]/settings/reminder-status.put.ts",
      {
        "~~/server/utils/auth": {
          requireAuth: async (event) => {
            event.context.session = { user: { id: "current" } };
          },
        },
        "~~/server/utils/medicationsNotfications": {
          updateUserReminderStatus: async () => {
            updates++;
          },
        },
        "~~/server/utils/email-reminders": {
          requireEmailRemindersEnabled: async () => {
            throw createError({ statusCode: 503 });
          },
        },
      },
      {
        createError,
        defineEventHandler: (handler) => handler,
        getRouterParam: () => "current",
        readBody: async () => ({ status }),
      },
    ).default;
    if (status)
      await assert.rejects(handler({ context: {} }), { statusCode: 503 });
    else await handler({ context: {} });
    assert.equal(updates, status ? 0 : 1);
  }
});

test("repeated cron invocation reports deduplication rather than an empty result", async () => {
  let sends = 0;
  const { sendMedicationPushReminders } = reminders(async () => {
    sends++;
    return true;
  });
  const first = await sendMedicationPushReminders(pets);
  const second = await sendMedicationPushReminders(pets);
  assert.equal(sends, 2);
  assert.ok(first.every((entry) => entry.status === "accepted"));
  assert.equal(second.length, 2);
  assert.ok(
    second.every((entry) => entry.status === "already_processed_today"),
  );
});

test("push reports missing subscriptions and absence of due medication", async () => {
  const { sendMedicationPushReminders } = reminders(async () => {
    throw new Error("must not send");
  });
  assert.equal(
    (await sendMedicationPushReminders([]))[0].status,
    "no_due_medications",
  );
  assert.equal(
    (
      await sendMedicationPushReminders([
        { ...pets[0], owner: [{ pushSubscriptions: [] }] },
      ])
    )[0].status,
    "no_subscriptions",
  );
});

test("real push reminder flow still sends with email globally disabled", async () => {
  let sends = 0;
  const push = reminders(async () => {
    sends++;
    return true;
  });
  const handler = load(
    "../server/api/medications/notifications.get.js",
    {
      "~~/server/utils/medicationsNotfications": {
        getAllMedicationsNotifications: async () => [
          {
            ...pets[0],
            owner: pets[0].owner.map((owner) => ({
              ...owner,
              wantsRemindersMails: true,
              email: "test@example.com",
            })),
          },
        ],
      },
      "~~/server/utils/push-reminders": {
        sendMedicationPushReminders: push.sendMedicationPushReminders,
      },
      "~~/server/mails/medications-reminder": {},
      "~~/server/utils/resend": {
        sendEmail: async () => {
          throw new Error("must not send email");
        },
      },
      "~~/server/utils/email-reminders": {
        isEmailRemindersEnabled: async () => false,
      },
    },
    {
      createError,
      defineEventHandler: (handler) => handler,
      getHeader: () => "secret",
      process: { env: { CRON_SECRET: "secret" } },
    },
  ).default;
  const first = await handler({});
  assert.equal(sends, 2);
  assert.equal(
    first.filter(
      (entry) => entry.channel === "push" && entry.status === "accepted",
    ).length,
    2,
  );
  assert.ok(
    first.some(
      (entry) => entry.channel === "email" && entry.status === "disabled",
    ),
  );
  const second = await handler({});
  assert.equal(sends, 2);
  assert.equal(
    second.filter((entry) => entry.status === "already_processed_today").length,
    2,
  );
});

test("generic push payload carries the title, body and internal destination", async () => {
  const messages = [];
  const { sendPush } = load(
    "../server/utils/push.ts",
    {
      "./prisma": { prisma: {} },
      "web-push": {
        sendNotification: async (_subscription, payload) => {
          messages.push(JSON.parse(payload));
        },
      },
    },
    {
      createError,
      useRuntimeConfig: () => ({
        public: { vapidPublicKey: "public" },
        vapidPrivateKey: "private",
        vapidSubject: "mailto:a@example.com",
      }),
    },
  );
  const subscription = {
    id: "device",
    endpoint: "https://fcm.googleapis.com/a",
    p256dh: "key",
    auth: "auth",
  };
  await sendPush(subscription, {
    title: "Weight update",
    body: "New entry",
    url: "/poids?petId=1#history",
  });
  assert.deepEqual(messages[0], {
    title: "Weight update",
    body: "New entry",
    url: "/poids?petId=1#history",
  });
  await sendPush(subscription, { body: "Hello", url: "https://evil.example/" });
  assert.deepEqual(messages[1], { title: "PetCare", body: "Hello", url: "/" });
  await sendPush(subscription, "Legacy reminder");
  assert.equal(messages[2].url, "/medicaments");
});

test("user push targets only their devices and isolates transport errors", async () => {
  const deleted = [];
  const { sendUserPush } = load(
    "../server/utils/push.ts",
    {
      "./prisma": {
        prisma: {
          pushSubscription: {
            findMany: async ({ where }) => {
              assert.equal(where.userId, "recipient");
              return ["ok", "expired", "failed"].map((id) => ({
                id,
                endpoint: `https://fcm.googleapis.com/${id}`,
                p256dh: "key",
                auth: "auth",
              }));
            },
            deleteMany: async ({ where }) => {
              deleted.push(where.id);
            },
          },
        },
      },
      "web-push": {
        sendNotification: async (subscription) => {
          if (subscription.endpoint.endsWith("expired"))
            throw Object.assign(new Error("expired"), { statusCode: 410 });
          if (subscription.endpoint.endsWith("failed"))
            throw Object.assign(new Error("unavailable"), { statusCode: 503 });
        },
      },
    },
    {
      createError,
      useRuntimeConfig: () => ({
        public: { vapidPublicKey: "public" },
        vapidPrivateKey: "private",
        vapidSubject: "mailto:a@example.com",
      }),
      console: { error: () => {} },
    },
  );
  const results = await sendUserPush("recipient", {
    body: "Hello",
    url: "/poids",
  });
  assert.deepEqual(
    Array.from(results, (result) => result.status),
    ["accepted", "expired", "failed"],
  );
  assert.deepEqual(deleted, ["expired"]);
});

test("user push with no subscriptions returns no deliveries, disabled feature prevents lookup", async () => {
  let enabled = true;
  let lookups = 0;
  const { sendUserPush } = load(
    "../server/utils/push.ts",
    {
      "./featureEnabled": { isFeatureEnabled: async () => ({ enabled }) },
      "./prisma": {
        prisma: {
          pushSubscription: {
            findMany: async () => {
              lookups++;
              return [];
            },
          },
        },
      },
      "web-push": {},
    },
    { createError },
  );
  assert.equal((await sendUserPush("recipient", { body: "Hello" })).length, 0);
  enabled = false;
  await assert.rejects(sendUserPush("recipient", { body: "Hello" }), {
    statusCode: 503,
  });
  assert.equal(lookups, 1);
});

test("notification destinations reject external, protocol-relative and malformed paths", () => {
  const { pushNotificationPath, normalizePushNotification } = load(
    "../shared/utils/push-notification.ts",
    {},
  );
  for (const url of [
    "https://evil.example/",
    "//evil.example/",
    "/\\evil.example/",
    "javascript:alert(1)",
    "relative",
    null,
    42,
  ])
    assert.equal(pushNotificationPath(url), "/");
  assert.equal(
    pushNotificationPath("/poids?petId=1#history"),
    "/poids?petId=1#history",
  );
  assert.equal(
    normalizePushNotification(null, "/medicaments").url,
    "/medicaments",
  );
});

function worker(
  clients = { matchAll: async () => [], openWindow: async () => {} },
) {
  const listeners = {};
  const shown = [];
  const self = {
    __WB_MANIFEST: [],
    location: { origin: "https://petcare.example" },
    skipWaiting: () => {},
    clients,
    registration: {
      showNotification: async (title, options) => {
        shown.push({ title, ...options });
      },
    },
    addEventListener: (name, handler) => {
      listeners[name] = handler;
    },
  };
  load(
    "../app/sw.ts",
    {
      "workbox-precaching": {
        precacheAndRoute: () => {},
        cleanupOutdatedCaches: () => {},
      },
      "workbox-core": { clientsClaim: () => {} },
    },
    { self },
  );
  return { listeners, shown };
}

test("worker renders generic notifications and preserves legacy or invalid payload fallback", async () => {
  const { listeners, shown } = worker();
  for (const json of [
    () => ({ title: "Weight", body: "Entry", url: "/poids" }),
    () => ({ body: "Old reminder" }),
    () => {
      throw new Error("invalid JSON");
    },
  ]) {
    let pending;
    listeners.push({
      data: { json },
      waitUntil: (promise) => {
        pending = promise;
      },
    });
    await pending;
  }
  assert.equal(shown[0].title, "Weight");
  assert.equal(shown[0].data.url, "/poids");
  assert.equal(shown[1].data.url, "/medicaments");
  assert.equal(shown[2].title, "PetCare");
});

test("notification click navigates an existing window or opens a safe application page", async () => {
  const navigated = [];
  const opened = [];
  let focused = 0;
  for (const existing of [true, false]) {
    const { listeners } = worker({
      matchAll: async () =>
        existing
          ? [
              {
                url: "https://petcare.example/",
                navigate: async (url) => {
                  navigated.push(url);
                },
                focus: async () => {
                  focused++;
                },
              },
            ]
          : [],
      openWindow: async (url) => {
        opened.push(url);
      },
    });
    let pending;
    listeners.notificationclick({
      notification: {
        close: () => {},
        data: { url: existing ? "/poids?petId=1" : "https://evil.example/" },
      },
      waitUntil: (promise) => {
        pending = promise;
      },
    });
    await pending;
  }
  assert.deepEqual(navigated, ["https://petcare.example/poids?petId=1"]);
  assert.equal(focused, 1);
  assert.deepEqual(opened, ["https://petcare.example/medicaments"]);
});

test("broadcast paginates all subscribed devices without skipping deleted subscriptions", async () => {
  const devices = Array.from({ length: 101 }, (_, index) => {
    const id = String(index + 1).padStart(4, "0");
    return {
      id,
      endpoint: `https://fcm.googleapis.com/${id}`,
      p256dh: "key",
      auth: "auth",
    };
  });
  const requests = [];
  const sent = [];
  const deleted = [];
  const { sendAllUsersPush } = load(
    "../server/utils/push.ts",
    {
      "./prisma": {
        prisma: {
          pushSubscription: {
            findMany: async (query) => {
              requests.push(query);
              assert.equal(query.take, 100);
              assert.equal(query.orderBy.id, "asc");
              return devices
                .filter(
                  (device) => !query.where || device.id > query.where.id.gt,
                )
                .slice(0, query.take);
            },
            deleteMany: async ({ where }) => {
              deleted.push(where.id);
            },
          },
        },
      },
      "web-push": {
        sendNotification: async (device, payload) => {
          assert.equal(JSON.parse(payload).url, "/poids");
          sent.push(device.endpoint);
          if (device.endpoint.endsWith("0100"))
            throw Object.assign(new Error("expired cursor device"), {
              statusCode: 410,
            });
          if (device.endpoint.endsWith("0002"))
            throw Object.assign(new Error("unavailable"), { statusCode: 503 });
        },
      },
    },
    {
      createError,
      useRuntimeConfig: () => ({
        public: { vapidPublicKey: "public" },
        vapidPrivateKey: "private",
        vapidSubject: "mailto:a@example.com",
      }),
      console: { error: () => {} },
    },
  );
  const results = await sendAllUsersPush({
    title: "News",
    body: "Update",
    url: "/poids",
  });
  assert.equal(requests.length, 2);
  assert.equal(requests[1].where.id.gt, "0100");
  assert.equal(sent.length, 101);
  assert.equal(new Set(sent).size, 101);
  assert.equal(
    results.filter((entry) => entry.status === "accepted").length,
    99,
  );
  assert.equal(results.filter((entry) => entry.status === "expired").length, 1);
  assert.equal(results.filter((entry) => entry.status === "failed").length, 1);
  assert.deepEqual(deleted, ["0100"]);
});

test("broadcast returns an empty result without subscribers and blocks lookup while disabled", async () => {
  let enabled = true;
  let lookups = 0;
  const { sendAllUsersPush } = load(
    "../server/utils/push.ts",
    {
      "./featureEnabled": { isFeatureEnabled: async () => ({ enabled }) },
      "./prisma": {
        prisma: {
          pushSubscription: {
            findMany: async () => {
              lookups++;
              return [];
            },
          },
        },
      },
      "web-push": {},
    },
    { createError },
  );
  assert.equal((await sendAllUsersPush({ body: "News" })).length, 0);
  enabled = false;
  await assert.rejects(sendAllUsersPush({ body: "News" }), { statusCode: 503 });
  assert.equal(lookups, 1);
});

test("disabling the feature stops a broadcast before the next device", async () => {
  let enabled = true;
  let sent = 0;
  const { sendAllUsersPush } = load(
    "../server/utils/push.ts",
    {
      "./featureEnabled": { isFeatureEnabled: async () => ({ enabled }) },
      "./prisma": {
        prisma: {
          pushSubscription: {
            findMany: async () =>
              ["a", "b"].map((id) => ({
                id,
                endpoint: `https://fcm.googleapis.com/${id}`,
                p256dh: "key",
                auth: "auth",
              })),
          },
        },
      },
      "web-push": {
        sendNotification: async () => {
          sent++;
          enabled = false;
        },
      },
    },
    {
      createError,
      useRuntimeConfig: () => ({
        public: { vapidPublicKey: "public" },
        vapidPrivateKey: "private",
        vapidSubject: "mailto:a@example.com",
      }),
    },
  );
  await assert.rejects(sendAllUsersPush({ body: "News" }), { statusCode: 503 });
  assert.equal(sent, 1);
});

test("personal reminder dates replace defaults and use Paris calendar days", () => {
  const { isMedicationReminderDue: due } = load(
    "../server/utils/medicationsNotfications.ts",
    { "./prisma": { prisma: {} } },
  );
  const dose = new Date("2026-04-05T00:00:00Z");
  assert.equal(due(dose, [14, 1], new Date("2026-03-29T10:00:00Z")), false);
  assert.equal(due(dose, [7], new Date("2026-03-29T10:00:00Z")), true);
  assert.equal(due(dose, [14, 1], new Date("2026-03-22T10:00:00Z")), true);
  assert.equal(due(dose, [14, 1], new Date("2026-04-04T10:00:00Z")), true);
  assert.equal(due(dose, [], new Date("2026-04-05T10:00:00Z")), false);
  assert.equal(due(dose, [0], new Date("2026-04-04T22:30:00Z")), true);
  assert.equal(due(dose, [], new Date("2026-04-05T22:30:00Z")), true);
});

test("daily selection isolates owners, replaces defaults, and preserves empty preferences", async () => {
  const now = new Date("2026-12-20T09:00:00Z");
  const medications = [1, 2, 3].map((id) => ({
    id,
    medication: `Treatment ${id}`,
    frequencyDays: 30,
    nextDoseDate: new Date("2026-12-27T00:00:00Z"),
    reminderPreferences:
      id === 1
        ? [
            { userId: "a", daysBefore: [14, 1] },
            { userId: "b", daysBefore: [7, 1] },
          ]
        : id === 2
          ? [{ userId: "a", daysBefore: [] }]
          : [],
  }));
  const { getAllMedicationsNotifications } = load(
    "../server/utils/medicationsNotfications.ts",
    {
      "./prisma": {
        prisma: {
          pet: {
            findMany: async () => [
              {
                id: 1,
                name: "Oslo",
                owner: [{ id: "a" }, { id: "b" }],
                medications,
              },
            ],
          },
        },
      },
    },
  );
  const result = await getAllMedicationsNotifications(now);
  assert.deepEqual(
    JSON.parse(
      JSON.stringify(
        result.map((pet) => ({
          owner: pet.owner[0].id,
          medications: pet.medications.map((med) => med.id),
        })),
      ),
    ),
    [
      { owner: "a", medications: [3] },
      { owner: "b", medications: [1, 2, 3] },
    ],
  );
  assert.equal("reminderPreferences" in result[0].medications[0], false);
});

test("medication writes scope preferences to the session and preserve omitted settings", async () => {
  let body;
  let saved;
  let preferenceKey;
  let allowed = true;
  const handler = load(
    "../server/api/pets/[id]/medications/index.post.js",
    {
      "~~/server/utils/prisma": {
        prisma: {
          medication: { findFirst: async () => (allowed ? { id: 4 } : null) },
          medicationReminderPreference: {
            findUnique: async (args) => {
              preferenceKey = args.where.userId_medicationId;
              return { daysBefore: saved.at(-1) ?? [14, 1] };
            },
          },
        },
      },
      "~~/server/utils/pets": { requirePetOwner: async () => {} },
      "~~/server/utils/auth": { requireAuth: async () => {} },
      "~~/server/utils/medications": {
        updateMedicationEntry: async (...args) => {
          saved = args;
          return { id: 4 };
        },
      },
    },
    {
      defineEventHandler: (fn) => fn,
      readBody: async () => body,
      createError,
    },
  ).default;
  const event = {
    context: { params: { id: "1" }, session: { user: { id: "me" } } },
  };
  body = {
    entryId: 4,
    medication: "Treatment",
    frequencyDays: 30,
    reminderDaysBefore: [1, 14, 1],
    userId: "other",
  };
  const result = await handler(event);
  assert.equal(saved[5], "me");
  assert.equal(JSON.stringify(result.reminderDaysBefore), "[14,1]");
  assert.equal(preferenceKey.userId, "me");
  body.reminderDaysBefore = [];
  assert.equal(JSON.stringify((await handler(event)).reminderDaysBefore), "[]");
  delete body.reminderDaysBefore;
  await handler(event);
  assert.equal(saved[6], undefined);
  for (const invalid of [
    [-1],
    [1.5],
    ["7"],
    null,
    [Number.MAX_SAFE_INTEGER + 1],
  ]) {
    body.reminderDaysBefore = invalid;
    await assert.rejects(handler(event), { statusCode: 400 });
  }
  delete body.reminderDaysBefore;
  allowed = false;
  await assert.rejects(handler(event), { statusCode: 404 });
});

test("medication reads require a user and expose only their resolved alert list", async () => {
  let query;
  const { getAllMedicationsByPetId } = load("../server/utils/medications.js", {
    "./prisma": {
      prisma: {
        medication: {
          findMany: async (args) => {
            query = args;
            return [
              { id: 1, reminderPreferences: [] },
              {
                id: 2,
                reminderPreferences: [{ userId: "me", daysBefore: [] }],
              },
              {
                id: 3,
                reminderPreferences: [{ userId: "me", daysBefore: [14, 1] }],
              },
            ];
          },
        },
      },
    },
  });
  await assert.rejects(getAllMedicationsByPetId(1));
  assert.equal(query, undefined);
  const rows = await getAllMedicationsByPetId(1, "me");
  assert.equal(query.include.reminderPreferences.where.userId, "me");
  assert.equal(
    JSON.stringify(rows),
    '[{"id":1,"reminderDaysBefore":[30,7,1,0]},{"id":2,"reminderDaysBefore":[]},{"id":3,"reminderDaysBefore":[14,1]}]',
  );
});

test("customization feature fails closed and blocks preference writes", async () => {
  for (const feature of [
    async () => ({ enabled: false }),
    async () => {
      throw new Error("Unavailable");
    },
    async () => ({ enabled: true }),
  ]) {
    const service = load(
      "../server/utils/medication-reminder-customization.ts",
      {
        "./featureEnabled": { isFeatureEnabled: feature },
      },
      { createError },
    );
    const enabled = await service.isMedicationReminderCustomizationEnabled();
    if (enabled) await service.requireMedicationReminderCustomizationEnabled();
    else
      await assert.rejects(
        service.requireMedicationReminderCustomizationEnabled(),
        (error) =>
          error.statusCode === 503 &&
          error.data?.code === "MEDICATION_REMINDER_CUSTOMIZATION_DISABLED",
      );
  }
});

test("disabled customization restores default reminders even for empty preferences and keeps overdue reminders", async () => {
  const { getAllMedicationsNotifications } = load(
    "../server/utils/medicationsNotfications.ts",
    {
      "./medication-reminder-customization": {
        isMedicationReminderCustomizationEnabled: async () => false,
      },
      "./prisma": {
        prisma: {
          pet: {
            findMany: async () => [
              {
                id: 1,
                owner: [{ id: "me" }],
                medications: [
                  {
                    id: 1,
                    nextDoseDate: new Date("2026-12-27T00:00:00Z"),
                    reminderPreferences: [{ userId: "me", daysBefore: [] }],
                  },
                  {
                    id: 2,
                    nextDoseDate: new Date("2027-01-03T00:00:00Z"),
                    reminderPreferences: [{ userId: "me", daysBefore: [14] }],
                  },
                  {
                    id: 3,
                    nextDoseDate: new Date("2026-12-19T00:00:00Z"),
                    reminderPreferences: [{ userId: "me", daysBefore: [] }],
                  },
                ],
              },
            ],
          },
        },
      },
    },
  );
  for (const [date, expected] of [
    ["2026-11-27", [1]],
    ["2026-12-26", [1, 3]],
    ["2026-12-27", [1, 2, 3]],
    ["2026-12-25", [3]],
  ]) {
    const notifications = await getAllMedicationsNotifications(
      new Date(`${date}T09:00:00Z`),
    );
    assert.equal(
      JSON.stringify(notifications[0].medications.map((med) => med.id)),
      JSON.stringify(expected),
      date,
    );
  }
  const result = await getAllMedicationsNotifications(
    new Date("2026-12-20T09:00:00Z"),
  );
  assert.equal(
    JSON.stringify(result[0].medications.map((med) => med.id)),
    "[1,3]",
  );
});

test("disabled customization rejects explicit preferences but permits normal medication edits", async () => {
  let body = {
    medication: "Treatment",
    frequencyDays: 30,
    entryId: 1,
    reminderDaysBefore: [],
  };
  let writes = 0;
  const handler = load(
    "../server/api/pets/[id]/medications/index.post.js",
    {
      "~~/server/utils/medication-reminder-customization": {
        requireMedicationReminderCustomizationEnabled: async () => {
          throw createError({ statusCode: 503 });
        },
      },
      "~~/server/utils/auth": { requireAuth: async () => {} },
      "~~/server/utils/pets": { requirePetOwner: async () => {} },
      "~~/server/utils/prisma": {
        prisma: {
          medication: { findFirst: async () => ({ id: 1 }) },
          medicationReminderPreference: {
            findUnique: async () => ({ daysBefore: [14] }),
          },
        },
      },
      "~~/server/utils/medications": {
        updateMedicationEntry: async (...args) => {
          writes++;
          assert.equal(args[6], undefined);
          return { id: 1 };
        },
      },
    },
    { defineEventHandler: (fn) => fn, readBody: async () => body, createError },
  ).default;
  const event = {
    context: { params: { id: "1" }, session: { user: { id: "me" } } },
  };
  await assert.rejects(handler(event), { statusCode: 503 });
  assert.equal(writes, 0);
  delete body.reminderDaysBefore;
  const result = await handler(event);
  assert.equal(writes, 1);
  assert.equal(JSON.stringify(result.reminderDaysBefore), "[14]");
});

test("medication email labels reflect remaining Paris calendar days", () => {
  const { medicationsReminderEmail } = load(
    "../server/mails/medications-reminder.ts",
    { "./email-card": load("../server/mails/email-card.ts", {}, { URL }) },
    { process: { env: { CLIENT_URL: "https://example.com" } } },
  );
  const render = (nextDoseDate, now, extra = {}) =>
    medicationsReminderEmail({
      clientName: "Hugo",
      petName: "Oslo",
      medications: {
        name: "Bravecto",
        nextDoseDate,
        frequencyDays: 90,
        ...extra,
      },
      medicationsUrl: "https://example.com/medicaments",
      now: new Date(now),
    });
  for (const [dose, now, expected] of [
    ["2026-12-26", "2026-12-22T09:00:00Z", "Dans 4 jours"],
    ["2026-12-29", "2026-12-22T09:00:00Z", "Dans 7 jours"],
    ["2027-01-05", "2026-12-22T09:00:00Z", "Dans 14 jours"],
    ["2026-12-23", "2026-12-22T09:00:00Z", "Demain"],
    ["2026-12-22", "2026-12-22T15:00:00Z", "Aujourd’hui"],
    ["2026-12-21", "2026-12-22T09:00:00Z", "En retard"],
    ["2026-12-23", "2026-12-22T23:30:00Z", "Aujourd’hui"],
    ["2026-12-22", "2026-12-22T23:30:00Z", "En retard"],
    ["2026-03-30", "2026-03-28T23:30:00Z", "Demain"],
    ["2026-10-26", "2026-10-24T22:30:00Z", "Demain"],
  ]) {
    const html = render(dose, now);
    assert.ok(html.includes(`\n                    ${expected}\n`), expected);
    if (expected !== "Dans 7 jours") assert.ok(!html.includes("Dans 7 jours"));
  }
  const late = render("2026-12-21", "2026-12-22T09:00:00Z", { isLate: false });
  assert.ok(late.includes("En retard"));
  assert.ok(late.includes("#D4183D"));
  const parisDate = render("2026-12-25T23:30:00Z", "2026-12-22T09:00:00Z");
  assert.ok(parisDate.includes("26 décembre 2026"));
  assert.ok(parisDate.includes("Dans 4 jours"));
});
