import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Readable } from "node:stream";
import vm from "node:vm";
import ts from "typescript";
import sharp from "sharp";
import { createError } from "h3";
import {
  optimizePetPhoto,
  MAX_PHOTO_BYTES,
} from "../server/utils/pet-photo-image.mjs";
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
    Buffer,
    Response,
    console,
    require: (name) => {
      if (!(name in imports)) throw new Error(`Unexpected import: ${name}`);
      return imports[name];
    },
    ...globals,
  });
  return exports;
}
const payload = load("../server/utils/pet-photo.ts", {
  "node:crypto": { randomUUID: () => "version" },
  h3: { createError, getHeader: (event, name) => event.headers[name] },
  "./pet-photo-image.mjs": { optimizePetPhoto },
});
async function request(body, headers = {}) {
  if (body instanceof FormData) {
    const response = new Response(body);
    return {
      headers: {
        "content-type": response.headers.get("content-type"),
        ...headers,
      },
      node: { req: Readable.from([Buffer.from(await response.arrayBuffer())]) },
    };
  }
  return {
    headers: { "content-type": "application/json", ...headers },
    node: { req: Readable.from([Buffer.from(JSON.stringify(body))]) },
  };
}
const picture = (format = "png", width = 900, height = 600) =>
  sharp({ create: { width, height, channels: 3, background: "red" } })
    .toFormat(format)
    .toBuffer();

test("JPEG, PNG and WebP become square WebP avatars without upscaling or metadata", async () => {
  for (const format of ["jpeg", "png", "webp"]) {
    const bytes = await optimizePetPhoto(await picture(format));
    const meta = await sharp(bytes).metadata();
    assert.equal(meta.format, "webp");
    assert.equal(meta.width, 512);
    assert.equal(meta.height, 512);
    assert.equal(meta.exif, undefined);
  }
  const meta = await sharp(
    await optimizePetPhoto(await picture("png", 120, 80)),
  ).metadata();
  assert.equal(meta.width, 80);
  assert.equal(meta.height, 80);
  const rotated = await sharp(await picture("jpeg"))
    .withMetadata({ orientation: 6 })
    .toBuffer();
  const normalized = await sharp(await optimizePetPhoto(rotated)).metadata();
  assert.equal(normalized.orientation, undefined);
  assert.equal(normalized.exif, undefined);
});

test("invalid, oversized, unsupported and animated images are rejected", async () => {
  await assert.rejects(() => optimizePetPhoto(Buffer.alloc(0)), /10 Mo/);
  await assert.rejects(
    () => optimizePetPhoto(Buffer.alloc(MAX_PHOTO_BYTES + 1)),
    /10 Mo/,
  );
  await assert.rejects(
    () => optimizePetPhoto(Buffer.from("not an image")),
    /illisible/,
  );
  await assert.rejects(() => optimizePetPhoto(svgPicture()), /JPEG/);
  const gif = await picture("gif");
  await assert.rejects(() => optimizePetPhoto(gif), /Formats acceptés/);
  const first = await picture("png", 10, 10);
  const second = await sharp({
    create: { width: 10, height: 10, channels: 3, background: "blue" },
  })
    .png()
    .toBuffer();
  const animated = await sharp([first, second], { join: { animated: true } })
    .webp()
    .toBuffer();
  assert.equal((await sharp(animated, { animated: true }).metadata()).pages, 2);
  await assert.rejects(() => optimizePetPhoto(animated), /animées/);
});
function svgPicture() {
  return Buffer.from(
    '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><rect width="10" height="10" fill="red"/></svg>',
  );
}

test("JSON clients keep their photo and photo-only edits preserve other fields", async () => {
  const result = await payload.readPetPayload(await request({ name: "Oslo" }));
  assert.equal(result.action, "keep");
  assert.equal(result.data.name, "Oslo");
  const removal = await payload.readPetPayload(
    await request({ photoAction: "remove" }),
  );
  assert.equal(removal.action, "remove");
  assert.deepEqual(Object.keys(removal.data), []);
  for (const body of [
    { photoAction: "replace" },
    { photoAction: "wrong" },
    { photo: "external-url" },
    { name: "" },
    { birthdate: "bad" },
  ]) {
    await assert.rejects(() => request(body).then(payload.readPetPayload), {
      statusCode: 400,
    });
  }
});

