import {
  photoSelection,
  serializePetPhoto,
} from "../../../utils/pet-photo-meta.mjs";
import { requireAuth } from "../../../utils/auth";
import { prisma } from "../../../utils/prisma";
import { requirePetOwner } from "../../../utils/pets";
import { readPetPayload } from "../../../utils/pet-photo";

export default defineEventHandler(async (event) => {
  const { user } = await requireAuth(event);
  const id = Number(getRouterParam(event, "id"));
  await requirePetOwner(user.id, id);
  const { data, action, photo } = await readPetPayload(event);
  const pet = await prisma.$transaction(async (tx) => {
    // Lock the animal while checking access and writing, including sharing changes.
    await tx.$queryRaw`SELECT id FROM Pet WHERE id = ${id} FOR UPDATE`;
    const accessible = await tx.pet.findFirst({
      where: {
        id,
        OR: [
          { createdByUserId: user.id },
          { owner: { some: { id: user.id } } },
        ],
      },
    });
    if (!accessible)
      throw createError({ statusCode: 403, message: "Accès refusé" });
    if (action === "remove")
      await tx.petPhoto.deleteMany({ where: { petId: id } });
    if (photo)
      await tx.petPhoto.upsert({
        where: { petId: id },
        create: { petId: id, ...photo },
        update: photo,
      });
    return tx.pet.update({
      where: { id },
      data,
      include: { photo: photoSelection },
    });
  });
  return serializePetPhoto(pet);
});
