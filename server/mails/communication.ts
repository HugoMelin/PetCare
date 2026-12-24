type CommunicationEmailOptions = {
  clientName?: string;
  appUrl?: string;
};

const escapeHtml = (value: string) =>
  value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");

export function communicationEmail(
  title: string,
  body: string,
  { clientName = "", appUrl }: CommunicationEmailOptions = {},
) {
  const safeTitle = escapeHtml(title);
  const safeBody = escapeHtml(body).replace(/\r\n|\r|\n/g, "<br>");
  let settingsUrl = "";
  if (appUrl) {
    try {
      const url = new URL("/parametres", appUrl);
      if (["https:", "http:"].includes(url.protocol)) {
        settingsUrl = escapeHtml(url.href);
      }
    } catch {
      // Keep the preference instructions when the public URL is unavailable.
    }
  }

  return `<!doctype html>
<html lang="fr">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>${safeTitle}</title>
  </head>
  <body style="margin:0;padding:0;background-color:#F3F3F5;">
    <div style="margin:0;padding:24px 12px;background-color:#F3F3F5;">
      <table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="width:100%;max-width:640px;margin:0 auto;border-collapse:collapse;font-family:Arial,Helvetica,sans-serif;color:#030213;">
        <tr>
          <td style="padding:24px;background-color:#269394;border-radius:10px 10px 0 0;">
            <p style="margin:0 0 8px;color:#DFF5F5;font-size:14px;line-height:20px;font-weight:700;">PetCare</p>
            <h1 style="margin:0;color:#FFFFFF;font-size:26px;line-height:34px;font-weight:700;word-break:break-word;overflow-wrap:anywhere;">${safeTitle}</h1>
          </td>
        </tr>
        <tr>
          <td style="padding:28px 24px 12px;background-color:#FFFFFF;border-left:1px solid #E5E7EB;border-right:1px solid #E5E7EB;">
            <p style="margin:0 0 16px;font-size:16px;line-height:24px;">Bonjour${clientName.trim() ? ` ${escapeHtml(clientName.trim())}` : ""},</p>
            <p style="margin:0;color:#4B5563;font-size:16px;line-height:26px;word-break:break-word;overflow-wrap:anywhere;">${safeBody}</p>
          </td>
        </tr>
        <tr>
          <td style="padding:12px 24px 28px;background-color:#FFFFFF;border-left:1px solid #E5E7EB;border-right:1px solid #E5E7EB;">
            <p style="margin:0;font-size:15px;line-height:24px;font-weight:700;">L’équipe PetCare</p>
          </td>
        </tr>
        <tr>
          <td style="padding:18px 24px;background-color:#F9FAFB;border:1px solid #E5E7EB;border-radius:0 0 10px 10px;">
            <p style="margin:0 0 8px;color:#717182;font-size:13px;line-height:20px;">Vous recevez cet email car vous avez activé les communications PetCare.</p>
            <p style="margin:0;color:#717182;font-size:13px;line-height:20px;">Vous pouvez les désactiver à tout moment dans les paramètres de votre compte.${settingsUrl ? ` <a href="${settingsUrl}" style="color:#269394;text-decoration:underline;">Gérer mes préférences</a>` : ""}</p>
          </td>
        </tr>
      </table>
    </div>
  </body>
</html>`;
}
