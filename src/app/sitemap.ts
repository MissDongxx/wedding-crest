import { MetadataRoute } from 'next';

import { envConfigs } from '@/config';
import { weddingCrestGuide } from '@/shared/content/wedding-crest-guide';

// Dates follow substantive content changes, never the build clock.
// Leave lastModified out when the last content change is unknown.
const pages: [path: string, updated?: string][] = [
  ['/', '2026-12-30'],
  ['/create', '2026-12-30'],
  ['/th/create', '2026-12-30'],
  ['/wedding-crest-examples', '2026-12-29'],
  ['/wedding-crest-generator'],
  ['/wedding-monogram-maker', '2026-12-30'],
  ['/wedding-logo-maker'],
  ['/pricing'],
  ['/wedding-crest/botanical-watercolor'],
  ['/wedding-crest/minimal-line-art'],
  ['/wedding-crest/vintage-engraving'],
  ['/wedding-crest/italian-romance'],
  ['/wedding-crest/coastal'],
  ['/wedding-crest/classic-luxury'],
  ['/privacy-policy', '2026-10-09'],
  ['/terms-of-service', '2026-11-20'],
  ['/acceptable-use', '2026-10-09'],
  ['/contact', '2026-10-09'],
  ['/wedding-welcome-sign-maker', '2026-12-30'],
  ['/table-number-maker', '2026-11-23'],
  ['/blog', weddingCrestGuide.published],
  [weddingCrestGuide.path, weddingCrestGuide.published],
];

export default function sitemap(): MetadataRoute.Sitemap {
  return pages.map(([path, lastModified]) => ({
    url: new URL(path, envConfigs.app_url).href,
    lastModified,
  }));
}
