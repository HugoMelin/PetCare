const escapeReminderHtml = (value: string) =>
  value.replace(
    /[&<>"']/g,
    (character) =>
      ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#039;",
      })[character]!,
  );

export function personalReminderEmail(input: {
  title: string;
  petName: string;
  dateLabel: string;
  notes: string;
  clientName: string;
  appUrl?: string;
}) {
  const escape = escapeReminderHtml;
  let link = "";
  try {
    const url = new URL("/rappels", input.appUrl);
    if (["https:", "http:"].includes(url.protocol))
      link = `<p><a href="${escape(url.href)}" style="color:#269394">Gérer mes rappels</a></p>`;
  } catch {
    /* The content remains useful without a public URL. */
  }
  return `<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>${escape(input.title)}</title></head>
<body style="margin:0;padding:24px;background:#f8fafc;font-family:Arial,sans-serif;color:#111827">
<main style="max-width:600px;margin:auto;background:white;padding:28px;border-radius:8px">
<p style="color:#269394;font-weight:bold">PetCare — Mes rappels</p>
<h1 style="font-size:24px">${escape(input.title)}</h1>
<p>Bonjour ${escape(input.clientName)},</p><p>Votre rendez-vous pour <strong>${escape(input.petName)}</strong> est prévu le <strong>${escape(input.dateLabel)}</strong>.</p>
${input.notes ? `<p>${escape(input.notes).replace(/\r\n|\r|\n/g, "<br>")}</p>` : ""}
${link}<p style="font-size:12px;color:#6b7280">Vous recevez cet e-mail pour un rappel personnel que vous avez créé. Vous pouvez l’annuler dans Mes rappels ou désactiver les rappels par e-mail dans les paramètres de votre compte.</p>
</main></body></html>`;
}