test("multipart content is decoded from actual bytes, not its filename or MIME", async () => {
  const form = new FormData();
  form.set("photoAction", "replace");
  form.set(
    "photo",
    new Blob([await picture()], { type: "image/jpeg" }),
    "photo.jpg",
  );
  const result = await payload.readPetPayload(await request(form));
  assert.equal(result.photo.version, "version");
  assert.equal((await sharp(result.photo.content).metadata()).format, "webp");
  form.set("photo", new Blob(["bad"], { type: "image/png" }), "photo.png");
  await assert.rejects(() => request(form).then(payload.readPetPayload), {
    statusCode: 400,
  });
  form.set("photoAction", "remove");
  await assert.rejects(() => request(form).then(payload.readPetPayload), {
    statusCode: 400,
  });
});

test("body size is bounded with and without Content-Length", async () => {
  await assert.rejects(
    () =>
      request({}, { "content-length": String(12 * 1024 * 1024) }).then(
        payload.readPetPayload,
      ),
    { statusCode: 413 },
  );
  const event = {
    headers: {},
    node: {
      req: Readable.from([
        Buffer.alloc(6 * 1024 * 1024),
        Buffer.alloc(6 * 1024 * 1024),
      ]),
    },
  };
  await assert.rejects(() => payload.readPetPayload(event), {
    statusCode: 413,
  });
});

test("serialization exposes a versioned private URL without image bytes", () => {
  const serialized = photoMeta.serializePetPhoto({
    id: 2,
    name: "Oslo",
    photo: { version: "new", content: Buffer.from("private") },
  });
  assert.equal(serialized.photoUrl, "/api/pets/2/photo?v=new");
  assert.equal(serialized.photo, undefined);
  assert.equal(photoMeta.serializePetPhoto({ id: 2 }).photoUrl, null);
});

function updateHarness({
  allowed = true,
  fail = false,
  action = "replace",
} = {}) {
  let state = { name: "Oslo", photo: { version: "old" } };
  const route = load(
    "../server/api/pets/[id]/index.put.js",
    {
      "../../../utils/auth": {
        requireAuth: async () => ({ user: { id: "shared-owner" } }),
      },
      "../../../utils/pets": { requirePetOwner: async () => {} },
      "../../../utils/pet-photo": {
        readPetPayload: async () => ({
          data: {},
          action,
          photo:
            action === "replace"
              ? { version: "new", content: Buffer.from("new") }
              : undefined,
        }),
      },
      "../../../utils/pet-photo-meta.mjs": photoMeta,
      "../../../utils/prisma": {
        prisma: {
          $transaction: async (callback) => {
            const draft = structuredClone(state);
            const result = await callback({
              $queryRaw: async () => [],
              pet: {
                findFirst: async ({ where }) => {
                  assert.equal(where.OR[1].owner.some.id, "shared-owner");
                  return allowed ? { id: 2 } : null;
                },
                update: async ({ data }) => {
                  if (fail) throw new Error("database failure");
                  return { id: 2, ...draft, ...data };
                },
              },
              petPhoto: {
                upsert: async ({ update }) => {
                  draft.photo = update;
                },
                deleteMany: async () => {
                  draft.photo = null;
                },
              },
            });
            state = draft;
            return result;
          },
        },
      },
    },
    { defineEventHandler: (fn) => fn, getRouterParam: () => "2", createError },
  );
  return { run: () => route.default({}), state: () => state };
}

test("shared owners can replace/remove photos without changing other information", async () => {
  for (const action of ["replace", "remove", "keep"]) {
    const harness = updateHarness({ action });
    const pet = await harness.run();
    assert.equal(pet.name, "Oslo");
    assert.equal(
      pet.photoUrl,
      action === "remove"
        ? null
        : `/api/pets/2/photo?v=${action === "replace" ? "new" : "old"}`,
    );
  }
});

