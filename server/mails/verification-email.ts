import { emailCard } from "./email-card";

export function verificationEmail({
  verificationUrl,
}: {
  verificationUrl: string;
}) {
  return emailCard({
    title: "Confirmez votre adresse email",
    heading: "Confirmez votre adresse email PetCare",
    bodyRows: `<tr>
      <td style="padding:28px 24px;background-color:#FFFFFF;border-left:1px solid #E5E7EB;border-right:1px solid #E5E7EB;">
        <p style="margin:0 0 12px;color:#4B5563;font-size:16px;line-height:24px;">Cliquez sur le bouton ci-dessous pour confirmer cette adresse email.</p>
        <p style="margin:0 0 12px;color:#4B5563;font-size:16px;line-height:24px;">Si vous avez demandé un changement d’adresse, votre adresse actuelle reste inchangée tant que vous n’avez pas confirmé.</p>
        <p style="margin:0;color:#269394;font-size:14px;line-height:22px;font-weight:700;">Ce lien est valable pendant 60 minutes.</p>
      </td>
    </tr>`,
    action: {
      label: "Confirmer mon adresse email",
      url: verificationUrl,
      showFallbackLink: true,
    },
    footerHtml: `<p style="margin:0 0 8px;color:#717182;font-size:13px;line-height:20px;">Si vous n’êtes pas à l’origine de cette demande, ignorez cet email.</p>
    <p style="margin:0;color:#717182;font-size:13px;line-height:20px;">Ce mail est envoyé automatiquement par PetCare, veuillez ne pas y répondre.</p>`,
  });
}
