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
  { "./email-card": load("../server/mails/email-card.ts", {}, { URL }) },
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
  shareSending = false,
  cancelled = false,
  recipients = [],
  failSharing = false,
  scheduledAt = new Date("2099-01-01T12:00:00Z"),
} = {}) {
  let row = {
    ...payload(),
    id: "reminder-1",
    userId,
    petId: 12,
    scheduledAt,
    revision: 1,
    cancelled,
  };
  let shares = [...recipients];
  let deliveries = [];
  let deleted = false;
  const person = (id) => ({ id, name: `Name ${id}` });
  const result = () => ({
    ...row,
    user: person(row.userId),
    recipients: shares.map((userId) => ({ userId, user: person(userId) })),
  });
  const matches = (delivery, where) =>
    Object.entries(where).every(([key, value]) => {
      if (value && typeof value === "object") {
        if (value.in) return value.in.includes(delivery[key]);
        if (value.gt) return delivery[key] > value.gt;
      }
      return delivery[key] === value;
    });
  const tx = {
    pet: {
      updateMany: async () => ({ count: 1 }),
      findFirst: async () =>
        owner
          ? {
              id: 12,
              createdByUserId: "user-1",
              owner: [{ id: "user-1" }, { id: "user-2" }, { id: "user-3" }],
            }
          : null,
    },
    reminder: {
      create: async ({ data }) => {
        const { recipients, ...fields } = data;
        shares = recipients.create.map((r) => r.userId);
        row = { ...fields, id: "new", revision: 1, cancelled: false };
        return result();
      },
      findFirst: async ({ where }) =>
        where.userId === row.userId ? { ...row } : null,
      updateMany: async ({ where, data }) => {
        if (where.userId !== row.userId || where.petId !== row.petId)
          return { count: 0 };
        row.revision += data.revision.increment;
        return { count: 1 };
      },
      findUniqueOrThrow: async () => result(),
      update: async ({ data }) => {
        const { revision, ...fields } = data;
        row = {
          ...row,
          ...fields,
          revision: row.revision + (revision?.increment ?? 0),
        };
        return result();
      },
      delete: async () => {
        deleted = true;
      },
    },
    reminderRecipient: {
      count: async () => (shareSending ? 1 : 0),
      updateMany: async () => {},
      deleteMany: async ({ where }) => {
        shares = shares.filter((id) => !where.userId.in.includes(id));
      },
      createMany: async ({ data }) => {
        if (failSharing) throw new Error("sharing unavailable");
        shares.push(...data.map((r) => r.userId));
      },
    },
    reminderDelivery: {
      count: async () => (sending ? 1 : 0),
      createMany: async ({ data }) => {
        for (const delivery of data) {
          if (
            !deliveries.some((d) =>
              [
                "reminderId",
                "revision",
                "userId",
                "noticeMinutes",
                "channel",
              ].every((key) => d[key] === delivery[key]),
            )
          ) {
            deliveries.push({ ...delivery, status: "pending" });
          }
        }
      },
      updateMany: async ({ where, data }) => {
        deliveries = deliveries.map((d) =>
          matches(d, where) ? { ...d, ...data } : d,
        );
      },
    },
  };
  const service = load("../server/utils/reminders/service.ts", {
    h3: { createError },
    "../prisma": {
      prisma: {
        $transaction: async (callback) => {
          const snapshot = structuredClone({
            row,
            deliveries,
            deleted,
            shares,
          });
          try {
            return await callback(tx);
          } catch (error) {
            ({ row, deliveries, deleted, shares } = snapshot);
            throw error;
          }
        },
      },
    },
    "./validation": validation,
  });
  return {
    service,
    state: () => ({ row, deliveries, deleted, shares }),
    serialize: (viewer) => service.serializeReminder(result(), viewer),
    markAccepted: (userId) => {
      deliveries = deliveries.map((d) =>
        d.userId === userId ? { ...d, status: "accepted" } : d,
      );
    },
  };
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
    userId: "user-1",
    recipients: options.recipient ? [{ userId: "user-2" }] : [],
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
      owner: options.recipient || options.revoked ? [{ id: "user-2" }] : [],
    },
  };
  const delivery = {
    id: "delivery",
    reminderId: "reminder",
    revision: 1,
    userId: options.recipient || options.revoked ? "user-2" : "user-1",
    user: {
      ...reminder.user,
      ...(options.recipient || options.revoked
        ? { id: "user-2", name: "Alex" }
        : {}),
    },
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
      "./sharing-notifications": {
        processReminderSharingNotifications: async () => {},
      },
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
        assert.equal(where.AND[0].OR[0].userId, "session-user");
        assert.equal(where.AND[0].OR[1].recipients.some.userId, "session-user");
        assert.equal(where.AND[0].pet.OR[0].createdByUserId, "session-user");
        const index = state.counts.length;
        state.counts.push(where);
        return [total, 41, 5, 7][index];
      },
      findMany: (options) => {
        assert.equal(options.where.AND[0].OR[0].userId, "session-user");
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

test("sharing validates IDs and only accepts other owners of the selected animal", async () => {
  for (const recipientIds of [null, "user-2", [""], [12], ["x".repeat(192)]]) {
    assert.throws(() => validation.validateRecipientIds({ recipientIds }), {
      statusCode: 400,
    });
  }
  assert.deepEqual(
    Array.from(
      validation.validateRecipientIds({ recipientIds: ["user-2", "user-2"] }),
    ),
    ["user-2"],
  );
  for (const recipientIds of [["outside"], ["user-1"]]) {
    const harness = serviceHarness();
    await assert.rejects(
      () =>
        harness.service.createReminder("user-1", { ...future(), recipientIds }),
      { statusCode: 403 },
    );
    assert.equal(harness.state().deliveries.length, 0);
  }
  const harness = serviceHarness();
  const reminder = await harness.service.createReminder("user-1", {
    ...future(),
    recipientIds: ["user-2", "user-3"],
  });
  assert.equal(reminder.isShared, true);
  assert.equal(reminder.canManage, true);
  assert.equal(reminder.recipients.length, 2);
  assert.equal(harness.state().deliveries.length, 12);
  for (const id of ["user-1", "user-2", "user-3"]) {
    assert.equal(
      harness.state().deliveries.filter((d) => d.userId === id).length,
      4,
    );
  }
});

test("recipients see creator and shared state without seeing the recipient list", () => {
  const harness = serviceHarness({ recipients: ["user-2", "user-3"] });
  const received = harness.serialize("user-2");
  assert.equal(received.canManage, false);
  assert.equal(received.isShared, true);
  assert.equal(received.creator.id, "user-1");
  assert.equal("recipients" in received, false);
  assert.equal(harness.serialize("user-1").recipients.length, 2);
});

test("share-only changes preserve revision and other participants' deliveries", async () => {
  const harness = serviceHarness();
  await harness.service.createReminder("user-1", future());
  const creatorDeliveries = structuredClone(harness.state().deliveries);
  await harness.service.updateReminder("user-1", "new", {
    ...future(),
    recipientIds: ["user-2"],
  });
  assert.equal(harness.state().row.revision, 1);
  assert.deepEqual(
    structuredClone(
      harness.state().deliveries.filter((d) => d.userId === "user-1"),
    ),
    creatorDeliveries,
  );
  assert.equal(harness.state().deliveries.length, 8);
  harness.markAccepted("user-2");
  await harness.service.updateReminder("user-1", "new", {
    ...future(),
    recipientIds: [],
  });
  await harness.service.updateReminder("user-1", "new", {
    ...future(),
    recipientIds: ["user-2"],
  });
  assert.equal(harness.state().deliveries.length, 8);
  assert.ok(
    harness
      .state()
      .deliveries.filter((d) => d.userId === "user-2")
      .every((d) => d.status === "accepted"),
  );
});

test("re-adding a recipient restores only revoked pending alerts", async () => {
  const harness = serviceHarness();
  await harness.service.createReminder("user-1", {
    ...future(),
    recipientIds: ["user-2"],
  });
  await harness.service.updateReminder("user-1", "new", {
    ...future(),
    recipientIds: [],
  });
  assert.ok(
    harness
      .state()
      .deliveries.filter((d) => d.userId === "user-2")
      .every((d) => d.status === "cancelled"),
  );
  await harness.service.updateReminder("user-1", "new", {
    ...future(),
    recipientIds: ["user-2"],
  });
  assert.equal(harness.state().deliveries.length, 8);
  assert.ok(harness.state().deliveries.every((d) => d.status === "pending"));
});

test("content edits reschedule all participants and omission preserves the sharing selection", async () => {
  const harness = serviceHarness();
  await harness.service.createReminder("user-1", {
    ...future(),
    recipientIds: ["user-2"],
  });
  await harness.service.updateReminder("user-1", "new", {
    ...future(),
    title: "Nouvel intitulé",
  });
  assert.deepEqual(Array.from(harness.state().shares), ["user-2"]);
  assert.equal(harness.state().row.revision, 2);
  const pending = harness
    .state()
    .deliveries.filter((d) => d.status === "pending");
  assert.equal(pending.length, 8);
  assert.ok(pending.every((d) => d.revision === 2));
});

test("failed sharing updates roll back recipients, content and alert changes", async () => {
  const harness = serviceHarness({ recipients: ["user-2"], failSharing: true });
  const before = structuredClone(harness.state());
  await assert.rejects(
    () =>
      harness.service.updateReminder("user-1", "reminder-1", {
        ...future(),
        title: "Changed",
        recipientIds: ["user-3"],
      }),
    /sharing unavailable/,
  );
  assert.deepEqual(harness.state(), before);
});

test("past and cancelled reminders permit withdrawal but reject new recipients", async () => {
  for (const options of [
    { cancelled: true },
    { scheduledAt: new Date("2020-01-01T12:00:00Z") },
  ]) {
    const harness = serviceHarness({ ...options, recipients: ["user-2"] });
    const input = {
      ...future(),
      scheduledAt: harness.state().row.scheduledAt.toISOString(),
    };
    await assert.rejects(
      () =>
        harness.service.updateReminder("user-1", "reminder-1", {
          ...input,
          recipientIds: ["user-2", "user-3"],
        }),
      { statusCode: 400 },
    );
    await harness.service.updateReminder("user-1", "reminder-1", {
      ...input,
      recipientIds: [],
    });
    assert.deepEqual(harness.state().shares, []);
  }
});

test("management requires current animal access even for the reminder creator", async () => {
  for (const name of ["updateReminder", "cancelReminder", "deleteReminder"]) {
    const harness = serviceHarness({ owner: false });
    await assert.rejects(
      () => harness.service[name]("user-1", "reminder-1", future()),
      { statusCode: 403 },
    );
    assert.equal(harness.state().deleted, false);
  }
});

test("changing animal requires explicit recipients and rejects owners of the previous animal", async () => {
  const harness = serviceHarness();
  await assert.rejects(
    () =>
      harness.service.updateReminder("user-1", "reminder-1", {
        ...future(),
        petId: "13",
      }),
    { statusCode: 400 },
  );
  await assert.rejects(
    () =>
      harness.service.updateReminder("user-1", "reminder-1", {
        ...future(),
        petId: "13",
        recipientIds: ["outside"],
      }),
    { statusCode: 403 },
  );
});

test("worker notifies an authorized recipient and skips revoked sharing independently", async () => {
  const recipient = workerHarness({ recipient: true });
  await recipient.run();
  assert.deepEqual(recipient.state(), { status: "accepted", sends: 1 });
  const revoked = workerHarness({ revoked: true });
  await revoked.run();
  assert.deepEqual(revoked.state(), { status: "skipped", sends: 0 });
  const optedOut = workerHarness({
    recipient: true,
    user: { wantsRemindersMails: false },
  });
  await optedOut.run();
  assert.deepEqual(optedOut.state(), { status: "skipped", sends: 0 });
});

test("sharing can change after the last alert without replaying elapsed notifications", async () => {
  const harness = serviceHarness();
  const input = {
    ...future(),
    scheduledAt: new Date(Date.now() + 30 * 60000).toISOString(),
    noticeMinutes: [60],
  };
  // Create far enough in advance, then move the fixture clock close to its deadline.
  await harness.service.createReminder("user-1", future());
  harness.state().row.scheduledAt = new Date(input.scheduledAt);
  harness.state().row.noticeMinutes = [60];
  const shared = await harness.service.updateReminder("user-1", "new", {
    ...input,
    recipientIds: ["user-2"],
  });
  assert.equal(shared.isShared, true);
  assert.equal(
    harness.state().deliveries.filter((d) => d.userId === "user-2").length,
    0,
  );
  await harness.service.updateReminder("user-1", "new", {
    ...input,
    recipientIds: [],
  });
  assert.equal(harness.state().shares.length, 0);
  await assert.rejects(
    () =>
      harness.service.updateReminder("user-1", "new", {
        ...input,
        title: "Changed",
      }),
    { statusCode: 400 },
  );
});

test("sharing owner lookup authenticates, checks animal access and returns only other owners' IDs and names", async () => {
  let authenticated = false;
  let access = true;
  let reads = 0;
  const route = load(
    "../server/api/pets/[id]/owners.get.js",
    {
      "~~/server/utils/auth": {
        requireAuth: async (event) => {
          if (!authenticated) throw createError({ statusCode: 401 });
          event.context.session = { user: { id: "creator" } };
        },
      },
      "~~/server/utils/pets": {
        isUserPetOwner: async () => access,
        getPetOwners: async () => {
          reads++;
          return [
            { id: "creator", name: "Camille", email: "private1@example.com" },
            { id: "recipient", name: "Alex", email: "private2@example.com" },
          ];
        },
      },
    },
    {
      defineEventHandler: (fn) => fn,
      getRouterParam: () => "12",
      getQuery: () => ({ forSharing: "true" }),
      setHeader() {},
      createError,
    },
  );
  await assert.rejects(() => route.default({ context: {} }), {
    statusCode: 401,
  });
  assert.equal(reads, 0);
  authenticated = true;
  access = false;
  await assert.rejects(() => route.default({ context: {} }), {
    statusCode: 403,
  });
  assert.equal(reads, 0);
  access = true;
  const result = await route.default({ context: {} });
  assert.deepEqual(JSON.parse(JSON.stringify(result)), [
    { id: "recipient", name: "Alex" },
  ]);
});

test("an in-flight share notification blocks edits, cancellation and deletion", async () => {
  for (const operation of [
    "updateReminder",
    "cancelReminder",
    "deleteReminder",
  ]) {
    const h = serviceHarness({ shareSending: true });
    await assert.rejects(
      () => h.service[operation]("user-1", "reminder-1", future()),
      { statusCode: 409 },
    );
    assert.equal(h.state().deleted, false);
    assert.equal(h.state().row.revision, 1);
  }
});
