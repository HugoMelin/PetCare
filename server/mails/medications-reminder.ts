import {
  emailCard,
  escapeEmailHtml as escapeHtml,
  emailUrl,
} from "./email-card";
import { parisCalendarDay } from "../../shared/utils/calendar-day";

type ReminderMedication = {
  name: string;
  nextDoseDate: Date | string;
  frequencyDays: number;
  isLate?: boolean;
};

type MedicationsReminderEmailParams = {
  clientName: string;
  petName: string;
  medications: ReminderMedication | ReminderMedication[];
  medicationsUrl: string;
  now?: Date;
};

const formatDate = (date: Date | string) =>
  new Intl.DateTimeFormat("fr-FR", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "Europe/Paris",
  }).format(new Date(date));

const medicationStatus = (medication: ReminderMedication, now: Date) => {
  const remaining =
    parisCalendarDay(new Date(medication.nextDoseDate)) - parisCalendarDay(now);
  if (medication.isLate || remaining < 0) {
    return {
      label: "En retard",
      color: "#D4183D",
      background: "#FDECEF",
    };
  }

  return {
    label:
      remaining === 0
        ? "Aujourd’hui"
        : remaining === 1
          ? "Demain"
          : `Dans ${remaining} jours`,
    color: "#269394",
    background: "#E8F6F6",
  };
};

export function medicationsReminderEmail({
  clientName,
  petName,
  medications,
  medicationsUrl,
  now = new Date(),
}: MedicationsReminderEmailParams) {
  const settingsUrl = emailUrl("/parametres", process.env.CLIENT_URL);
  const medicationList = Array.isArray(medications)
    ? medications
    : [medications];

  const medicationsHtml = medicationList
    .map((medication) => {
      const status = medicationStatus(medication, now);

      return `
        <tr>
          <td style="padding:0 0 12px;">
            <table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="width:100%;border-collapse:collapse;border:1px solid #E5E7EB;border-radius:8px;background-color:#FFFFFF;">
              <tr>
                <td style="padding:16px 16px 10px;">
                  <p style="margin:0;color:#030213;font-size:18px;line-height:26px;font-weight:700;">
                    ${escapeHtml(medication.name)}
                  </p>
                </td>
                <td style="padding:16px 16px 10px;text-align:right;">
                  <span style="display:inline-block;padding:4px 10px;border-radius:999px;background-color:${status.background};color:${status.color};font-size:13px;line-height:18px;font-weight:700;">
                    ${status.label}
                  </span>
                </td>
              </tr>
              <tr>
                <td colspan="2" style="padding:10px 16px 0;border-top:1px solid #F0F1F3;">
                  <p style="margin:0 0 6px;color:#717182;font-size:14px;line-height:20px;">
                    Prochaine dose
                  </p>
                  <p style="margin:0;color:#030213;font-size:16px;line-height:24px;font-weight:700;">
                    ${formatDate(medication.nextDoseDate)}
                  </p>
                </td>
              </tr>
              <tr>
                <td colspan="2" style="padding:12px 16px 16px;color:#4B5563;">
                  <p style="margin:0;font-size:14px;line-height:20px;">
                    Fréquence : tous les <strong>${medication.frequencyDays} jours</strong>
                  </p>
                </td>
              </tr>
            </table>
          </td>
        </tr>`;
    })
    .join("");

  return emailCard({
    title: "Rappel de médicament",
    bodyRows: `
        <tr>
          <td style="padding:28px 24px 8px;background-color:#FFFFFF;border-left:1px solid #E5E7EB;border-right:1px solid #E5E7EB;">
            <p style="margin:0 0 12px;font-size:16px;line-height:24px;">
              Bonjour ${escapeHtml(clientName)},
            </p>
            <p style="margin:0;color:#4B5563;font-size:16px;line-height:24px;">
              Voici les traitements à surveiller pour <strong style="color:#030213;">${escapeHtml(petName)}</strong>.
            </p>
          </td>
        </tr>

        <tr>
          <td style="padding:16px 24px 8px;background-color:#FFFFFF;border-left:1px solid #E5E7EB;border-right:1px solid #E5E7EB;">
            <table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="width:100%;border-collapse:collapse;">
              ${medicationsHtml}
            </table>
          </td>
        </tr>
`,
    footerHtml: `<p style="margin:0;color:#717182;font-size:13px;line-height:20px;">
              Vous recevez cet email car un rappel de médicament est actif dans PetCare.
            </p>
            <p style="margin:0;color:#717182;font-size:13px;line-height:20px;">
              Ce mail est envoyé automatiquement par PetCare, veuillez ne pas y répondre.
            </p>
            <p style="margin:0;color:#717182;font-size:13px;line-height:20px;">
              Vous pouvez modifier vos préférences de notification et vous désinscrire à ce type de mail à tout moment dans votre espace client.
              ${settingsUrl ? `<a href="${escapeHtml(settingsUrl)}" style="color:#269394;text-decoration:none;">Gérer mes notifications</a>.` : ""}
            </p>`,
    action: { label: "Voir les médicaments", url: medicationsUrl },
  });
}
