import { prisma } from "../prisma";
import { sendEmail } from "../resend";
import { sendUserPush, isPushEnabled } from "../push";
import { isEmailRemindersEnabled } from "../email-reminders";
import { communicationEmail } from "../../mails/communication";

// Claims are atomic across instances. Ambiguous deliveries are never retried automatically.
export async function processCommunications() {
  await prisma.communicationDelivery.updateMany({
    where: {
      status: "sending",
      updatedAt: { lt: new Date(Date.now() - 15 * 60 * 1000) },
    },
    data: { status: "unknown" },
  });
  const campaigns = await prisma.adminCommunication.findMany({
    where: {
      status: { in: ["queued", "scheduled", "processing"] },
      OR: [{ scheduledAt: null }, { scheduledAt: { lte: new Date() } }],
    },
    orderBy: { createdAt: "asc" },
    take: 10,
  });
  for (const campaign of campaigns) {
    await prisma.adminCommunication.updateMany({
      where: { id: campaign.id, status: { in: ["queued", "scheduled"] } },
      data: { status: "processing" },
    });
    const deliveries = await prisma.communicationDelivery.findMany({
      where: { communicationId: campaign.id, status: "pending" },
      take: 50,
    });
    for (const delivery of deliveries) {
      const claimed = await prisma.communicationDelivery.updateMany({
        where: { id: delivery.id, status: "pending" },
        data: { status: "sending" },
      });
      if (!claimed.count) continue;
      let status = "skipped";
      try {
        const user = await prisma.user.findUnique({
          where: { id: delivery.userId },
          select: {
            id: true,
            name: true,
            email: true,
            emailVerified: true,
            banned: true,
            wantsCommunicationEmails: true,
          },
        });
        if (user && !user.banned) {
          if (
            delivery.channel === "email" &&
            user.emailVerified &&
            user.wantsCommunicationEmails
          ) {
            if (!(await isEmailRemindersEnabled()))
              throw new Error("Email disabled");
            if (!process.env.MAIL_FROM) throw new Error("Missing sender");
            const result = await sendEmail(
              process.env.MAIL_FROM,
              user.email,
              campaign.title,
              communicationEmail(campaign.title, campaign.body, {
                clientName: user.name,
                appUrl: process.env.CLIENT_URL || process.env.BETTER_AUTH_URL,
              }),
            );
            status = result.error ? "failed" : "accepted";
          } else if (delivery.channel === "push") {
            if (!(await isPushEnabled())) throw new Error("Push disabled");
            const results = await sendUserPush(user.id, {
              title: campaign.title,
              body: campaign.body.slice(0, 500),
              url: "/",
            });
            status = results.some((r) => r.status === "failed")
              ? "failed"
              : results.some((r) => r.status === "accepted")
                ? "accepted"
                : "skipped";
          }
        }
      } catch {
        status = "failed";
      }
      await prisma.communicationDelivery.updateMany({
        where: { id: delivery.id, status: "sending" },
        data: { status },
      });
    }
    const results = await prisma.communicationDelivery.groupBy({
      by: ["status"],
      where: { communicationId: campaign.id },
      _count: { _all: true },
    });
    if (results.some((r) => r.status === "pending" || r.status === "sending"))
      continue;
    const accepted = results.some((r) => r.status === "accepted");
    const failed = results.some(
      (r) => r.status === "failed" || r.status === "unknown",
    );
    await prisma.adminCommunication.update({
      where: { id: campaign.id },
      data: {
        status: failed ? (accepted ? "partial" : "failed") : "completed",
      },
    });
  }
}
