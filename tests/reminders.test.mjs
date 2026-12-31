import * as photoMeta from "../server/utils/pet-photo-meta.mjs";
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
const createError = (options) =>
  Object.assign(new Error(options.message), options);
const validation = load("../server/utils/reminders/validation.ts", {
  h3: { createError },
});
const now = new Date("2030-03-30T12:00:00Z");
const payload = (overrides = {}) => ({
  title: " Vétérinaire ",
  notes: "Carnet de santé",
  petId: "12",
  scheduledAt: "2030-03-31T14:00:00+02:00",
  timeZone: "Europe/Paris",
  noticeMinutes: [1440, 60],
  channels: ["email", "push"],
  ...overrides,
});

test("server rejects malformed reminders, unsupported channels, dates and delays", () => {
  for (const body of [
    null,
    [],
    ...[
      { title: " " },
      { title: "x".repeat(91) },
      { notes: "x".repeat(5001) },
      { petId: "12oops" },
      { petId: 12 },
      { petId: "0" },
      { scheduledAt: "2030-03-31T14:00:00" },
      { scheduledAt: "invalid" },
      { scheduledAt: "2030-02-30T10:00:00Z" },
      { scheduledAt: "2030-04-31T10:00:00Z" },
      { scheduledAt: "2020-01-01T10:00:00Z" },
      { timeZone: "invalid/zone" },
      { noticeMinutes: [] },
      { noticeMinutes: ["60"] },
      { noticeMinutes: [-1] },
      { noticeMinutes: [12] },
      { channels: [] },
      { channels: ["sms"] },
    ].map(payload),
  ])
    assert.throws(() => validation.validateReminder(body, now), {
      statusCode: 400,
    });
});
test("dates preserve the supplied instant across daylight saving, arrays are deduplicated", () => {
  const input = validation.validateReminder(
    payload({ channels: ["push", "push"], noticeMinutes: [60, 60] }),
    now,
  );
  assert.equal(input.scheduledAt.toISOString(), "2030-03-31T12:00:00.000Z");
  assert.equal(input.title, "Vétérinaire");
  assert.equal(input.petId, 12);
  assert.deepEqual(Array.from(input.channels), ["push"]);
  assert.deepEqual(Array.from(input.noticeMinutes), [60]);
});
test("schedule only includes future alerts, one per delay and channel", () => {
  const input = validation.validateReminder(
    payload({ noticeMinutes: [1440, 60, 15, 0] }),
    now,
  );
  const schedule = validation.reminderSchedule("reminder", 2, input, now);
  assert.equal(schedule.length, 6);
  assert.ok(schedule.every((row) => row.dueAt > now && row.revision === 2));
  assert.equal(schedule.filter((row) => row.noticeMinutes === 0).length, 2);
});
test("an appointment too soon for every selected alert is rejected", () => {
  assert.throws(
    () =>
      validation.validateReminder(
        payload({ scheduledAt: "2030-03-30T12:10:00Z" }),
        now,
      ),
    { statusCode: 400 },
  );
  assert.doesNotThrow(() =>
    validation.validateReminder(
      payload({ scheduledAt: "2030-03-30T12:10:00Z", noticeMinutes: [0] }),
      now,
    ),
  );
  const historical = validation.validateReminder(
    payload({ scheduledAt: "2020-01-01T12:00:00Z" }),
    now,
    true,
  );
  assert.equal(validation.reminderSchedule("r", 1, historical, now).length, 0);
});

const { personalReminderEmail } = load(
  "../server/mails/personal-reminder.ts",
  {},
  { URL },
);
test("personal reminder email escapes all user content and rejects non-HTTP links", () => {
  const html = personalReminderEmail({
    title: "<script>alert(1)</script>",
    petName: "<img src=x>",
    clientName: "<Camille>",
    notes: "Bonjour\n<img src=x onerror=alert(1)>",
    dateLabel: "date",
    appUrl: "javascript:alert(1)",
  });
  assert.ok(!html.includes("<script>"));
  assert.ok(!html.includes("<img"));
  assert.ok(html.includes("Bonjour<br>&lt;img"));
  assert.ok(!html.includes('href="javascript:'));
  assert.ok(
    personalReminderEmail({
      title: "RDV",
      petName: "Oslo",
      clientName: "Camille",
      notes: "",
      dateLabel: "date",
      appUrl: "https://petcare.example",
    }).includes('href="https://petcare.example/rappels"'),
  );
});

