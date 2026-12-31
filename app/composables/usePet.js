export const fetchOnePet = async (petId) => {
  try {
    const response = await fetch(`/api/pets/${petId}`);
    if (!response.ok) {
      throw new Error("Failed to fetch pet");
    }
    return {
      code: 200,
      data: await response.json(),
    };
  } catch (error) {
    return {
      code: 500,
      data: null,
      message: error.message,
    };
  }
};

function petRequestBody(petData, photo) {
  const body = new FormData();
  for (const [key, value] of Object.entries(petData)) {
    if (value !== undefined) body.append(key, value ?? "");
  }
  body.append("photoAction", photo?.action ?? "keep");
  if (photo?.file) body.append("photo", photo.file);
  return body;
}

async function savePet(url, method, petData, photo) {
  try {
    const response = await fetch(url, {
      method,
      body: petRequestBody(petData, photo),
    });
    const data = await response.json();
    if (!response.ok)
      return {
        code: response.status,
        data: null,
        message:
          data.message ||
          data.statusMessage ||
          "Impossible d’enregistrer l’animal.",
      };
    return { code: response.status, data };
  } catch {
    return {
      code: 500,
      data: null,
      message:
        "Impossible d’enregistrer l’animal. Vérifiez votre connexion puis réessayez.",
    };
  }
}

export const addPet = (petData, photo) =>
  savePet("/api/pets", "POST", petData, photo);

export const deletePet = async (petId) => {
  try {
    const response = await fetch(`/api/pets/${petId}`, {
      method: "DELETE",
    });
    if (!response.ok) {
      throw new Error("Failed to delete pet");
    }
    return {
      code: 200,
      data: null,
    };
  } catch (error) {
    return {
      code: 500,
      data: null,
      message: error.message,
    };
  }
};

export const updatePet = (petId, petData, photo) =>
  savePet(`/api/pets/${petId}`, "PUT", petData, photo);

export const addPetOwner = async (petId, newOwnerEmail) => {
  try {
    const response = await fetch(`/api/pets/${petId}/add-owner`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ newOwnerEmail }),
    });
    if (!response.ok) {
      console.log("Response not ok:", response);
      throw createError({
        statusCode: 400,
        message: response.message,
      });
    }
    return {
      code: 200,
      data: await response.json(),
    };
  } catch (error) {
    return {
      code: 500,
      data: null,
      message: error.message,
    };
  }
};

export const removePetOwner = async (petId, ownerUserId) => {
  try {
    const response = await fetch(`/api/pets/${petId}/remove-owner`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ ownerUserId }),
    });
    if (!response.ok) {
      throw new Error("Failed to remove pet owner");
    }
    return {
      code: 200,
      data: await response.json(),
    };
  } catch (error) {
    return {
      code: 500,
      data: null,
      message: error.message,
    };
  }
};
