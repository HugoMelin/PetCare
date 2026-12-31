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
    require: (name) => {
      if (!(name in imports)) throw new Error(`Unexpected import: ${name}`);
      return imports[name];
    },
    console,
    ...globals,
  });
  return exports;
}
const validation = load("../server/utils/admin/communication-validation.ts", {
  h3: {
    createError: (options) =>
      Object.assign(new Error(options.message), options),
  },
});
const { communicationEmail } = load(
  "../server/mails/communication.ts",
  { "./email-card": load("../server/mails/email-card.ts", {}, { URL }) },
  { URL },
);
const payload = (overrides = {}) => ({
  draft: false,
  requestId: "00000000-0000-4000-8000-000000000001",
  title: "Nouveautés",
  body: "Bonjour",
  audience: "custom",
  userIds: ["user-1"],
  channels: ["email"],
  scheduledAt: "",
  ...overrides,
});

test("validates audience, content, channels and dates on the server", () => {
  for (const overrides of [
    { title: " " },
    { title: "a".repeat(101) },
    { body: "a".repeat(2001) },
    { audience: "other" },
    { userIds: [] },
    { userIds: [null] },
    { channels: [] },
    { channels: ["sms"] },
    { scheduledAt: "2020-01-01T10:00:00Z" },
    { scheduledAt: "2099-01-01T10:00" },
    { draft: "true" },
  ]) {
    assert.throws(() => validation.validateCommunication(payload(overrides)), {
      statusCode: 400,
    });
  }
  assert.equal(
    validation
      .validateCommunication(
        payload({ scheduledAt: "2099-01-01T10:00:00+01:00" }),
      )
      .scheduledAt.toISOString(),
    "2099-01-01T09:00:00.000Z",
  );
  assert.equal(
    validation.validateCommunication(
      payload({ draft: true, title: "", body: "", userIds: [], channels: [] }),
    ).title,
    "Sans titre",
  );
  assert.equal(
    validation.validateCommunication(payload({ userIds: ["user-1", "user-1"] }))
      .userIds.length,
    1,
  );
});
test("email content escapes administrator input instead of executing HTML", () => {
  const html = communicationEmail(
    "<script>alert(1)</script>",
    "Bonjour\n<img src=x onerror=alert(1)>",
  );
  assert.ok(!html.includes("<script>"));
  assert.ok(!html.includes("<img"));
  assert.ok(html.includes("Bonjour<br>&lt;img"));
});
function workerHarness({
  optedIn = true,
  userExists = true,
  emailResult = { error: null },
  throwEmail = false,
  channel = "email",
  pushResults = [],
  feature = true,
} = {}) {
  let deliveryStatus = "pending";
  let sends = 0;
  let campaignStatus = "queued";
  const campaign = { id: "campaign", title: "Hello", body: "World" };
  const db = {
    adminCommunication: {
      findMany: async ({ where }) => {
        assert.ok(
          where.OR.some(
            (w) => typeof w.scheduledAt?.lte?.getTime === "function",
          ),
        );
        return [campaign];
      },
      updateMany: async () => ({ count: 1 }),
      update: async ({ data }) => {
        campaignStatus = data.status;
      },
    },
    communicationDelivery: {
      findMany: async () =>
        deliveryStatus === "pending"
          ? [{ id: "delivery", userId: "user-1", channel }]
          : [],
      updateMany: async ({ where, data }) => {
        if (!where.id || where.status !== deliveryStatus) return { count: 0 };
        deliveryStatus = data.status;
        return { count: 1 };
      },
      groupBy: async () => [{ status: deliveryStatus, _count: { _all: 1 } }],
    },
    user: {
      findUnique: async () =>
        userExists
          ? {
              id: "user-1",
              email: "user@example.com",
              emailVerified: true,
              banned: false,
              wantsCommunicationEmails: optedIn,
            }
          : null,
    },
  };
  const worker = load(
    "../server/utils/admin/communication-worker.ts",
    {
      "../prisma": { prisma: db },
      "../resend": {
        sendEmail: async () => {
          sends++;
          if (throwEmail) throw new Error("network");
          return emailResult;
        },
      },
      "../push": {
        isPushEnabled: async () => feature,
        sendUserPush: async () => {
          sends++;
          return pushResults;
        },
      },
      "../email-reminders": { isEmailRemindersEnabled: async () => feature },
      "../../mails/communication": {
        communicationEmail,
      },
    },
    { process: { env: { MAIL_FROM: "petcare@example.com" } } },
  );
  return {
    run: worker.processCommunications,
    state: () => ({ deliveryStatus, sends, campaignStatus }),
  };
}
test("workers claim atomically and never send a delivery twice", async () => {
  const worker = workerHarness();
  await Promise.all([worker.run(), worker.run()]);
  await worker.run();
  assert.equal(worker.state().sends, 1);
  assert.equal(worker.state().deliveryStatus, "accepted");
});
test("worker rechecks consent and deleted users before sending", async () => {
  for (const options of [{ optedIn: false }, { userExists: false }]) {
    const worker = workerHarness(options);
    await worker.run();
    assert.equal(worker.state().sends, 0);
    assert.equal(worker.state().deliveryStatus, "skipped");
  }
});
test("provider failures are recorded without automatic retries", async () => {
  const worker = workerHarness({
    emailResult: { error: { message: "Rejected" } },
  });
  await worker.run();
  await worker.run();
  assert.equal(worker.state().sends, 1);
  assert.equal(worker.state().deliveryStatus, "failed");
  assert.equal(worker.state().campaignStatus, "failed");
});
test("disabled feature prevents sending and missing push subscriptions are skipped", async () => {
  const disabled = workerHarness({ feature: false });
  await disabled.run();
  assert.equal(disabled.state().sends, 0);
  assert.equal(disabled.state().deliveryStatus, "failed");
  const push = workerHarness({ channel: "push" });
  await push.run();
  assert.equal(push.state().deliveryStatus, "skipped");
});

