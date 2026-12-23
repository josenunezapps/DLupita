// Achica una foto en el teléfono antes de subirla (JPEG de hasta ~190 KB).
export async function shrinkPhoto(file) {
  const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' }).catch(() => {
    throw new Error('No se pudo leer esa imagen. Probá con una foto JPG o PNG.');
  });
  let side = 1200;
  let quality = 0.82;
  for (let i = 0; i < 8; i += 1) {
    const scale = Math.min(1, side / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    const g = canvas.getContext('2d');
    g.fillStyle = '#fff';
    g.fillRect(0, 0, canvas.width, canvas.height);
    g.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const url = canvas.toDataURL('image/jpeg', quality);
    if (url.length <= 255000) return url;
    side = Math.round(side * 0.82);
    quality = Math.max(0.6, quality - 0.05);
  }
  throw new Error('La foto es demasiado pesada.');
}
