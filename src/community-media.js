const MB = 1024 * 1024;
const limits = {
  avatar: { dimension: 512, bytes: 256 * 1024, gif: 1 * MB, label: '1 MB' },
  banner: { dimension: 1600, bytes: 512 * 1024, gif: 2 * MB, label: '2 MB' },
  emoji: { dimension: 256, bytes: 128 * 1024, gif: 512 * 1024, label: '512 KB' },
  chat: { dimension: 1600, bytes: 1024 * 1024, gif: 3 * MB, label: '3 MB' },
  server: { dimension: 512, bytes: 256 * 1024, gif: 1 * MB, label: '1 MB' },
};

// APNG and animated WebP must not silently lose animation in canvas.
async function isAnimated(file) {
  if (file.type !== 'image/png' && file.type !== 'image/webp') return false;
  const bytes = new Uint8Array(await file.arrayBuffer());
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const text = (start, length) => String.fromCharCode(...bytes.subarray(start, start + length));
  if (file.type === 'image/png') {
    if (bytes.length < 8 || text(1, 3) !== 'PNG') return false;
    for (let pos = 8; pos + 12 <= bytes.length;) {
      const size = view.getUint32(pos), type = text(pos + 4, 4);
      if (type === 'acTL') return true;
      if (size > bytes.length - pos - 12) break;
      pos += size + 12;
    }
  } else if (bytes.length >= 12 && text(0, 4) === 'RIFF' && text(8, 4) === 'WEBP') {
    for (let pos = 12; pos + 8 <= bytes.length;) {
      const size = view.getUint32(pos + 4, true), type = text(pos, 4);
      if (type === 'ANIM' || (type === 'VP8X' && size >= 1 && (bytes[pos + 8] & 2))) return true;
      if (size > bytes.length - pos - 8) break;
      pos += 8 + size + (size % 2);
    }
  }
  return false;
}

export async function prepareCommunityMedia(file, kind) {
  if (!Object.hasOwn(limits, kind)) throw new Error('Choose a valid image use.');
  if (!file || !['image/jpeg', 'image/png', 'image/webp', 'image/gif'].includes(file.type) || !Number.isFinite(file.size) || file.size < 1) {
    throw new Error('Choose a JPG, PNG, WebP or GIF image.');
  }
  const limit = limits[kind];
  if (file.type === 'image/gif') {
    if (file.size > limit.gif) throw new Error(`GIF size limit for ${kind} is ${limit.label}.`);
    return file;
  }
  if (file.size > 5 * MB) throw new Error('Choose a static image no larger than 5 MB.');
  if (await isAnimated(file)) throw new Error('Use a GIF to preserve animation in uploads.');
  let image;
  try {
    image = await createImageBitmap(file);
    if (!image.width || !image.height) throw new Error();
    let scale = Math.min(1, limit.dimension / Math.max(image.width, image.height));
    for (let attempt = 0; attempt < 5; attempt++) {
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(image.width * scale));
      canvas.height = Math.max(1, Math.round(image.height * scale));
      const context = canvas.getContext('2d');
      if (!context) throw new Error();
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
      const output = await new Promise(resolve => canvas.toBlob(resolve, 'image/webp', 0.8));
      if (output && ['image/webp', 'image/png'].includes(output.type) && output.size > 0 && output.size <= limit.bytes) return output;
      scale *= 0.7;
    }
    throw new Error();
  } catch {
    throw new Error('This image could not be optimized for upload. Choose a smaller valid image.');
  } finally {
    image?.close();
  }
}