function serviceHarness({
  owner = true,
  userId = "user-1",
  sending = false,
  cancelled = false,
} = {}) {
  let row = {
    ...payload(),
    id: "reminder-1",
    userId,
    petId: 12,
    scheduledAt: new Date("2099-01-01T12:00:00Z"),
    revision: 1,
    cancelled,
  };
  let deliveries = [];
  let deleted = false;
  const tx = {
    pet: { findFirst: async () => (owner ? { id: 12 } : null) },
    reminder: {
      create: async ({ data }) => {
        row = { ...data, id: "new", revision: 1, cancelled: false };
        return row;
      },
      updateMany: async ({ where }) => {
        if (where.userId !== row.userId) return { count: 0 };
        row.revision++;
        return { count: 1 };
      },
      findUniqueOrThrow: async () => ({ ...row }),
      update: async ({ data }) => {
        row = { ...row, ...data };
        return row;
      },
      delete: async () => {
        deleted = true;
      },
    },
    reminderDelivery: {
      count: async () => (sending ? 1 : 0),
      createMany: async ({ data }) => {
        deliveries.push(...data.map((row) => ({ ...row, status: "pending" })));
      },
      updateMany: async () => {
        deliveries = deliveries.map((row) => ({ ...row, status: "cancelled" }));
      },
    },
  };
  const service = load("../server/utils/reminders/service.ts", {
    h3: { createError },
    "../prisma": {
      prisma: {
        $transaction: async (callback) => {
          const snapshot = structuredClone({ row, deliveries, deleted });
          try {
            return await callback(tx);
          } catch (error) {
            ({ row, deliveries, deleted } = snapshot);
            throw error;
          }
        },
      },
    },
    "./validation": validation,
  });
  return { service, state: () => ({ row, deliveries, deleted }) };
}
const future = () => payload({ scheduledAt: "2099-01-01T12:00:00Z" });
test("creation checks animal access and atomically enqueues its deliveries", async () => {
  const harness = serviceHarness();
  const item = await harness.service.createReminder("user-1", future());
  assert.equal(item.petId, "12");
  assert.equal(harness.state().deliveries.length, 4);
  const denied = serviceHarness({ owner: false });
  await assert.rejects(
    () => denied.service.createReminder("user-1", future()),
    { statusCode: 403 },
  );
  assert.equal(denied.state().deliveries.length, 0);
});
test("a different owner of the same animal cannot modify, cancel or delete a personal reminder", async () => {
  for (const name of ["updateReminder", "cancelReminder", "deleteReminder"]) {
    const harness = serviceHarness({ userId: "someone-else" });
    await assert.rejects(
      () => harness.service[name]("user-1", "reminder-1", future()),
      { statusCode: 404 },
    );
    assert.equal(harness.state().row.revision, 1);
    assert.equal(harness.state().deleted, false);
  }
});
test("an in-flight delivery blocks edits and destructive changes without committing a new revision", async () => {
  for (const name of ["updateReminder", "cancelReminder", "deleteReminder"]) {
    const harness = serviceHarness({ sending: true });
    await assert.rejects(
      () => harness.service[name]("user-1", "reminder-1", future()),
      { statusCode: 409 },
    );
    assert.equal(harness.state().row.revision, 1);
  }
});
test("editing replaces pending schedules; cancellation and deletion remove future sends", async () => {
  const harness = serviceHarness();
  await harness.service.updateReminder("user-1", "reminder-1", future());
  await harness.service.updateReminder(
    "user-1",
    "reminder-1",
    payload({ ...future(), noticeMinutes: [60], channels: ["push"] }),
  );
  assert.equal(
    harness.state().deliveries.filter((d) => d.status === "pending").length,
    1,
  );
  assert.equal(harness.state().row.revision, 3);
  await harness.service.cancelReminder("user-1", "reminder-1");
  assert.equal(harness.state().row.cancelled, true);
  assert.ok(harness.state().deliveries.every((d) => d.status === "cancelled"));
  await harness.service.updateReminder("user-1", "reminder-1", future());
  assert.ok(harness.state().deliveries.every((d) => d.status === "cancelled"));
  await harness.service.deleteReminder("user-1", "reminder-1");
  assert.equal(harness.state().deleted, true);
});

