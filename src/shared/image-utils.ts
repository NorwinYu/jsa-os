/** Extensions the browsers can decode through an <img> element. */
export const IMAGE_EXTENSIONS = ['.png', '.jpg', '.jpeg', '.webp', '.gif', '.bmp', '.avif'] as const;

export const isImageName = (name: string): boolean => /\.(png|jpe?g|webp|gif|bmp|avif)$/i.test(name);

const KINDS: Record<string, string> = {
  jpg: 'JPEG 图像',
  jpeg: 'JPEG 图像',
  webp: 'WebP 图像',
  gif: 'GIF 图像',
  bmp: 'BMP 图像',
  avif: 'AVIF 图像',
};

export function imageKind(name: string): string | null {
  const extension = name.toLowerCase().split('.').pop() ?? '';
  if (extension === 'png') return 'PNG 图像';
  return KINDS[extension] ?? null;
}

export function imageMime(name: string): string {
  const extension = name.toLowerCase().split('.').pop() ?? '';
  switch (extension) {
    case 'jpg':
    case 'jpeg':
      return 'image/jpeg';
    case 'webp':
      return 'image/webp';
    case 'gif':
      return 'image/gif';
    case 'bmp':
      return 'image/bmp';
    case 'avif':
      return 'image/avif';
    default:
      return 'image/png';
  }
}