function routeHarness({
  admin = true,
  existing = null,
  users = [{ id: "user-1" }],
  draftAvailable = true,
} = {}) {
  const state = { writes: 0, deliveries: [], update: null };
  const tx = {
    adminCommunication: {
      create: async ({ data }) => {
        state.writes++;
        return { id: "communication-1", ...data };
      },
      updateMany: async ({ where, data }) => {
        assert.equal(where.status, "draft");
        state.update = data;
        return { count: draftAvailable ? 1 : 0 };
      },
      findUniqueOrThrow: async () => ({ id: "draft-1" }),
    },
    communicationDelivery: {
      createMany: async ({ data }) => {
        state.deliveries.push(...data);
      },
    },
  };
  const route = load(
    "../server/api/admin/communications.post.ts",
    {
      "../../utils/auth": {
        requireAuth: async () => ({ user: { id: "admin-1" } }),
        requireAdmin: async () => {
          if (!admin)
            throw Object.assign(new Error("Forbidden"), { statusCode: 403 });
        },
      },
      "../../utils/prisma": {
        prisma: {
          adminCommunication: { findUnique: async () => existing },
          user: { findMany: async () => users },
          $transaction: async (callback) => callback(tx),
        },
      },
      "../../utils/admin/communication-validation": validation,
      "../../utils/push": { requirePushEnabled: async () => {} },
      "../../utils/email-reminders": {
        requireEmailRemindersEnabled: async () => {},
      },
    },
    {
      defineEventHandler: (handler) => handler,
      readBody: async (event) => event.body,
      setResponseHeader: () => {},
      createError: (options) =>
        Object.assign(new Error(options.message), options),
      useRuntimeConfig: () => ({
        public: { vapidPublicKey: "test" },
        vapidPrivateKey: "test",
        vapidSubject: "test",
      }),
      process: {
        env: { MAIL_FROM: "test@example.com", MAIL_TRANSPORT: "smtp" },
      },
    },
  );
  return { run: (body) => route.default({ body }), state };
}
test("communication route requires admin access before any write", async () => {
  const route = routeHarness({ admin: false });
  await assert.rejects(() => route.run(payload()), { statusCode: 403 });
  assert.equal(route.state.writes, 0);
});
test("idempotent request returns the existing campaign without enqueuing again", async () => {
  const route = routeHarness({ existing: { id: "existing" } });
  const response = await route.run(payload());
  assert.equal(response.id, "existing");
  assert.equal(route.state.writes, 0);
  assert.equal(route.state.deliveries.length, 0);
});
test("audience is snapshotted and each selected channel is enqueued", async () => {
  const route = routeHarness({ users: [{ id: "user-1" }, { id: "user-2" }] });
  await route.run(payload({ audience: "all", channels: ["email", "push"] }));
  assert.equal(route.state.writes, 1);
  assert.equal(route.state.deliveries.length, 4);
  assert.deepEqual(
    [...new Set(route.state.deliveries.map((d) => d.userId))],
    ["user-1", "user-2"],
  );
});
test("unknown or banned selected recipients reject the entire submission", async () => {
  const route = routeHarness({ users: [] });
  await assert.rejects(() => route.run(payload()), { statusCode: 400 });
  assert.equal(route.state.writes, 0);
});
test("saving a draft does not enqueue deliveries and reusing a submitted draft is rejected", async () => {
  const draft = routeHarness();
  await draft.run(payload({ draft: true }));
  assert.equal(draft.state.writes, 1);
  assert.equal(draft.state.deliveries.length, 0);
  const editing = routeHarness();
  await editing.run(payload({ draft: true, draftId: "draft-1" }));
  assert.equal(editing.state.writes, 0);
  assert.equal(editing.state.update.status, "draft");
  const submitted = routeHarness({ draftAvailable: false });
  await assert.rejects(() => submitted.run(payload({ draftId: "draft-1" })), {
    statusCode: 409,
  });
  assert.equal(submitted.state.deliveries.length, 0);
});