function workerHarness(options = {}) {
  let status = options.initialStatus ?? "pending";
  let personalFeature = options.personalFeature ?? true;
  let databaseCalls = 0;
  let sends = 0;
  let finish;
  const reminder = {
    id: "reminder",
    revision: 1,
    cancelled: false,
    title: "Visite",
    notes: "Carnet",
    timeZone: "Europe/Paris",
    scheduledAt: new Date(Date.now() + (options.expired ? -3600000 : 3600000)),
    user: {
      id: "user-1",
      name: "Camille",
      email: "camille@example.com",
      emailVerified: true,
      wantsRemindersMails: true,
      banned: false,
      ...options.user,
    },
    pet: {
      name: "Oslo",
      createdByUserId: options.lostAccess ? "other" : "user-1",
      owner: [],
    },
  };
  const delivery = {
    id: "delivery",
    reminderId: "reminder",
    revision: 1,
    channel: options.channel ?? "email",
    noticeMinutes: 60,
    reminder,
  };
  const db = {
    $transaction: async (callback) => callback(db),
    reminder: {
      updateMany: async () => ({ count: options.cancelled ? 0 : 1 }),
    },
    reminderDelivery: {
      findMany: async ({ where }) => {
        databaseCalls++;
        assert.ok(where.dueAt.lte.getTime());
        return status === "pending" ? [{ ...delivery }] : [];
      },
      findUniqueOrThrow: async () => delivery,
      updateMany: async ({ where, data }) => {
        databaseCalls++;
        if (where.status !== status) return { count: 0 };
        if (!where.id && !options.stale) return { count: 0 };
        status = data.status;
        return { count: 1 };
      },
    },
  };
  const send = async () => {
    sends++;
    if (options.deferred)
      await new Promise((resolve) => {
        finish = resolve;
      });
    if (options.throws) throw new Error("provider error");
    return options.emailResult ?? { error: null };
  };
  const worker = load(
    "../server/utils/reminders/worker.ts",
    {
      "../prisma": { prisma: db },
      "./feature": {
        isPersonalRemindersEnabled: async () =>
          typeof personalFeature === "function"
            ? personalFeature()
            : personalFeature,
      },
      "../resend": { sendEmail: send },
      "../push": {
        isPushEnabled: async () => options.feature !== false,
        sendUserPush: async () => {
          await send();
          return options.pushResults ?? [];
        },
      },
      "../email-reminders": {
        isEmailRemindersEnabled: async () => options.feature !== false,
      },
      "../../mails/personal-reminder": { personalReminderEmail },
    },
    {
      process: {
        env: {
          MAIL_FROM: "petcare@example.com",
          CLIENT_URL: "https://petcare.example",
        },
      },
    },
  );
  return {
    run: worker.processReminders,
    state: () => ({ status, sends }),
    finish: () => finish?.(),
    databaseCalls: () => databaseCalls,
    setPersonalFeature: (value) => {
      personalFeature = value;
    },
  };
}
test("concurrent worker runs claim a delivery once and never resend it", async () => {
  const harness = workerHarness();
  await Promise.all([harness.run(), harness.run()]);
  await harness.run();
  assert.deepEqual(harness.state(), { status: "accepted", sends: 1 });
});
test("delivery checks account, current pet access, preferences, feature and expiry", async () => {
  for (const options of [
    { user: { banned: true } },
    { user: { emailVerified: false } },
    { user: { wantsRemindersMails: false } },
    { feature: false },
    { expired: true },
    { lostAccess: true },
  ]) {
    const harness = workerHarness(options);
    await harness.run();
    assert.deepEqual(harness.state(), { status: "skipped", sends: 0 });
  }
  const cancelled = workerHarness({ cancelled: true });
  await cancelled.run();
  assert.equal(cancelled.state().sends, 0);
});
test("provider errors and ambiguous deliveries are terminal without automatic retries", async () => {
  for (const options of [
    { throws: true },
    { emailResult: { error: { message: "rejected" } } },
  ]) {
    const harness = workerHarness(options);
    await harness.run();
    await harness.run();
    assert.deepEqual(harness.state(), { status: "failed", sends: 1 });
  }
  const stale = workerHarness({ initialStatus: "sending", stale: true });
  await stale.run();
  assert.deepEqual(stale.state(), { status: "unknown", sends: 0 });
});
test("push tracks accepted, partial, failed and unavailable devices independently of email consent", async () => {
  for (const [pushResults, expected] of [
    [[], "skipped"],
    [[{ status: "expired" }], "skipped"],
    [[{ status: "accepted" }], "accepted"],
    [[{ status: "accepted" }, { status: "failed" }], "partial"],
    [[{ status: "failed" }], "failed"],
  ]) {
    const harness = workerHarness({
      channel: "push",
      user: { wantsRemindersMails: false },
      pushResults,
    });
    await harness.run();
    assert.equal(harness.state().status, expected);
  }
});

