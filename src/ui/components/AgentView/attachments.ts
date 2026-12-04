// Claude scales a longer edge down to this size anyway, so a bigger image only costs time.
const MAX_EDGE = 1568;
// 5 MB in base64, the most Claude reads per image.
const MAX_BYTES = 3.75 * 1024 * 1024;
const READABLE_TYPES = ['image/png', 'image/jpeg', 'image/gif', 'image/webp'];

const readAsDataUrl = (blob: Blob) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });

/** Reads an image the user attached as a data URL that Claude can read, scaled down when it is too big. */
export const readAttachment = async (file: Blob): Promise<string> => {
  const bitmap = await createImageBitmap(file);
  try {
    const scale = Math.min(1, MAX_EDGE / Math.max(bitmap.width, bitmap.height));
    if (
      scale === 1 &&
      file.size <= MAX_BYTES &&
      READABLE_TYPES.includes(file.type)
    ) {
      return await readAsDataUrl(file);
    }
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    canvas
      .getContext('2d')
      ?.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/webp', 0.9);
  } finally {
    bitmap.close();
  }
};

/** The image files in a paste or a drop. */
export const imageFiles = (files: Iterable<File>) =>
  [...files].filter((file) => file.type.startsWith('image/'));
