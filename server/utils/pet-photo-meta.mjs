export const photoSelection = { select: { version: true } };

export function serializePetPhoto(pet) {
  const { photo, ...rest } = pet;
  return {
    ...rest,
    photoUrl: photo ? `/api/pets/${pet.id}/photo?v=${photo.version}` : null,
  };
}
