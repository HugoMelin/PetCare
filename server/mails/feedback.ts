import { emailCard, escapeEmailHtml } from "./email-card";

export function feedbackEmail(input: {
  email: string;
  subject: string;
  message: string;
}) {
  return emailCard({
    title: "Nouveau message de feedback",
    bodyRows: `<tr>
      <td style="padding:28px 24px;background-color:#FFFFFF;border-left:1px solid #E5E7EB;border-right:1px solid #E5E7EB;">
        <p style="margin:0 0 12px;font-size:16px;line-height:24px;">Email : ${escapeEmailHtml(input.email)}</p>
        <p style="margin:0 0 16px;font-size:16px;line-height:24px;">Sujet : ${escapeEmailHtml(input.subject)}</p>
        <p style="margin:0;color:#4B5563;font-size:16px;line-height:24px;word-break:break-word;overflow-wrap:anywhere;">${escapeEmailHtml(input.message).replace(/\r\n|\r|\n/g, "<br>")}</p>
      </td>
    </tr>`,
    footerHtml:
      '<p style="margin:0;color:#717182;font-size:13px;line-height:20px;">Message envoyé depuis le formulaire de feedback PetCare. Vous pouvez répondre directement à cet e-mail pour contacter son auteur.</p>',
  });
}