test("all reminder routes authenticate before reading or mutating user data", async () => {
  for (const [path, name, depth] of [
    ["../server/api/reminders.post.ts", "createReminder", "../"],
    ["../server/api/reminders/[id].put.ts", "updateReminder", "../../"],
    ["../server/api/reminders/[id].delete.ts", "deleteReminder", "../../"],
    [
      "../server/api/reminders/[id]/cancel.post.ts",
      "cancelReminder",
      "../../../",
    ],
  ]) {
    let calls = 0;
    let authorized = false;
    let featureEnabled = true;
    const route = load(
      path,
      {
        [`${depth}utils/auth`]: {
          requireAuth: async () => {
            if (!authorized)
              throw createError({ statusCode: 401, message: "Unauthorized" });
            return { user: { id: "session-user" } };
          },
        },
        [`${depth}utils/reminders/feature`]: {
          requirePersonalRemindersEnabled: async () => {
            if (!featureEnabled)
              throw createError({ statusCode: 503, message: "Disabled" });
          },
        },
        [`${depth}utils/reminders/service`]: {
          [name]: async (...args) => {
            calls++;
            assert.equal(args[0], "session-user");
            return {};
          },
        },
      },
      {
        defineEventHandler: (fn) => fn,
        readBody: async () => payload(),
        getRouterParam: () => "reminder-id",
        setResponseStatus: () => {},
      },
    );
    await assert.rejects(() => route.default({}), { statusCode: 401 });
    assert.equal(calls, 0);
    authorized = true;
    featureEnabled = false;
    await assert.rejects(() => route.default({}), { statusCode: 503 });
    assert.equal(calls, 0);
    featureEnabled = true;
    await route.default({});
    assert.equal(calls, 1);
  }
});

