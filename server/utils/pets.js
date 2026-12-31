import { photoSelection, serializePetPhoto } from "./pet-photo-meta.mjs";
import { prisma } from "./prisma";

/**
 * @typedef {import("../../generated/prisma/client").Prisma.TransactionClient} DbClient
 */

export const getPetsByUserId = async (userId) => {
  return await prisma.pet.findMany({
    where: { createdByUserId: userId },
  });
};

/**
 * @param {string} userId
 * @param {Array<string>} populate - Array of fields to populate
 * @param {DbClient} db - Prisma client instance
 * @returns {Promise<import("../../generated/prisma/client").Prisma.PetGetPayload<{ include: { owner: true } }>[] >}
 */
export const getPetsOwnedByUserId = async (
  userId,
  populate = [],
  db = prisma,
) => {
  const pets = await db.pet.findMany({
    where: { owner: { some: { id: userId } } },
    include: {
      photo: photoSelection,
      owner: populate.includes("owner"),
      weightEntries: populate.includes("weightEntries"),
    },
  });
  return pets.map(serializePetPhoto);
};

export const getPetById = async (petId) => {
  const pet = await prisma.pet.findUnique({
    where: { id: parseInt(petId) },
    include: {
      photo: photoSelection,
      weightEntries: {
        orderBy: { date: "desc" },
      },
      medications: true,
      owner: true,
    },
  });
  return pet ? serializePetPhoto(pet) : null;
};

export const getPetOwners = async (petId) => {
  const pet = await prisma.pet.findUnique({
    where: { id: parseInt(petId) },
    include: { owner: true, createdBy: true },
  });
  if (!pet) return [];
  return [
    ...new Map(
      [pet.createdBy, ...pet.owner].map((user) => [user.id, user]),
    ).values(),
  ];
};

export const createPet = async (payload) => {
  const { name, type, birthdate, breed, userId } = payload;

  return await prisma.pet.create({
    data: {
      name: name,
      type: type || undefined,
      birthdate: birthdate ? new Date(birthdate) : null,
      breed: breed || null,
      createdByUserId: userId,
      owner: {
        connect: { id: userId },
      },
    },
  });
};

export const updatePet = async (petId, payload) => {
  const { name, type, birthdate, breed } = payload;

  return await prisma.pet.update({
    where: { id: parseInt(petId) },
    data: {
      name: name !== undefined ? name : undefined,
      type: type !== undefined ? type : undefined,
      birthdate: birthdate !== undefined ? new Date(birthdate) : undefined,
      breed: breed !== undefined ? breed : undefined,
    },
  });
};

export const deletePet = async (petId) => {
  return await prisma.pet.delete({
    where: { id: parseInt(petId) },
  });
};

export const isUserPetCreator = async (userId, petId) => {
  const pet = await prisma.pet.findFirst({
    where: {
      id: parseInt(petId),
      createdByUserId: userId,
    },
  });

  return !!pet;
};

export const isUserPetOwner = async (userId, petId) => {
  const pet = await prisma.pet.findFirst({
    where: {
      id: parseInt(petId),
      OR: [{ createdByUserId: userId }, { owner: { some: { id: userId } } }],
    },
  });

  return !!pet;
};

export const addPetOwners = async (petId, newOwnerEmail) => {
  const user = await prisma.user.findUnique({
    where: { email: newOwnerEmail },
  });

  if (!user) {
    throw new Error("Utilisateur non trouvé");
  }

  const res = await prisma.pet.update({
    where: { id: parseInt(petId) },
    data: {
      owner: {
        connect: { email: newOwnerEmail },
      },
    },
  });

  if (!res) {
    throw new Error("Échec de l'ajout du propriétaire");
  }

  return user;
};

/** @param {DbClient} db */
export const removePetOwner = async (petId, ownerUserId, db = prisma) => {
  const remove = async (tx) => {
    const id = parseInt(petId);
    // Same lock order as reminder mutations: pet, reminders by ID, deliveries.
    await tx.pet.updateMany({ where: { id }, data: { id } });
    const reminders = await tx.reminder.findMany({
      where: { petId: id },
      select: { id: true },
      orderBy: { id: "asc" },
    });
    for (const reminder of reminders) {
      await tx.reminder.updateMany({
        where: { id: reminder.id },
        data: { revision: { increment: 0 } },
      });
    }
    if (
      (await tx.reminderDelivery.count({
        where: {
          reminder: { petId: id },
          userId: ownerUserId,
          status: "sending",
        },
      })) ||
      (await tx.reminderRecipient.count({
        where: {
          reminder: { petId: id },
          userId: ownerUserId,
          notificationStatus: "sending",
        },
      }))
    ) {
      throw createError({
        statusCode: 409,
        message:
          "Une alerte est en cours d’envoi. Réessayez dans quelques instants.",
      });
    }
    await tx.reminderRecipient.deleteMany({
      where: { userId: ownerUserId, reminder: { petId: id } },
    });
    await tx.reminderDelivery.updateMany({
      where: {
        userId: ownerUserId,
        reminder: { petId: id },
        status: "pending",
      },
      data: { status: "cancelled" },
    });
    return tx.pet.update({
      where: { id },
      data: { owner: { disconnect: { id: ownerUserId } } },
    });
  };
  return db === prisma
    ? prisma.$transaction(remove, { isolationLevel: "ReadCommitted" })
    : remove(db);
};

/** @param {DbClient} db */
export const switchPetCreator = async (
  petId,
  newCreatorUserId,
  db = prisma,
) => {
  return await db.pet.update({
    where: { id: parseInt(petId) },
    data: {
      createdByUserId: newCreatorUserId,
    },
  });
};

export const requirePetOwner = async (userId, petId) => {
  const id = Number(petId);
  if (!Number.isSafeInteger(id) || id <= 0) {
    throw createError({
      statusCode: 400,
      message: "Identifiant animal invalide",
    });
  }
  if (!(await isUserPetOwner(userId, id))) {
    throw createError({ statusCode: 403, message: "Accès refusé" });
  }
};
