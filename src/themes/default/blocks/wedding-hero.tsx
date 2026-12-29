import { Link } from '@/core/i18n/navigation';
import { Button } from '@/shared/components/ui/button';
import { Section } from '@/shared/types/blocks/landing';

import { WeddingHeroGallery } from './wedding-hero-gallery';

/**
 * Editorial wedding hero: headline, primary CTA into the wizard, then a
 * strip of real product photos pulled at random from the active
 * `wedding_example` library. Each photo deep-links into the wizard with
 * the example pre-filled. The strip is omitted until real AI examples exist.
 */
export function WeddingHero({
  section,
  className,
}: {
  section: Section;
  className?: string;
}) {
  return (
    <section
      id={section.id}
      className={`mx-auto grid max-w-6xl items-center gap-5 px-4 pt-20 pb-6 text-center sm:gap-7 md:pt-28 lg:grid-cols-2 lg:gap-x-14 lg:pt-36 lg:pb-16 lg:text-left lg:not-has-[aside]:grid-cols-1 lg:not-has-[aside]:text-center ${className ?? ''}`}
    >
      <link rel="preconnect" href="https://images.weddingcrestdesign.com" />
      <div className="contents lg:flex lg:flex-col lg:gap-5">
        <div className="order-1">
          {section.announcement?.title && (
            <Link
              href={section.announcement.url || '/create'}
              target={section.announcement.target || '_self'}
              className="bg-muted hover:bg-background mb-8 inline-flex items-center gap-3 rounded-full border px-4 py-1.5 text-sm shadow-sm transition-colors"
            >
              <span className="text-muted-foreground">
                {section.announcement.title}
              </span>
              <span className="bg-primary size-1.5 rounded-full" />
            </Link>
          )}
          <h1 className="font-serif text-4xl leading-tight font-medium text-balance sm:text-5xl md:text-6xl">
            {section.title}
          </h1>
        </div>
        <p
          className="text-muted-foreground order-4 mx-auto max-w-2xl text-lg text-balance lg:order-2"
          dangerouslySetInnerHTML={{ __html: section.description ?? '' }}
        />
        <div className="order-3">
          <div className="flex flex-wrap items-center justify-center gap-3 lg:justify-start">
            {section.buttons?.map((button, idx) => (
              <Button
                asChild
                key={idx}
                size={button.size || 'default'}
                variant={button.variant || 'default'}
                className="px-6 text-sm"
              >
                <Link
                  href={button.url ?? '/create'}
                  target={button.target ?? '_self'}
                >
                  <span>{button.title}</span>
                </Link>
              </Button>
            ))}
          </div>
          {section.tip && (
            <p
              className="text-muted-foreground mt-5 text-sm"
              dangerouslySetInnerHTML={{ __html: section.tip ?? '' }}
            />
          )}
        </div>
      </div>

      <WeddingHeroGallery />
    </section>
  );
}