const listQuery = load("../server/utils/reminders/list-query.ts", {
  h3: { createError },
});
function listRouteHarness({ query = {}, total = 45 } = {}) {
  const state = { reads: [], counts: [] };
  const db = {
    reminder: {
      count: ({ where }) => {
        assert.equal(where.AND[0].userId, "session-user");
        assert.equal(where.AND[0].pet.OR[0].createdByUserId, "session-user");
        const index = state.counts.length;
        state.counts.push(where);
        return [total, 41, 5, 7][index];
      },
      findMany: (options) => {
        assert.equal(options.where.AND[0].userId, "session-user");
        state.reads.push(options);
        return Array.from(
          { length: Math.min(options.take, total - options.skip) },
          (_, index) => ({ id: `row-${options.skip + index}` }),
        );
      },
    },
    pet: {
      findMany: ({ where }) => {
        assert.equal(where.OR[1].owner.some.id, "session-user");
        return [{ id: 12, name: "Oslo", type: "Chien", breed: null }];
      },
    },
  };
  const route = load(
    "../server/api/reminders.get.ts",
    {
      "../utils/auth": {
        requireAuth: async () => ({ user: { id: "session-user" } }),
      },
      "../utils/reminders/feature": {
        requirePersonalRemindersEnabled: async () => {},
      },
      "../utils/reminders/list-query": listQuery,
      "../utils/pet-photo-meta.mjs": photoMeta,
      "../utils/prisma": {
        prisma: { $transaction: (callback) => callback(db) },
      },
      "../utils/reminders/service": {
        reminderPetAccess: (id) => ({
          OR: [{ createdByUserId: id }, { owner: { some: { id } } }],
        }),
        serializeReminder: (value) => value,
      },
    },
    {
      defineEventHandler: (fn) => fn,
      setHeader: () => {},
      getQuery: () => query,
    },
  );
  return { run: () => route.default({}), state };
}
test("list route scopes rows and aggregate counts, with twenty items by default", async () => {
  const harness = listRouteHarness();
  const result = await harness.run();
  assert.equal(result.reminders.length, 20);
  assert.equal(result.pagination.pageSize, 20);
  assert.equal(result.pagination.total, 45);
  assert.equal(result.pagination.totalPages, 3);
  assert.equal(result.stats.upcoming, 41);
  assert.equal(result.pets[0].id, "12");
  assert.equal(result.pets[0].type, "dog");
  assert.equal(harness.state.reads[0].skip, 0);
  assert.equal(harness.state.reads[0].where.AND[1].cancelled, false);
});
test("all reminder tabs use backend pagination and stable date/id ordering", async () => {
  for (const tab of ["upcoming", "past", "all"]) {
    const harness = listRouteHarness({
      query: { tab, page: "2", pageSize: "10" },
    });
    const result = await harness.run();
    assert.equal(result.reminders.length, 10);
    assert.equal(result.pagination.page, 2);
    assert.equal(result.pagination.pageSize, 10);
    const options = harness.state.reads[0];
    assert.equal(options.skip, 10);
    assert.equal(options.take, 10);
    assert.equal(
      options.orderBy[0].scheduledAt,
      tab === "past" ? "desc" : "asc",
    );
    assert.equal(options.orderBy[1].id, tab === "past" ? "desc" : "asc");
    assert.equal(options.where.AND.length, tab === "all" ? 1 : 2);
    if (tab === "past")
      assert.equal(options.where.AND[1].OR[0].cancelled, true);
  }
});
test("server search filters all pages without affecting global statistics", async () => {
  const harness = listRouteHarness({
    query: { tab: "all", search: "  Oslo  " },
    total: 1,
  });
  const result = await harness.run();
  const search = harness.state.reads[0].where.AND[1].OR;
  assert.equal(search[0].title.contains, "Oslo");
  assert.equal(search[1].notes.contains, "Oslo");
  assert.equal(search[2].pet.name.contains, "Oslo");
  assert.equal(result.pagination.total, 1);
  assert.equal(result.stats.upcoming, 41);
  assert.ok(
    harness.state.counts
      .slice(1)
      .every((where) => !JSON.stringify(where).includes('"contains"')),
  );
});
test("page overflow after deletions clamps to the last page, empty results use page one", async () => {
  const overflow = listRouteHarness({ query: { page: "99" } });
  const last = await overflow.run();
  assert.equal(last.pagination.page, 3);
  assert.equal(last.reminders.length, 5);
  assert.equal(overflow.state.reads[0].skip, 40);
  const empty = await listRouteHarness({
    query: { page: "99" },
    total: 0,
  }).run();
  assert.equal(empty.pagination.page, 1);
  assert.equal(empty.pagination.totalPages, 1);
  assert.equal(empty.reminders.length, 0);
});
test("pagination validates page, size, tab and search query before database reads", async () => {
  for (const query of [
    { page: "0" },
    { page: "-1" },
    { page: "1.5" },
    { page: ["1", "2"] },
    { page: "1000001" },
    { pageSize: "0" },
    { pageSize: "101" },
    { pageSize: ["20", "50"] },
    { tab: "unknown" },
    { search: ["a", "b"] },
    { search: "x".repeat(201) },
  ]) {
    const harness = listRouteHarness({ query });
    await assert.rejects(() => harness.run(), { statusCode: 400 });
    assert.equal(harness.state.counts.length, 0);
    assert.equal(harness.state.reads.length, 0);
  }
});

