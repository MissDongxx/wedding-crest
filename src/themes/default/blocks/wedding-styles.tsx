'use client';

import { useMemo } from 'react';

import { Link } from '@/core/i18n/navigation';
import { ScrollAnimation } from '@/shared/components/ui/scroll-animation';
import { useWeddingExamples } from '@/shared/components/wedding/wedding-examples-provider';
import { Section } from '@/shared/types/blocks/landing';
import { weddingExampleStyles, weddingStyles } from '@/shared/wedding/types';

import { HomeGalleryImage } from './home-gallery-image';

const EXAMPLES_PER_STYLE = 3;

function StyleSkeleton() {
  return (
    <div
      className="border-border/60 bg-card h-80 animate-pulse rounded-2xl border shadow-sm"
      aria-hidden="true"
    />
  );
}

/**
 * Client-rendered style gallery. The section copy is part of the static page;
 * only the optional example photos wait for the post-hydration API request.
 */
export function WeddingStyles({
  section,
  className,
}: {
  section: Section;
  className?: string;
}) {
  const { status, examples } = useWeddingExamples();
  const examplesByStyle = useMemo(() => {
    const grouped = new Map<string, typeof examples>();
    for (const example of examples) {
      const list = grouped.get(example.style) ?? [];
      if (list.length < EXAMPLES_PER_STYLE) {
        list.push(example);
        grouped.set(example.style, list);
      }
    }
    return grouped;
  }, [examples]);
  const stylesWithExamples = useMemo(
    () =>
      weddingExampleStyles.filter(
        (style) => (examplesByStyle.get(style.id) ?? []).length > 0
      ),
    [examplesByStyle]
  );

  if (
    status === 'error' ||
    (status === 'ready' && stylesWithExamples.length === 0)
  ) {
    return null;
  }

  const isLoading = status === 'loading';
  const styles = isLoading ? weddingExampleStyles : stylesWithExamples;

  return (
    <section
      id={section.id}
      className={`scroll-mt-14 py-10 md:py-16 ${className ?? ''}`}
    >
      <div className="mx-auto max-w-full px-4 md:max-w-6xl">
        <ScrollAnimation>
          <div className="mx-auto mb-7 max-w-2xl text-center text-balance">
            <h2 className="mb-4 font-serif text-3xl font-medium tracking-tight md:text-4xl">
              {section.title}
            </h2>
            <p className="text-muted-foreground">{section.description}</p>
            {section.tip && (
              <p className="text-muted-foreground mt-3 text-sm">{section.tip}</p>
            )}
          </div>
        </ScrollAnimation>

        <div
          className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3"
          aria-busy={isLoading}
        >
          {styles.map((style, idx) => {
            if (isLoading) return <StyleSkeleton key={style.id} />;

            const meta = weddingStyles.find((s) => s.id === style.id);
            const styleExamples = examplesByStyle.get(style.id) ?? [];
            return (
              <ScrollAnimation key={style.id} delay={idx * 0.05}>
                <article className="group border-border/60 bg-card hover:border-primary/40 flex h-full flex-col rounded-2xl border shadow-sm transition-colors">
                  <Link
                    href={`/create?style=${style.id}`}
                    prefetch={false}
                    className="flex flex-1 flex-col items-center p-4 text-center sm:p-6"
                  >
                    <h3 className="font-serif text-xl font-medium">
                      {meta?.name ?? style.name}
                    </h3>
                    {meta ? (
                      <>
                        <p className="text-muted-foreground mt-1 text-xs tracking-widest uppercase">
                          {meta.tagline}
                        </p>
                        <p className="text-muted-foreground mt-3 flex-1 text-sm leading-relaxed">
                          {meta.description}
                        </p>
                      </>
                    ) : null}
                  </Link>

                  <div className="border-border/60 grid grid-cols-3 gap-2 border-t p-3 sm:grid-cols-1">
                    {styleExamples.map((example) => (
                      <Link
                        key={example.id}
                        href={`/create?style=${encodeURIComponent(style.id)}&exampleId=${encodeURIComponent(example.id)}`}
                        prefetch={false}
                        className="border-border/40 hover:border-primary/40 block overflow-hidden rounded-lg border transition-colors"
                        title={example.altText?.trim() || example.name || 'Illustrated wedding crest'}
                        aria-label={example.altText?.trim() || example.name || 'Illustrated wedding crest'}
                      >
                        <HomeGalleryImage
                          src={example.imageUrl}
                          alt={example.altText?.trim() || example.name || 'Illustrated wedding crest'}
                          sizes="(min-width: 1152px) 330px, (min-width: 1024px) 29vw, (min-width: 640px) 45vw, 29vw"
                        />
                      </Link>
                    ))}
                  </div>
                </article>
              </ScrollAnimation>
            );
          })}
        </div>

        {!isLoading && (
          <div className="mt-5 flex flex-wrap justify-center gap-2">
            {weddingExampleStyles
              .filter((item) => !examplesByStyle.has(item.id))
              .map((item) => (
                <Link
                  key={item.id}
                  href={'/create?style=' + item.id}
                  className="hover:bg-accent inline-flex min-h-11 items-center rounded-full border px-4 text-sm"
                >
                  {item.name}
                </Link>
              ))}
          </div>
        )}
        {section.buttons?.[0] && (
          <div className="mt-10 flex justify-center">
            <Link
              href={section.buttons[0].url ?? '/create'}
              className="border-border hover:border-primary/40 hover:bg-accent inline-flex items-center gap-2 rounded-full border px-6 py-3 text-sm transition-colors"
            >
              {section.buttons[0].title}
            </Link>
          </div>
        )}
      </div>
    </section>
  );
}
