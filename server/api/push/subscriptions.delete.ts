import { requireAuth } from "~~/server/utils/auth";
import { prisma } from "~~/server/utils/prisma";
import { endpointHash, validateEndpoint } from "~~/server/utils/push";
export default defineEventHandler(async (event) => {
  const session = await requireAuth(event);
  const body = await readBody(event);
  await prisma.pushSubscription.deleteMany({
    where: {
      userId: session.user.id,
      endpointHash: endpointHash(validateEndpoint(body?.endpoint)),
    },
  });
  return { success: true };
});
