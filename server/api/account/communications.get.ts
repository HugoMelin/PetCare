import { requireAuth } from "../../utils/auth";
import { prisma } from "../../utils/prisma";
export default defineEventHandler(async (event) => {
  const session = await requireAuth(event);
  setResponseHeader(event, "Cache-Control", "private, no-store");
  const user = await prisma.user.findUniqueOrThrow({
    where: { id: session.user.id },
    select: { wantsCommunicationEmails: true },
  });
  return user;
});
