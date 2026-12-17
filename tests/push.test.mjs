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
    require: (name) => (name in imports ? imports[name] : require(name)),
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
