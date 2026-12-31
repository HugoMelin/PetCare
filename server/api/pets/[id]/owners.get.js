import { requireAuth } from "~~/server/utils/auth";
import { getPetOwners, isUserPetOwner } from "~~/server/utils/pets";

export default defineEventHandler(async (event) => {
  await requireAuth(event);
  const session = event.context.session;

  const id = getRouterParam(event, "id");

  const hasAccess = await isUserPetOwner(session.user.id, id);
  if (!hasAccess) {
    throw createError({
      statusCode: 403,
      message: "Accès refusé",
    });
  }

  const owners = await getPetOwners(id);

  if (getQuery(event).forSharing === "true") {
    setHeader(event, "Cache-Control", "no-store");
    return owners
      .filter((owner) => owner.id !== session.user.id)
      .map(({ id, name }) => ({ id, name }));
  }
  return owners;
});
