'use client';

import { useMemo } from 'react';

import { Link } from '@/core/i18n/navigation';
import { useWeddingExamples } from '@/shared/components/wedding/wedding-examples-provider';

import { HomeGalleryImage } from './home-gallery-image';

const HERO_EXAMPLES = 4;

function shuffle<T>(items: T[]): T[] {
  const arr = items.slice();
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function GallerySkeleton() {
  return (
    <div
      className="border-border/60 bg-muted/40 aspect-square animate-pulse rounded-2xl border"
      aria-hidden="true"
    />
  );
}

export function WeddingHeroGallery() {
  const { status, examples } = useWeddingExamples();
  const heroExamples = useMemo(() => {
    const shuffled = shuffle(examples);
    // Display distinct styles before repeating a style in the small gallery.
    const firstByStyle = new Map(shuffled.map((item) => [item.style, item]));
    const first = Array.from(firstByStyle.values());
    return [
      ...first,
      ...shuffled.filter((item) => !first.includes(item)),
    ].slice(0, HERO_EXAMPLES);
  }, [examples]);

  if (status === 'error') {
    return null;
  }

  if (status === 'ready' && heroExamples.length === 0) {
    return null;
  }

  if (status === 'loading') {
    return (
      <aside className="order-2 w-full min-w-0" aria-busy="true">
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-4 lg:grid-cols-2 lg:gap-6">
          {Array.from({ length: HERO_EXAMPLES }, (_, index) => (
            <GallerySkeleton key={index} />
          ))}
        </div>
      </aside>
    );
  }

  return (
    <aside className="order-2 w-full min-w-0">
      <div className="grid grid-cols-2 gap-4 sm:grid-cols-4 lg:grid-cols-2 lg:gap-6">
        {heroExamples.map((example, index) => (
          <Link
            key={example.id}
            href={`/create?style=${encodeURIComponent(example.style)}&exampleId=${encodeURIComponent(example.id)}`}
            prefetch={false}
            className="group border-border/60 bg-card hover:border-primary/40 relative overflow-hidden rounded-2xl border p-4 shadow-sm transition-colors md:p-6"
            title={example.altText?.trim() || example.name || 'Illustrated wedding crest'}
            aria-label={example.altText?.trim() || example.name || 'Illustrated wedding crest'}
          >
            <HomeGalleryImage
              src={example.imageUrl}
              alt={example.altText?.trim() || example.name || 'Illustrated wedding crest'}
              sizes="(min-width: 1152px) 220px, (min-width: 640px) 23vw, 45vw"
              priority={index === 0}
            />
          </Link>
        ))}
      </div>
    </aside>
  );
}
