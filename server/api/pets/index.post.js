import {
  photoSelection,
  serializePetPhoto,
} from "../../utils/pet-photo-meta.mjs";
import { requireAuth } from "../../utils/auth";
import { prisma } from "../../utils/prisma";
import { readPetPayload } from "../../utils/pet-photo";

export default defineEventHandler(async (event) => {
  const { user } = await requireAuth(event);
  const { data, photo } = await readPetPayload(event);
  if (!data.name)
    throw createError({
      statusCode: 400,
      message: "Le nom de l’animal est requis.",
    });
  const pet = await prisma.$transaction((tx) =>
    tx.pet.create({
      data: {
        ...data,
        createdByUserId: user.id,
        owner: { connect: { id: user.id } },
        ...(photo ? { photo: { create: photo } } : {}),
      },
      include: { photo: photoSelection },
    }),
  );
  setResponseStatus(event, 201);
  return serializePetPhoto(pet);
});
