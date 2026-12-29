// Bundled previews are keyed by the exact original URL, not by example ID.
// Admin replacements or new examples keep their configured URLs until a
// preview is added. Bump the directory version if regenerating existing files.
const uploads = 'https://images.weddingcrestdesign.com/uploads/';
const previews = '/imgs/home-preview/v1';

const galleryImages = new Set([
  '02498e775a63a6f403f7dd0c33cbe248.webp',
  'a30962a5cc32e69724027dbf2db939ef.webp',
  'af80a9fc06a4ee6a88f6ad4339da57a5.webp',
  'ba17cb43fb6de44a2a545ccb771f6f93.webp',
  'd1a4c21b52e71d60a561b5c1fb34fdad.webp',
  'd3dc19423c75435044233a3a5e617ff9.webp',
  'd8af45a4f0115ddf6fe3072a793471ec.webp',
  'dc3546d7a76f5899cd4b95e4be0fa309.webp',
  'ee556f47d6a926f14776ba17e16bddec.webp',
  'f98bae76f6bc08ab3aadc2dd0111cd32.webp',
]);

export function getGalleryPreview(src: string) {
  if (!src.startsWith(uploads)) return undefined;
  const filename = src.slice(uploads.length);
  if (!galleryImages.has(filename)) return undefined;
  const stem = `${previews}/${filename.slice(0, -5)}`;
  const small = `${stem}-360.webp`;
  const large = `${stem}-640.webp`;
  return { src: small, srcSet: `${small} 360w, ${large} 640w` };
}

export function getBrandLogoPreview(src: string) {
  const stem = '8522f64ceaf97b2cb5d15168df17710b';
  return src === `${uploads}${stem}.png` ? `${previews}/${stem}-96.webp` : src;
}
