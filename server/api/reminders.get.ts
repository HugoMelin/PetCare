import { requireAuth } from "~~/server/utils/auth";
import type { ReminderDemoResponse } from "~~/shared/types/reminder";

export default defineEventHandler(
  async (event): Promise<ReminderDemoResponse> => {
    await requireAuth(event);
    setHeader(event, "Cache-Control", "no-store");
    const now = new Date();
    const date = (days: number, hour: number) => {
      const value = new Date(now);
      value.setUTCDate(value.getUTCDate() + days);
      value.setUTCHours(hour, 0, 0, 0);
      return value.toISOString();
    };

    return {
      referenceTime: now.toISOString(),
      pets: [
        {
          id: "demo-oslo",
          name: "Oslo",
          type: "dog",
          breed: "Berger Australien",
        },
        { id: "demo-luna", name: "Luna", type: "cat" },
        { id: "demo-nala", name: "Nala", type: "dog" },
      ],
      reminders: [
        {
          id: "demo-1",
          title: "Visite annuelle chez le vétérinaire",
          petId: "demo-oslo",
          scheduledAt: date(2, 10),
          notes: "Penser au carnet de santé.",
          noticeMinutes: [1440, 60],
          channels: ["push", "email"],
          cancelled: false,
        },
        {
          id: "demo-2",
          title: "Traitement antiparasitaire",
          petId: "demo-luna",
          scheduledAt: date(5, 9),
          notes: "",
          noticeMinutes: [1440],
          channels: ["push"],
          cancelled: false,
        },
        {
          id: "demo-3",
          title: "Rappel vaccin",
          petId: "demo-nala",
          scheduledAt: date(12, 14),
          notes: "",
          noticeMinutes: [1440, 60],
          channels: ["push", "email"],
          cancelled: false,
        },
        {
          id: "demo-4",
          title: "Toilettage",
          petId: "demo-oslo",
          scheduledAt: date(25, 11),
          notes: "",
          noticeMinutes: [60],
          channels: ["email"],
          cancelled: false,
        },
        {
          id: "demo-5",
          title: "Vermifuge",
          petId: "demo-luna",
          scheduledAt: date(-10, 10),
          notes: "",
          noticeMinutes: [1440],
          channels: ["push"],
          cancelled: false,
        },
        {
          id: "demo-6",
          title: "Contrôle vétérinaire",
          petId: "demo-nala",
          scheduledAt: date(-30, 16),
          notes: "Visite de suivi.",
          noticeMinutes: [1440, 60],
          channels: ["email"],
          cancelled: false,
        },
      ],
    };
  },
);
