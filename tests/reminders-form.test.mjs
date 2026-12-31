import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import ts from "typescript";
import { parse, compileScript } from "@vue/compiler-sfc";
import * as vue from "vue";

// Exercise the real form's setup and watchers with Vue's renderer, without a DOM.
const filename = new URL(
  "../app/components/rappels/ReminderFormDialog.vue",
  import.meta.url,
);
const { descriptor } = parse(readFileSync(filename, "utf8"));
const compiled = ts.transpileModule(
  compileScript(descriptor, { id: "reminder-form-test" }).content,
  {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
    },
  },
).outputText;
const flush = async () => {
  await vue.nextTick();
  await new Promise((resolve) => setImmediate(resolve));
};
const reminder = {
  id: "reminder",
  title: "Vétérinaire",
  petId: "1",
  scheduledAt: new Date(Date.now() + 4 * 86400000).toISOString(),
  timeZone: "Europe/Paris",
  notes: "Carnet",
  noticeMinutes: [60],
  channels: ["email"],
  cancelled: false,
  canManage: true,
  isShared: true,
  creator: { id: "creator", name: "Camille" },
  recipients: [{ id: "recipient", name: "Alex" }],
};
function mountForm(fetch, initial = {}) {
  const exports = {};
  vm.runInNewContext(compiled, {
    exports,
    require: (name) => {
      if (name === "vue") return vue;
      if (name.startsWith("~/components/ui/")) return {};
      throw new Error(`Unexpected import: ${name}`);
    },
    ref: vue.ref,
    reactive: vue.reactive,
    computed: vue.computed,
    watch: vue.watch,
    $fetch: fetch,
  });
  const component = exports.default;
  let form;
  const setup = component.setup;
  component.setup = (props, context) => {
    form = setup(props, context);
    return () => null;
  };
  const saved = [];
  const props = vue.reactive({
    open: false,
    pets: [
      { id: "1", name: "Oslo", type: "dog" },
      { id: "2", name: "Milo", type: "cat" },
    ],
    onSave: (value) => saved.push(value),
    ...initial,
  });
  const renderer = vue.createRenderer({
    createComment: () => ({}),
    createText: () => ({}),
    createElement: () => ({}),
    insert() {},
    remove() {},
    setText() {},
    setElementText() {},
    patchProp() {},
    parentNode: () => null,
    nextSibling: () => null,
  });
  const app = renderer.createApp({
    setup: () => () => vue.h(component, props),
  });
  app.mount({});
  return { form, props, saved, unmount: () => app.unmount() };
}

test("opening an existing reminder preserves recipients and changing animal clears them", async (t) => {
  const requests = [];
  const harness = mountForm(
    async (path) => {
      requests.push(path);
      return [{ id: "recipient", name: "Alex" }];
    },
    { reminder },
  );
  t.after(harness.unmount);
  harness.props.open = true;
  await flush();
  assert.deepEqual(Array.from(harness.form.form.recipientIds), ["recipient"]);
  assert.equal(requests[0], "/api/pets/1/owners");
  harness.form.form.petId = "2";
  await flush();
  assert.deepEqual(Array.from(harness.form.form.recipientIds), []);
  assert.equal(requests[1], "/api/pets/2/owners");
});

test("stale owner responses cannot overwrite the selected animal or allow saving while loading", async (t) => {
  const requests = [];
  const harness = mountForm(
    (path) => new Promise((resolve) => requests.push({ path, resolve })),
    { open: true, reminder },
  );
  t.after(harness.unmount);
  await flush();
  harness.form.save();
  assert.equal(harness.saved.length, 0);
  harness.form.form.petId = "2";
  await flush();
  requests[1].resolve([{ id: "other", name: "Lou" }]);
  await flush();
  requests[0].resolve([{ id: "recipient", name: "Alex" }]);
  await flush();
  assert.equal(harness.form.owners.value[0].id, "other");
  harness.form.form.recipientIds = ["other"];
  harness.form.save();
  assert.equal(harness.saved.length, 1);
  assert.equal(harness.saved[0].petId, "2");
  assert.deepEqual(Array.from(harness.saved[0].recipientIds), ["other"]);
});

test("failed owner loading preserves selected recipients and blocks a false success", async (t) => {
  const harness = mountForm(
    async () => {
      throw new Error("Unavailable");
    },
    { open: true, reminder },
  );
  t.after(harness.unmount);
  await flush();
  assert.ok(harness.form.ownersError.value);
  harness.form.save();
  assert.equal(harness.saved.length, 0);
  assert.deepEqual(Array.from(harness.form.form.recipientIds), ["recipient"]);
});

test("an animal without other owners can keep a private reminder", async (t) => {
  const harness = mountForm(async () => [], {
    open: true,
    reminder: { ...reminder, isShared: false, recipients: [] },
  });
  t.after(harness.unmount);
  await flush();
  harness.form.save();
  assert.equal(harness.saved.length, 1);
  assert.deepEqual(Array.from(harness.saved[0].recipientIds), []);
});
