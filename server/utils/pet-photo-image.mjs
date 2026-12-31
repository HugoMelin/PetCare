import sharp from "sharp";

export const MAX_PHOTO_BYTES = 10 * 1024 * 1024;

export async function optimizePetPhoto(bytes) {
  if (!bytes.length || bytes.length > MAX_PHOTO_BYTES) {
    throw new Error(
      "La photo doit peser au maximum 10 Mo et ne pas être vide.",
    );
  }
  try {
    const image = sharp(bytes, {
      limitInputPixels: 50_000_000,
      failOn: "warning",
    });
    const metadata = await image.metadata();
    if (!["jpeg", "png", "webp"].includes(metadata.format)) {
      throw new Error("FORMAT");
    }
    if ((metadata.pages ?? 1) > 1) throw new Error("ANIMATED");
    const size = Math.min(512, metadata.width, metadata.height);
    return await image
      .autoOrient()
      .resize(size, size, { fit: "cover" })
      .webp({ quality: 80 })
      .toBuffer();
  } catch (error) {
    if (error.message === "FORMAT") {
      throw new Error(
        "Formats acceptés : JPEG, PNG et WebP. Convertissez les photos HEIC/HEIF en JPEG.",
        { cause: error },
      );
    }
    if (error.message === "ANIMATED")
      throw new Error("Les images animées ne sont pas acceptées.", {
        cause: error,
      });
    throw new Error(
      "Image illisible ou trop grande (maximum 50 mégapixels). Utilisez un JPEG, PNG ou WebP ; convertissez les photos HEIC en JPEG.",
      { cause: error },
    );
  }
}
