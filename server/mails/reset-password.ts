import { emailCard, escapeEmailHtml as escapeHtml } from "./email-card";
type ResetPasswordEmailParams = {
  clientName: string;
  resetUrl: string;
  expiresInMinutes: number;
};

export function resetPasswordEmail({
  clientName,
  resetUrl,
  expiresInMinutes,
}: ResetPasswordEmailParams) {
  return emailCard({
    title: "Réinitialisation de votre mot de passe",
    heading: "Un nouveau mot de passe",
    bodyRows: `
        <tr>
          <td style="padding:28px 24px 8px;background-color:#FFFFFF;border-left:1px solid #E5E7EB;border-right:1px solid #E5E7EB;">
            <p style="margin:0 0 12px;font-size:16px;line-height:24px;">Bonjour${clientName.trim() ? ` ${escapeHtml(clientName.trim())}` : ""},</p>
            <p style="margin:0;color:#4B5563;font-size:16px;line-height:24px;">Vous avez demandé à réinitialiser le mot de passe de votre compte PetCare. Cliquez sur le bouton ci-dessous pour en choisir un nouveau.</p>
          </td>
        </tr>
        <tr>
          <td style="padding:16px 24px 8px;background-color:#FFFFFF;border-left:1px solid #E5E7EB;border-right:1px solid #E5E7EB;">
            <table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="width:100%;border-collapse:collapse;">
              <tr>
                <td style="padding:16px;border-radius:8px;background-color:#E8F6F6;">
                  <p style="margin:0;color:#269394;font-size:14px;line-height:22px;font-weight:700;">Ce lien est valable pendant ${expiresInMinutes} minutes et ne peut être utilisé qu’une seule fois.</p>
                </td>
              </tr>
            </table>
          </td>
        </tr>
`,
    footerHtml: `<p style="margin:0 0 8px;color:#717182;font-size:13px;line-height:20px;">Si vous n’êtes pas à l’origine de cette demande, vous pouvez ignorer cet email. Votre mot de passe reste inchangé.</p>
            <p style="margin:0;color:#717182;font-size:13px;line-height:20px;">Ce mail est envoyé automatiquement par PetCare, veuillez ne pas y répondre.</p>`,
    action: {
      label: "Choisir un nouveau mot de passe",
      url: resetUrl,
      showFallbackLink: true,
    },
  });
}
