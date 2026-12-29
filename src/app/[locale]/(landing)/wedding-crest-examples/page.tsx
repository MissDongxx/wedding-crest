import Image from 'next/image';
import { ZoomIn } from 'lucide-react';
import { getTranslations, setRequestLocale } from 'next-intl/server';

import { Link } from '@/core/i18n/navigation';
import { envConfigs } from '@/config';
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogTrigger,
} from '@/shared/components/ui/dialog';
import { getAlternates } from '@/shared/lib/seo';
import {
  listWeddingExamplesSafe,
  type WeddingExampleRow,
} from '@/shared/models/wedding';
import { weddingExampleStyleIds, weddingStyles } from '@/shared/wedding/types';

export const revalidate = 60;

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: 'pages.examples' });
  return {
    title: t('meta_title'),
    description: t('meta_description'),
    alternates: await getAlternates(
      '/wedding-crest-examples',
      locale,
      envConfigs.app_url
    ),
  };
}

type PhotoExample = {
  id: string;
  style: string;
  name: string;
  imageUrl: string;
  altText: string | null;
  href: string;
};

type Category = {
  id: string;
  name: string;
  tagline: string;
  description: string;
  previewColor: string;
  photos: PhotoExample[];
};

function splitPartnerNames(value: string): {
  partner1: string;
  partner2: string;
} {
  const parts = value
    .split('&')
    .map((part) => part.trim())
    .filter(Boolean);
  if (parts.length >= 2) {
    return { partner1: parts[0], partner2: parts[1] };
  }
  return { partner1: value, partner2: '' };
}

export default async function ExamplesPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations('pages.examples');

  const allowedStyles = new Set<string>(weddingExampleStyleIds);
  const dbRows = (await listWeddingExamplesSafe({ activeOnly: true }, 10000)) as WeddingExampleRow[];

  const photosByStyle = new Map<string, PhotoExample[]>();
  for (const row of dbRows) {
    if (!row.imageUrl || !allowedStyles.has(row.style)) continue;
    const list = photosByStyle.get(row.style) ?? [];
    list.push({
      id: row.id,
      style: row.style,
      name: row.name,
      imageUrl: row.imageUrl,
      altText: row.altText ?? null,
      href: `/create?style=${encodeURIComponent(row.style)}&exampleId=${row.id}`,
    });
    photosByStyle.set(row.style, list);
  }

  const categories: Category[] = weddingStyles
    .filter((style) => allowedStyles.has(style.id))
    .map((style) => ({
      id: style.id,
      name: style.name,
      tagline: style.tagline,
      description: style.description,
      previewColor: style.previewColor,
      photos: photosByStyle.get(style.id) ?? [],
    }));

  return (
    <div className="mx-auto max-w-6xl px-4 pt-20 pb-12 xl:pt-28">
      <div className="mx-auto mb-7 max-w-2xl text-center">
        <h1 className="font-serif text-3xl text-balance md:text-4xl">
          {t('title')}
        </h1>
        <p className="text-muted-foreground mt-3 text-balance">
          {t('description')}
        </p>
      </div>

      {photosByStyle.size === 0 && (
        <div className="text-muted-foreground py-16 text-center text-sm">
          {t('empty')}
        </div>
      )}
      <div className="space-y-10">
        {categories.map((category) => (
          <CategorySection
            key={category.id}
            category={category}
            browseAllLabel={t('browse_all')}
            startFromLabel={t('start_from_this')}
          />
        ))}
      </div>
    </div>
  );
}

function CategorySection({
  category,
  browseAllLabel,
  startFromLabel,
}: {
  category: Category;
  browseAllLabel: string;
  startFromLabel: string;
}) {
  return (
    <section
      id={category.id.replaceAll('_', '-')}
      aria-labelledby={`category-${category.id}`}
      className="scroll-mt-24 border-t pt-6"
    >
      <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
        <div>
          <div className="mb-2 flex items-center gap-2">
            <span
              aria-hidden
              className="inline-block h-2.5 w-2.5 rounded-full"
              style={{ background: category.previewColor }}
            />
            <p className="text-muted-foreground text-xs tracking-[0.2em] uppercase">
              {category.tagline}
            </p>
          </div>
          <h2
            id={`category-${category.id}`}
            className="font-serif text-2xl text-balance md:text-3xl"
          >
            {category.name}
          </h2>
          <p className="text-muted-foreground mt-2 max-w-2xl text-sm text-balance">
            {category.description}
          </p>
        </div>
        <Link
          href={`/create?style=${encodeURIComponent(category.id)}`}
          className="border-border hover:border-primary/40 hover:bg-accent inline-flex items-center gap-2 rounded-full border px-4 py-2 text-xs transition-colors"
        >
          {browseAllLabel}
        </Link>
      </div>

      {category.photos.length > 0 && (
        <div className="mb-6 grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 lg:grid-cols-4">
          {category.photos.map((photo) => (
            <article key={photo.id} className="min-w-0">
              <Link href={photo.href} className="group block">
                <div className="relative aspect-square overflow-hidden rounded-xl bg-wedding-ivory">
                  <Image
                    src={photo.imageUrl}
                    alt={photo.altText ?? photo.name}
                    fill
                    sizes="(min-width: 1024px) 270px, (min-width: 640px) 33vw, 48vw"
                    className="object-contain motion-safe:transition-transform motion-safe:group-hover:scale-[1.03]"
                  />
                </div>
                <p className="mt-2 font-serif text-sm text-balance [overflow-wrap:anywhere]">
                  {splitPartnerNames(photo.name).partner1}
                  {splitPartnerNames(photo.name).partner2
                    ? ' & ' + splitPartnerNames(photo.name).partner2
                    : ''}
                </p>
                {photo.altText && <p className="sr-only">{photo.altText}</p>}
              </Link>
              <div className="flex items-center justify-between">
                <Link
                  href={photo.href}
                  className="bg-background/85 rounded-full px-2.5 py-1 text-[10px] font-medium tracking-wide uppercase shadow"
                >
                  {startFromLabel}
                </Link>
                <Dialog>
                  <DialogTrigger asChild>
                    <button
                      type="button"
                      aria-label={photo.name}
                      className="hover:bg-accent grid size-11 shrink-0 place-items-center rounded-full"
                    >
                      <ZoomIn className="size-5" />
                    </button>
                  </DialogTrigger>
                  <DialogContent
                    aria-describedby={undefined}
                    className="max-h-[90dvh] gap-3 overflow-y-auto p-4 [&_button]:top-1 [&_button]:right-1 [&_button]:grid [&_button]:size-11 [&_button]:place-items-center"
                  >
                    <DialogTitle className="pr-10 font-serif leading-tight">
                      {photo.name}
                    </DialogTitle>
                    <div className="relative h-[min(55dvh,28rem)] rounded-lg bg-white">
                      <Image
                        src={photo.imageUrl}
                        alt={photo.altText ?? photo.name}
                        fill
                        sizes="(min-width: 640px) 480px, 90vw"
                        className="object-contain"
                      />
                    </div>
                    <Link
                      href={photo.href}
                      className="bg-primary text-primary-foreground inline-flex min-h-12 items-center justify-center rounded-md text-sm font-medium hover:opacity-90"
                    >
                      {startFromLabel}
                    </Link>
                  </DialogContent>
                </Dialog>
              </div>
            </article>
          ))}
        </div>
      )}
    </section>
  );
}
