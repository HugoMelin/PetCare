import { requireAuth } from "../../utils/auth";
import { prisma } from "../../utils/prisma";
export default defineEventHandler(async (event) => {
  const session = await requireAuth(event);
  const body = await readBody(event);
  if (typeof body?.wantsCommunicationEmails !== "boolean")
    throw createError({ statusCode: 400, message: "Préférence invalide." });
  await prisma.user.update({
    where: { id: session.user.id },
    data: { wantsCommunicationEmails: body.wantsCommunicationEmails },
  });
  return { success: true };
});
