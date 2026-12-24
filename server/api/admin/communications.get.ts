import { requireAuth, requireAdmin } from "../../utils/auth";
import type { CommunicationsResponse } from "~~/shared/types/admin-communication";

// Temporary fixtures for the UI phase. No delivery service is called.
export default defineEventHandler(
  async (event): Promise<CommunicationsResponse> => {
    const session = await requireAuth(event);
    await requireAdmin(session);
    setResponseHeader(event, "Cache-Control", "private, no-store");
    return {
      simulation: true,
      users: [
        {
          id: "demo-1",
          name: "Camille Martin",
          email: "camille.martin@example.com",
        },
        {
          id: "demo-2",
          name: "Thomas Bernard",
          email: "thomas.bernard@example.com",
        },
        {
          id: "demo-3",
          name: "Sarah Dubois",
          email: "sarah.dubois@example.com",
        },
        { id: "demo-4", name: "Lucas Petit", email: "lucas.petit@example.com" },
        {
          id: "demo-5",
          name: "Emma Laurent",
          email: "emma.laurent@example.com",
        },
        { id: "demo-6", name: "Hugo Moreau", email: "hugo.moreau@example.com" },
      ],
      history: [
        {
          id: "demo-history-1",
          title: "Bienvenue sur PetCare",
          body: "Découvrez les outils pour prendre soin de vos animaux.",
          audience: "all",
          userIds: [],
          channels: ["email"],
          scheduledAt: "",
          recipientCount: 6,
          status: "simulated",
          createdAt: "2026-12-12T09:00:00Z",
        },
      ],
    };
  },
);
