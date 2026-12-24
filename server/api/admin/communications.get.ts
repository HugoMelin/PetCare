import { requireAuth, requireAdmin } from "../../utils/auth";
import { prisma } from "../../utils/prisma";
import type {
  CommunicationRecord,
  CommunicationsResponse,
} from "~~/shared/types/admin-communication";

export default defineEventHandler(
  async (event): Promise<CommunicationsResponse> => {
    await requireAdmin(await requireAuth(event));
    setResponseHeader(event, "Cache-Control", "private, no-store");
    const [users, records] = await Promise.all([
      prisma.user.findMany({
        orderBy: { name: "asc" },
        select: {
          id: true,
          name: true,
          email: true,
          emailVerified: true,
          banned: true,
          wantsCommunicationEmails: true,
          _count: { select: { pushSubscriptions: true } },
        },
      }),
      prisma.adminCommunication.findMany({
        orderBy: { createdAt: "desc" },
        take: 100,
      }),
    ]);
    const counts = records.length
      ? await prisma.communicationDelivery.groupBy({
          by: ["communicationId", "status"],
          where: { communicationId: { in: records.map((r) => r.id) } },
          _count: { _all: true },
        })
      : [];
    return {
      users: users
        .filter((u) => !u.banned)
        .map((u) => ({
          id: u.id,
          name: u.name,
          email: u.email,
          emailEligible: u.emailVerified && u.wantsCommunicationEmails,
          pushEligible: u._count.pushSubscriptions > 0,
        })),
      history: records.map((r) => {
        const results = {
          accepted: 0,
          failed: 0,
          skipped: 0,
          pending: 0,
          unknown: 0,
        };
        for (const count of counts.filter((c) => c.communicationId === r.id)) {
          const key =
            count.status === "sending"
              ? "pending"
              : (count.status as keyof typeof results);
          if (key in results) results[key] += count._count._all;
        }
        return {
          id: r.id,
          title: r.title,
          body: r.body,
          audience: r.audience as CommunicationRecord["audience"],
          userIds: r.userIds as string[],
          channels: r.channels as CommunicationRecord["channels"],
          scheduledAt: r.scheduledAt?.toISOString() ?? "",
          status: r.status as CommunicationRecord["status"],
          recipientCount: r.recipientCount,
          createdAt: r.createdAt.toISOString(),
          results,
        };
      }),
    };
  },
);
