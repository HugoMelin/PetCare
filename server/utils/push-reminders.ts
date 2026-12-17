import { prisma } from "./prisma";
import { sendPush, isPushEnabled } from "./push";

type Subscription = Parameters<typeof sendPush>[0];
type ReminderPet = {
  id: number;
  name: string;
  medications: Array<{ id: number }>;
  owner: Array<{ pushSubscriptions: Subscription[] }>;
};

export function reminderDay(now = new Date()) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Paris",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}

export async function sendMedicationPushReminders(pets: ReminderPet[]) {
  const results: Array<{ channel: string; status: string }> = [];
  if (!(await isPushEnabled()))
    return [{ channel: "push", status: "disabled" }];
  if (!pets.some((pet) => pet.medications.length))
    return [{ channel: "push", status: "no_due_medications" }];
  const day = reminderDay();
  for (const pet of pets) {
    if (!pet.medications.length) continue;
    if (!pet.owner.some((owner) => owner.pushSubscriptions.length)) {
      results.push({ channel: "push", status: "no_subscriptions" });
      continue;
    }
    for (const owner of pet.owner) {
      for (const subscription of owner.pushSubscriptions) {
        let delivery;
        try {
          delivery = await prisma.pushDelivery.create({
            data: {
              subscriptionId: subscription.id,
              petId: pet.id,
              day,
              medicationIds: pet.medications.map((medication) => medication.id),
            },
          });
        } catch (error) {
          if ((error as { code?: string }).code === "P2002") {
            results.push({
              channel: "push",
              status: "already_processed_today",
            });
            continue;
          }
          // Another request may have removed an expired subscription.
          if ((error as { code?: string }).code === "P2003") {
            results.push({ channel: "push", status: "subscription_removed" });
            continue;
          }
          console.error("Impossible de réserver un rappel push", error);
          results.push({ channel: "push", status: "reservation_failed" });
          continue;
        }
        try {
          const sent = await sendPush(subscription, {
            title: "PetCare — Rappel médicament",
            body: `Un rappel de médicament pour ${pet.name} vous attend dans PetCare.`,
            url: "/medicaments",
          });
          // Expired subscriptions and their delivery records have been deleted.
          if (sent)
            await prisma.pushDelivery.updateMany({
              where: { id: delivery.id },
              data: { status: "accepted" },
            });
          results.push({
            channel: "push",
            status: sent ? "accepted" : "expired",
          });
        } catch (error) {
          if (
            (error as { data?: { code?: string } }).data?.code ===
            "PUSH_DISABLED"
          ) {
            // Release the reservation: no delivery was attempted while disabled.
            await prisma.pushDelivery.deleteMany({
              where: { id: delivery.id },
            });
            results.push({ channel: "push", status: "disabled" });
            return results;
          }
          const detail =
            error instanceof Error ? error.message : "Erreur inconnue";
          await prisma.pushDelivery
            .updateMany({
              where: { id: delivery.id },
              data: { status: "failed", error: detail.slice(0, 1000) },
            })
            .catch(() =>
              console.error("Impossible de journaliser un échec push"),
            );
          results.push({ channel: "push", status: "failed" });
        }
      }
    }
  }
  return results;
}