test("worker plugin schedules, prevents overlapping runs and shuts down cleanly", async () => {
  let runs = 0;
  let finish;
  let tick;
  let close;
  let cleared = false;
  const plugin = load(
    "../server/plugins/reminders.ts",
    {
      "../utils/reminders/worker": {
        processReminders: () => {
          runs++;
          return new Promise((resolve) => {
            finish = resolve;
          });
        },
      },
    },
    {
      process: { env: {} },
      defineNitroPlugin: (fn) => fn,
      setInterval: (callback, delay) => {
        assert.equal(delay, 30000);
        tick = callback;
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
  tick();
  assert.equal(runs, 1);
  finish();
  await new Promise((resolve) => setImmediate(resolve));
  tick();
  assert.equal(runs, 2);
  const closing = close();
  assert.equal(cleared, true);
  finish();
  await closing;
});

test("personal reminder flag fails closed and exposes a stable disabled error", async () => {
  for (const enabled of [false, true, "error"]) {
    const feature = load(
      "../server/utils/reminders/feature.ts",
      {
        h3: { createError },
        "../featureEnabled": {
          isFeatureEnabled: async (key) => {
            assert.equal(key, "personal-reminders");
            if (enabled === "error") throw new Error("Unavailable");
            return { enabled };
          },
        },
      },
      { console: { error() {} } },
    );
    assert.equal(await feature.isPersonalRemindersEnabled(), enabled === true);
    if (enabled === true) await feature.requirePersonalRemindersEnabled();
    else
      await assert.rejects(
        () => feature.requirePersonalRemindersEnabled(),
        (error) => {
          assert.equal(error.statusCode, 503);
          assert.equal(error.data.code, "PERSONAL_REMINDERS_DISABLED");
          return true;
        },
      );
  }
});
test("disabled personal reminders leave the queue untouched and resume after reactivation", async () => {
  const harness = workerHarness({ personalFeature: false });
  await harness.run();
  assert.deepEqual(harness.state(), { status: "pending", sends: 0 });
  assert.equal(harness.databaseCalls(), 0);
  harness.setPersonalFeature(true);
  await harness.run();
  assert.deepEqual(harness.state(), { status: "accepted", sends: 1 });
});
test("switching personal reminders off after a claim releases it without sending", async () => {
  for (const stopAt of [2, 3, 4]) {
    let checks = 0;
    const harness = workerHarness({ personalFeature: () => ++checks < stopAt });
    await harness.run();
    assert.deepEqual(harness.state(), { status: "pending", sends: 0 });
    harness.setPersonalFeature(true);
    await harness.run();
    assert.deepEqual(harness.state(), { status: "accepted", sends: 1 });
  }
});
test("disabled flag blocks listing before reading reminders or animals", async () => {
  const route = load(
    "../server/api/reminders.get.ts",
    {
      "../utils/auth": { requireAuth: async () => ({ user: { id: "user" } }) },
      "../utils/reminders/feature": {
        requirePersonalRemindersEnabled: async () => {
          throw createError({ statusCode: 503, message: "Disabled" });
        },
      },
      "../utils/prisma": {
        prisma: new Proxy(
          {},
          {
            get() {
              throw new Error("Unexpected database access");
            },
          },
        ),
      },
      "../utils/reminders/service": {},
      "../utils/reminders/list-query": listQuery,
      "../utils/pet-photo-meta.mjs": photoMeta,
    },
    { defineEventHandler: (fn) => fn },
  );
  await assert.rejects(() => route.default({}), { statusCode: 503 });
});
test("page middleware redirects disabled or unavailable reminders and allows enabled access", async () => {
  for (const enabled of [true, false, "error"]) {
    const middleware = load(
      "../app/middleware/personal-reminders.ts",
      {},
      {
        defineNuxtRouteMiddleware: (fn) => fn,
        useRequestFetch: () => async (path) => {
          assert.equal(path, "/api/public/features/personal-reminders");
          if (enabled === "error") throw new Error("Unavailable");
          return { enabled };
        },
        navigateTo: (path, options) => ({ path, ...options }),
      },
    );
    const result = await middleware.default();
    if (enabled === true) assert.equal(result, undefined);
    else {
      assert.equal(result.path, "/");
      assert.equal(result.replace, true);
    }
  }
});
