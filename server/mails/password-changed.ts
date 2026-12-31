import { emailCard, escapeEmailHtml as escapeHtml } from "./email-card";
type PasswordChangedEmailParams = {
  clientName: string;
  recoveryUrl: string;
};

export function passwordChangedEmail({
  clientName,
  recoveryUrl,
}: PasswordChangedEmailParams) {
  return emailCard({
    title: "Votre mot de passe a été modifié",
    bodyRows: `
        <tr>
          <td style="padding:28px 24px 8px;background-color:#FFFFFF;border-left:1px solid #E5E7EB;border-right:1px solid #E5E7EB;">
            <p style="margin:0 0 12px;font-size:16px;line-height:24px;">Bonjour${clientName.trim() ? ` ${escapeHtml(clientName.trim())}` : ""},</p>
            <p style="margin:0;color:#4B5563;font-size:16px;line-height:24px;">Le mot de passe de votre compte PetCare vient d’être modifié. Si vous êtes à l’origine de ce changement, aucune action n’est nécessaire.</p>
          </td>
        </tr>
        <tr>
          <td style="padding:16px 24px 8px;background-color:#FFFFFF;border-left:1px solid #E5E7EB;border-right:1px solid #E5E7EB;">
            <table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="width:100%;border-collapse:collapse;">
              <tr>
                <td style="padding:16px;border-radius:8px;background-color:#E8F6F6;">
                  <p style="margin:0;color:#269394;font-size:14px;line-height:22px;font-weight:700;">Vous n’êtes pas à l’origine de ce changement ? Réinitialisez votre mot de passe pour sécuriser votre compte.</p>
                </td>
              </tr>
            </table>
          </td>
        </tr>
`,
    footerHtml: `<p style="margin:0 0 8px;color:#717182;font-size:13px;line-height:20px;">Le bouton vous permet de demander un lien sécurisé par email pour choisir un nouveau mot de passe.</p>
            <p style="margin:0;color:#717182;font-size:13px;line-height:20px;">Ce mail est envoyé automatiquement par PetCare, veuillez ne pas y répondre.</p>`,
    action: {
      label: "Réinitialiser mon mot de passe",
      url: recoveryUrl,
      showFallbackLink: true,
    },
  });
}
