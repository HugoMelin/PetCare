import { createError } from "h3";
import type { CommunicationDraft } from "~~/shared/types/admin-communication";

export function validateCommunication(value: unknown) {
  const body = value as Record<string, unknown> | null;
  const fail = (message: string): never => {
    throw createError({ statusCode: 400, message });
  };
  if (!body || typeof body !== "object") return fail("Communication invalide.");
  if (
    body.draftId !== undefined &&
    (typeof body.draftId !== "string" ||
      !body.draftId ||
      body.draftId.length > 191)
  )
    return fail("Brouillon invalide.");
  const draft = body.draft === true;
  if (typeof body.draft !== "boolean") return fail("Action invalide.");
  if (
    typeof body.requestId !== "string" ||
    !/^[a-zA-Z0-9-]{16,64}$/.test(body.requestId)
  )
    return fail("Identifiant de requête invalide.");
  if (
    typeof body.title !== "string" ||
    body.title.length > 100 ||
    typeof body.body !== "string" ||
    body.body.length > 2000
  )
    return fail("Titre ou contenu invalide.");
  if (!draft && (!body.title.trim() || !body.body.trim()))
    return fail("Renseignez le titre et le contenu.");
  if (body.audience !== "all" && body.audience !== "custom")
    return fail("Audience invalide.");
  if (
    !Array.isArray(body.userIds) ||
    body.userIds.length > 10000 ||
    body.userIds.some((id) => typeof id !== "string" || !id || id.length > 191)
  )
    return fail("Destinataires invalides.");
  if (
    !Array.isArray(body.channels) ||
    body.channels.length > 2 ||
    body.channels.some((c) => c !== "push" && c !== "email")
  )
    return fail("Canaux invalides.");
  const channels = [
    ...new Set(body.channels),
  ] as CommunicationDraft["channels"];
  const userIds =
    body.audience === "custom" ? ([...new Set(body.userIds)] as string[]) : [];
  if (
    !draft &&
    (!channels.length || (body.audience === "custom" && !userIds.length))
  )
    return fail("Choisissez un canal et des destinataires.");
  if (typeof body.scheduledAt !== "string") return fail("Date invalide.");
  const scheduledAt = body.scheduledAt ? new Date(body.scheduledAt) : null;
  if (
    scheduledAt &&
    (!/T.*(?:Z|[+-]\d{2}:\d{2})$/.test(body.scheduledAt) ||
      !Number.isFinite(scheduledAt.getTime()) ||
      (!draft && scheduledAt.getTime() <= Date.now()))
  )
    return fail("Choisissez une date future avec fuseau horaire.");
  return {
    requestId: body.requestId,
    draftId: body.draftId as string | undefined,
    draft,
    title: body.title.trim() || "Sans titre",
    body: body.body.trim(),
    audience: body.audience,
    userIds,
    channels,
    scheduledAt,
  };
}

export function communicationEmail(title: string, body: string) {
  const escape = (text: string) =>
    text.replace(
      /[&<>"']/g,
      (c) =>
        ({
          "&": "&amp;",
          "<": "&lt;",
          ">": "&gt;",
          '"': "&quot;",
          "'": "&#39;",
        })[c]!,
    );
  return `<html lang="fr"><body><h1>PetCare</h1><h2>${escape(title)}</h2><p>${escape(body).replace(/\r?\n/g, "<br>")}</p><p>L’équipe PetCare</p><p>Vous pouvez désactiver les communications par email dans les paramètres de votre compte PetCare.</p></body></html>`;
}
