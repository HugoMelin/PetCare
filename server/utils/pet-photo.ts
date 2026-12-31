import { randomUUID } from "node:crypto";
import { createError, getHeader, type H3Event } from "h3";
import { optimizePetPhoto } from "./pet-photo-image.mjs";

export async function readPetPayload(event: H3Event) {
  const limit = 11 * 1024 * 1024;
  const tooLarge = () =>
    createError({
      statusCode: 413,
      message: "Envoi trop volumineux : la photo est limitée à 10 Mo.",
    });
  if (Number(getHeader(event, "content-length")) > limit) throw tooLarge();
  let length = 0;
  const chunks: Buffer[] = [];
  for await (const chunk of event.node.req) {
    const bytes = Buffer.from(chunk);
    length += bytes.length;
    if (length > limit) throw tooLarge();
    chunks.push(bytes);
  }
  const bytes = Buffer.concat(chunks);
  const contentType = getHeader(event, "content-type") ?? "";
  let fields: Record<string, unknown>;
  let file: File | undefined;
  try {
    if (contentType.startsWith("multipart/form-data")) {
      const form = await new Response(bytes, {
        headers: { "Content-Type": contentType },
      }).formData();
      fields = {};
      for (const [key, value] of form.entries()) {
        if (key in fields || (key === "photo" && file))
          throw new Error("duplicate");
        if (key === "photo" && typeof value !== "string") file = value;
        else if (typeof value === "string") fields[key] = value;
        else throw new Error("file");
      }
    } else if (contentType.startsWith("application/json")) {
      fields = JSON.parse(bytes.toString());
      if (!fields || typeof fields !== "object" || Array.isArray(fields))
        throw new Error("body");
    } else throw new Error("content-type");
  } catch {
    throw createError({ statusCode: 400, message: "Formulaire invalide." });
  }
  const action = fields.photoAction ?? "keep";
  if (
    typeof action !== "string" ||
    !["keep", "replace", "remove"].includes(action) ||
    (action === "replace") !== Boolean(file) ||
    fields.photo !== undefined
  ) {
    throw createError({ statusCode: 400, message: "Action photo invalide." });
  }
  const data: {
    name?: string;
    type?: string;
    breed?: string | null;
    birthdate?: Date | null;
  } = {};
  for (const key of ["name", "type", "breed"] as const) {
    if (fields[key] !== undefined) {
      if (key === "breed" && fields[key] === null) {
        data.breed = null;
        continue;
      }
      if (
        typeof fields[key] !== "string" ||
        (key !== "breed" && !fields[key].trim())
      )
        throw createError({
          statusCode: 400,
          message: "Informations de l’animal invalides.",
        });
      if (key === "breed") data.breed = (fields[key] as string) || null;
      else data[key] = fields[key] as string;
    }
  }
  if (fields.birthdate !== undefined) {
    const value = fields.birthdate;
    data.birthdate =
      value === null || value === "" ? null : new Date(String(value));
    if (data.birthdate && !Number.isFinite(data.birthdate.getTime()))
      throw createError({
        statusCode: 400,
        message: "Date de naissance invalide.",
      });
  }
  let photo;
  if (file) {
    try {
      photo = {
        content: await optimizePetPhoto(Buffer.from(await file.arrayBuffer())),
        version: randomUUID(),
      };
    } catch (error) {
      throw createError({ statusCode: 400, message: (error as Error).message });
    }
  }
  return { data, action, photo };
}
