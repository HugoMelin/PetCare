import {
  emailCard,
  escapeEmailHtml as escapeHtml,
  emailUrl,
} from "./email-card";
type CommunicationEmailOptions = {
  clientName?: string;
  appUrl?: string;
};

export function communicationEmail(
  title: string,
  body: string,
  { clientName = "", appUrl }: CommunicationEmailOptions = {},
) {
  const safeBody = escapeHtml(body).replace(/\r\n|\r|\n/g, "<br>");
  const settingsUrl = escapeHtml(emailUrl("/parametres", appUrl));

  return emailCard({
    title,
    bodyRows: `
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
`,
    footerHtml: `<p style="margin:0 0 8px;color:#717182;font-size:13px;line-height:20px;">Vous recevez cet email car vous avez activé les communications PetCare.</p>
            <p style="margin:0;color:#717182;font-size:13px;line-height:20px;">Vous pouvez les désactiver à tout moment dans les paramètres de votre compte.${settingsUrl ? ` <a href="${settingsUrl}" style="color:#269394;text-decoration:underline;">Gérer mes préférences</a>` : ""}</p>`,
  });
}
