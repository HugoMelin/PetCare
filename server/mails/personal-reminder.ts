import {
  emailCard,
  escapeEmailHtml as escapeHtml,
  emailUrl,
} from "./email-card";

export function personalReminderEmail(input: {
  title: string;
  petName: string;
  dateLabel: string;
  notes: string;
  clientName: string;
  appUrl?: string;
  sharedBy?: string;
  sharingNotification?: boolean;
}) {
  const escape = escapeHtml;
  const remindersUrl = emailUrl("/rappels", input.appUrl);
  const settingsUrl = emailUrl("/parametres", input.appUrl);
  const heading = input.sharingNotification
    ? "Un rappel partagé avec vous"
    : "Rappel pour votre animal";
  const introduction =
    input.sharingNotification && input.sharedBy
      ? `<strong>${escape(input.sharedBy)}</strong> a partagé un rappel pour votre animal <strong>${escape(input.petName)}</strong>.`
      : `Voici le rappel prévu pour <strong style="color:#030213;">${escape(input.petName)}</strong>.`;

  return emailCard({
    title: input.title,
    heading,
    bodyRows: `
        <tr>
          <td style="padding:28px 24px 8px;background-color:#FFFFFF;border-left:1px solid #E5E7EB;border-right:1px solid #E5E7EB;">
            <p style="margin:0 0 12px;font-size:16px;line-height:24px;">Bonjour ${escape(input.clientName)},</p>
            <p style="margin:0;color:#4B5563;font-size:16px;line-height:24px;word-break:break-word;overflow-wrap:anywhere;">${introduction}</p>
          </td>
        </tr>

        <tr>
          <td style="padding:16px 24px 8px;background-color:#FFFFFF;border-left:1px solid #E5E7EB;border-right:1px solid #E5E7EB;">
            <table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="width:100%;border-collapse:collapse;">
              <tr>
                <td style="padding:0 0 12px;">
                  <table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="width:100%;border-collapse:collapse;border:1px solid #E5E7EB;border-radius:8px;background-color:#FFFFFF;">
                    <tr>
                      <td style="padding:16px 16px 10px;">
                        <p style="margin:0;color:#030213;font-size:18px;line-height:26px;font-weight:700;word-break:break-word;overflow-wrap:anywhere;">${escape(input.title)}</p>
                      </td>
                      <td style="padding:16px 16px 10px;text-align:right;vertical-align:top;">
                        <span style="display:inline-block;padding:4px 10px;border-radius:999px;background-color:#E8F6F6;color:#269394;font-size:13px;line-height:18px;font-weight:700;">${input.sharedBy ? "Partagé" : "Rappel"}</span>
                      </td>
                    </tr>
                    <tr>
                      <td colspan="2" style="padding:10px 16px 16px;border-top:1px solid #F0F1F3;">
                        <p style="margin:0 0 6px;color:#717182;font-size:14px;line-height:20px;">Date du rappel</p>
                        <p style="margin:0;color:#030213;font-size:16px;line-height:24px;font-weight:700;">${escape(input.dateLabel)}</p>
                      </td>
                    </tr>
                    ${
                      input.notes
                        ? `<tr>
                      <td colspan="2" style="padding:0 16px 16px;color:#4B5563;">
                        <p style="margin:0 0 6px;color:#717182;font-size:14px;line-height:20px;">Notes</p>
                        <p style="margin:0;font-size:14px;line-height:20px;word-break:break-word;overflow-wrap:anywhere;">${escape(input.notes).replace(/\r\n|\r|\n/g, "<br>")}</p>
                      </td>
                    </tr>`
                        : ""
                    }
                    ${
                      input.sharedBy && !input.sharingNotification
                        ? `<tr>
                      <td colspan="2" style="padding:0 16px 16px;color:#4B5563;">
                        <p style="margin:0;font-size:14px;line-height:20px;">Partagé par <strong>${escape(input.sharedBy)}</strong></p>
                      </td>
                    </tr>`
                        : ""
                    }
                  </table>
                </td>
              </tr>
            </table>
          </td>
        </tr>
`,
    footerHtml: `<p style="margin:0;color:#717182;font-size:13px;line-height:20px;">${input.sharedBy ? "Vous recevez cet e-mail pour un rappel partagé avec vous. Seul son créateur peut le modifier ou l’annuler." : "Vous recevez cet e-mail pour un rappel personnel que vous avez créé. Vous pouvez l’annuler dans Mes rappels."}</p>
            <p style="margin:0;color:#717182;font-size:13px;line-height:20px;">Ce mail est envoyé automatiquement par PetCare, veuillez ne pas y répondre.</p>
            <p style="margin:0;color:#717182;font-size:13px;line-height:20px;">
              Vous pouvez modifier vos préférences de notification et vous désinscrire à ce type de mail à tout moment dans votre espace client.
              ${settingsUrl ? `<a href="${escape(settingsUrl)}" style="color:#269394;text-decoration:none;">Gérer mes notifications</a>.` : ""}
            </p>`,
    action: {
      label: input.sharedBy ? "Consulter mes rappels" : "Gérer mes rappels",
      url: remindersUrl,
    },
  });
}