test("failed writes and revoked access preserve the old photo", async () => {
  for (const options of [{ fail: true }, { allowed: false }]) {
    const harness = updateHarness(options);
    await assert.rejects(harness.run);
    assert.equal(harness.state().photo.version, "old");
    assert.equal(harness.state().name, "Oslo");
  }
});

test("photo reads require a session and ownership, and are never publicly cached", async () => {
  for (const role of ["creator", "shared", "stranger", "anonymous"]) {
    const headers = {};
    let reads = 0;
    const route = load(
      "../server/api/pets/[id]/photo.get.ts",
      {
        "../../../utils/auth": {
          requireAuth: async () => {
            if (role === "anonymous") throw createError({ statusCode: 401 });
            return { user: { id: role } };
          },
        },
        "../../../utils/pets": {
          requirePetOwner: async (id) => {
            if (id === "stranger") throw createError({ statusCode: 403 });
          },
        },
        "../../../utils/prisma": {
          prisma: {
            petPhoto: {
              findFirst: async ({ where }) => {
                reads++;
                assert.equal(where.pet.OR[1].owner.some.id, role);
                return { content: Buffer.from("private") };
              },
            },
          },
        },
      },
      {
        defineEventHandler: (fn) => fn,
        setHeader: (_, key, value) => {
          headers[key] = value;
        },
        getRouterParam: () => "2",
        createError,
      },
    );
    if (["creator", "shared"].includes(role))
      assert.equal((await route.default({})).toString(), "private");
    else {
      await assert.rejects(() => route.default({}), {
        statusCode: role === "anonymous" ? 401 : 403,
      });
      assert.equal(reads, 0);
    }
    assert.equal(headers["Cache-Control"], "private, no-store");
  }
});

test("creation accepts an optional photo and always uses the authenticated owner", async () => {
  for (const withPhoto of [false, true]) {
    let saved;
    const route = load(
      "../server/api/pets/index.post.js",
      {
        "../../utils/auth": {
          requireAuth: async () => ({ user: { id: "session-owner" } }),
        },
        "../../utils/pet-photo": payload,
        "../../utils/pet-photo-meta.mjs": photoMeta,
        "../../utils/prisma": {
          prisma: {
            $transaction: async (callback) =>
              callback({
                pet: {
                  create: async ({ data }) => {
                    saved = data;
                    return {
                      id: 8,
                      name: data.name,
                      photo: data.photo?.create ?? null,
                    };
                  },
                },
              }),
          },
        },
      },
      {
        defineEventHandler: (fn) => fn,
        setResponseStatus: () => {},
        createError,
      },
    );
    let body = { name: "Oslo", createdByUserId: "spoofed" };
    if (withPhoto) {
      body = new FormData();
      body.set("name", "Oslo");
      body.set("photoAction", "replace");
      body.set("photo", new Blob([await picture()]), "dog.png");
    }
    const result = await route.default(await request(body));
    assert.equal(saved.createdByUserId, "session-owner");
    assert.equal(saved.owner.connect.id, "session-owner");
    assert.equal(
      result.photoUrl,
      withPhoto ? "/api/pets/8/photo?v=version" : null,
    );
    assert.equal(result.photo, undefined);
  }
});

test("JPEG dimensions beyond 50 megapixels are rejected before decoding", async () => {
  const jpeg = Buffer.from(await picture("jpeg", 10, 10));
  const frame = jpeg.indexOf(Buffer.from([0xff, 0xc0]));
  assert.ok(frame > 0);
  jpeg.writeUInt16BE(8000, frame + 5);
  jpeg.writeUInt16BE(7000, frame + 7);
  const dimensions = await sharp(jpeg, { limitInputPixels: false }).metadata();
  assert.equal(dimensions.width * dimensions.height, 56_000_000);
  await assert.rejects(() => optimizePetPhoto(jpeg), /50 mégapixels/);
});
