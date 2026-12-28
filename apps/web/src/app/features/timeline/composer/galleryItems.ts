const MAX_ITEMS = 10;

export function fitsGallery(file: File): boolean {
  return (
    (file.type.startsWith('image/') && file.type !== 'image/svg+xml') ||
    file.type.startsWith('video/')
  );
}

export function splitIntoGalleries<T>(items: T[]): T[][] {
  const count = Math.ceil(items.length / MAX_ITEMS);
  return Array.from({ length: count }, (_, i) =>
    items.slice(
      Math.floor((i * items.length) / count),
      Math.floor(((i + 1) * items.length) / count)
    )
  );
}