test("communication plugin starts immediately, avoids overlapping runs and cleans up on close", async () => {
  let runs = 0;
  let finish;
  let scheduledTick;
  let close;
  let cleared = false;
  const plugin = load(
    "../server/plugins/communications.ts",
    {
      "../utils/admin/communication-worker": {
        processCommunications: () => {
          runs++;
          return new Promise((resolve) => {
            finish = resolve;
          });
        },
      },
    },
    {
      defineNitroPlugin: (setup) => setup,
      setInterval: (callback, interval) => {
        assert.equal(interval, 15000);
        scheduledTick = callback;
        return { unref() {} };
      },
      clearInterval: () => {
        cleared = true;
      },
    },
  );
  plugin.default({
    hooks: {
      hook: (name, callback) => {
        assert.equal(name, "close");
        close = callback;
      },
    },
  });
  assert.equal(runs, 1);
  scheduledTick();
  assert.equal(runs, 1);
  finish();
  await new Promise((resolve) => setImmediate(resolve));
  scheduledTick();
  assert.equal(runs, 2);
  const closing = close();
  assert.equal(cleared, true);
  finish();
  await closing;
});

test("communication email personalizes the greeting and links to account preferences safely", () => {
  const html = communicationEmail("Une nouveauté", "Ligne 1\r\nLigne 2", {
    clientName: "<Camille>",
    appUrl: "https://petcare.example/app",
  });
  assert.ok(html.startsWith("<!doctype html>"));
  assert.ok(html.includes("Bonjour &lt;Camille&gt;,"));
  assert.ok(html.includes("Ligne 1<br>Ligne 2"));
  assert.ok(html.includes('href="https://petcare.example/parametres"'));
  for (const appUrl of ["javascript:alert(1)", "invalid-url", undefined]) {
    const fallback = communicationEmail("Titre", "Message", { appUrl });
    assert.ok(!fallback.includes("href="));
    assert.ok(fallback.includes("paramètres de votre compte"));
  }
});
