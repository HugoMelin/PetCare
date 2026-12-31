import { requireAuth } from "../../../utils/auth";
import { prisma } from "../../../utils/prisma";
import { requirePetOwner } from "../../../utils/pets";

export default defineEventHandler(async (event) => {
  setHeader(event, "Cache-Control", "private, no-store");
  setHeader(event, "X-Content-Type-Options", "nosniff");
  const { user } = await requireAuth(event);
  const id = Number(getRouterParam(event, "id"));
  await requirePetOwner(user.id, id);
  const photo = await prisma.petPhoto.findFirst({
    where: {
      petId: id,
      pet: {
        OR: [
          { createdByUserId: user.id },
          { owner: { some: { id: user.id } } },
        ],
      },
    },
  });
  if (!photo)
    throw createError({ statusCode: 404, message: "Photo introuvable." });
  setHeader(event, "Content-Type", "image/webp");
  return Buffer.from(photo.content);
});
