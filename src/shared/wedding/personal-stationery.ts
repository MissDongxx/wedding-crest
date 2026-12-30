import type { CrestDetails } from './crest-editor';
import { removeEdgeBackground } from './image-pack-pixels';
import {
  loadLibraryArtwork,
  loadLibraryGlyphs,
  monogramLibrary,
  needsLibraryGlyphs,
  recolorLibraryTrace,
  renderLibraryLetterLayer,
  renderLibraryLetters,
  renderLibrarySvg,
  type LibraryArtwork,
} from './monogram-library';
import { createDownload } from './monogram-raster';
import { isTableTemplate, svgImage, tableCardSvg } from './table-number-maker';
import {
  loadMatchingMaterials,
  matchingSpec,
} from './table-number-welcome-match';
import {
  drawSign,
  formatSignDate,
  loadSignResources,
  signTemplates,
} from './welcome-sign';

function surface(width: number, height: number) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas unavailable');
  return ctx;
}

async function load(src: string, cors = false) {
  const image = new Image();
  if (cors) image.crossOrigin = 'anonymous';
  image.src = src;
  await image.decode();
  return image;
}

async function decode(blob: Blob) {
  const url = URL.createObjectURL(blob);
  try {
    return await load(url);
  } finally {
    URL.revokeObjectURL(url);
  }
}

// Only the existing owner- and payment-checked download can supply a
// cross-origin original when the image host does not permit canvas access.
async function readOriginal(
  src: string,
  paid: boolean,
  projectId: string,
  generationId: string
) {
  const remote = new URL(src, location.origin).origin !== location.origin;
  try {
    return await load(src, remote);
  } catch (error) {
    if (!paid || !remote) throw error;
    const guest = localStorage.getItem('wedding_guest_id');
    const response = await fetch(
      '/api/projects/' +
        encodeURIComponent(projectId) +
        '/download?generationId=' +
        encodeURIComponent(generationId),
      {
        headers: guest ? { 'x-wedding-guest-id': guest } : {},
      }
    );
    if (!response.ok || !response.headers.get('content-type')?.includes('zip'))
      throw error;
    const { default: JSZip } = await import('jszip');
    const zip = await JSZip.loadAsync(await response.arrayBuffer());
    const file = zip.file(
      /\/01-primary\/primary-ai-crest\.(png|jpg|webp)$/i
    )[0];
    if (!file) throw error;
    return decode(await file.async('blob'));
  }
}

export async function stationeryCrest(
  src: string,
  paid: boolean,
  projectId: string,
  generationId: string
) {
  const image = await readOriginal(src, paid, projectId, generationId);
  const width = image.naturalWidth,
    height = image.naturalHeight;
  const scale = Math.min(1, 480 / Math.max(width, height));
  const w = Math.max(1, Math.round(width * scale)),
    h = Math.max(1, Math.round(height * scale));
  const ctx = surface(w, h);
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(image, 0, 0, w, h);
  const pixels = ctx.getImageData(0, 0, w, h);
  removeEdgeBackground(pixels.data, w, h);
  ctx.putImageData(pixels, 0, 0);
  return { width, height, mark: ctx.canvas.toDataURL('image/png') };
}

export async function personalMonogram(
  data: LibraryArtwork,
  svg: string,
  details: CrestDetails,
  letters: string[],
  tint?: string
) {
  const [logo, art] = await Promise.all([
    load(details.mark),
    createDownload(svg, data, 'png', 1024, tint).then(decode),
  ]);
  const ctx = surface(800, 980);
  ctx.fillStyle = data.paper;
  ctx.fillRect(0, 0, 800, 980);
  const fit = (img: HTMLImageElement, y: number, w: number, h: number) => {
    const k = Math.min(w / img.naturalWidth, h / img.naturalHeight);
    const dx = img.naturalWidth * k,
      dy = img.naturalHeight * k;
    ctx.drawImage(img, (800 - dx) / 2, y - dy / 2, dx, dy);
  };
  fit(art, 311, 620, 590);
  ctx.textAlign = 'center';
  ctx.fillStyle = data.ink;
  if (letters.some((l) => l && !/^[A-Z]$/.test(l))) {
    ctx.font = '68px serif';
    ctx.fillText(letters.join(' · '), 400, 332, 260);
  }
  ctx.font = '46px Georgia, serif';
  ctx.fillText(
    [details.first, details.second].filter(Boolean).join(' & '),
    400,
    659,
    680
  );
  if (details.date) {
    ctx.font = '26px Georgia, serif';
    ctx.fillText(formatSignDate(details.date), 400, 712, 620);
  }
  fit(logo, details.date ? 844 : 818, 268, 218);
  return ctx.canvas.toDataURL('image/webp', 0.94);
}

export async function renderStationery(
  scene: 'welcome' | 'table' | 'monogram',
  id: string,
  details: CrestDetails
) {
  if (scene === 'welcome') {
    const template = signTemplates.find((t) => t.id === id);
    if (!template) throw new Error('Unknown sign');
    const [photo, mark] = await Promise.all([
      load('/images/wedding/welcome-sign/' + id + '.webp'),
      load(details.mark),
      loadSignResources(template),
    ]);
    const board = surface(960, 1280);
    drawSign(
      board,
      template,
      { ...details, hasCrest: true },
      '18x24',
      960,
      0,
      undefined,
      mark
    );
    // Replace the complete sample board before exposing the scene, never
    // draw user lettering over the sample names.
    const ctx = surface(880, 1180);
    ctx.drawImage(photo, 0, 0, 880, 1180);
    ctx.shadowColor = '#38251140';
    ctx.shadowBlur = 12;
    ctx.shadowOffsetY = 7;
    ctx.drawImage(board.canvas, 166, 112, 548, 768);
    return ctx.canvas.toDataURL('image/webp', 0.93);
  }
  if (scene === 'table') {
    const match = matchingSpec(id);
    if (!match || !isTableTemplate(id)) throw new Error('Unknown table');
    const card = tableCardSvg(
      {
        template: id,
        ink: match.palette.ink,
        matchingMaterials: await loadMatchingMaterials(match, true),
        hasCrest: true,
        names: [details.first, details.second].filter(Boolean).join(' & '),
        date: formatSignDate(details.date),
        monogramPng: details.mark,
      },
      '4x6',
      1
    );
    const ctx = surface(620, 930);
    ctx.drawImage(await load(svgImage(card)), 0, 0, 620, 930);
    return ctx.canvas.toDataURL('image/webp', 0.95);
  }
  const item = monogramLibrary.find((item) => item.id === id);
  if (!item) throw new Error('Unknown monogram');
  const data = await loadLibraryArtwork(id);
  const letters = details.initials;
  const glyphs = needsLibraryGlyphs(item, data)
    ? await loadLibraryGlyphs()
    : undefined;
  const mark = letters.every((l, i) => l === item.letters[i])
    ? recolorLibraryTrace(data, data.ink, data.paper)
    : renderLibraryLetters(
        item,
        data,
        letters.some((l) => l && !/^[A-Z]$/.test(l)) ? ['', ''] : letters,
        glyphs
      );
  const svg = data.bitmapOrnament
    ? renderLibraryLetterLayer(data, mark)
    : renderLibrarySvg(data, mark);
  return personalMonogram(data, svg, details, letters);
}
