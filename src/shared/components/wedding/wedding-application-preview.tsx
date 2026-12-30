'use client';

import { useEffect, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';

import { Button } from '@/shared/components/ui/button';
import {
  crestInitials,
  saveCrestDetails,
  type CrestDetails,
} from '@/shared/wedding/crest-editor';
import type { ImagePackDetails } from '@/shared/wedding/image-pack';

import styles from './wedding-application-preview.module.css';

// Keep the preview and the editor URL tied to the same catalog entry.
const scenes = ['welcome', 'table', 'thanks', 'invitation'] as const;
type Scene = (typeof scenes)[number];

function collection(
  sign: string,
  table: string,
  names: Record<'welcome' | 'table', string>
) {
  return {
    welcome: {
      name: names.welcome,
      id: sign,
      href: `/wedding-welcome-sign-maker?style=${sign}&from=crest#welcome-sign-editor`,
      width: 440,
      height: 590,
    },
    table: {
      name: names.table,
      id: `welcome${table}`,
      href: `/table-number-maker?style=welcome${table}&from=crest#table-number-editor`,
      width: 620,
      height: 930,
    },
  };
}

const collections = [
  collection('coast-porcelain-script', 'Coast', {
    welcome: 'Porcelain Script',
    table: 'Blue Coast',
  }),
  collection('rose', 'Rose', {
    welcome: 'Wine & Roses',
    table: 'English Rose',
  }),
  collection('meadow', 'Meadow', {
    welcome: 'Summer Meadow',
    table: 'Wildflower Meadow',
  }),
  collection('ribbon', 'Ribbon', {
    welcome: 'Velvet Script',
    table: 'Velvet Ribbon',
  }),
  collection('olive', 'Olive', {
    welcome: 'Tuscan Olive',
    table: 'Tuscan Olive',
  }),
];

interface Props {
  projectId: string;
  generationId: string;
  initials?: string[];
  imageUrl: string;
  pack: ImagePackDetails;
  date: string | null;
  paid: boolean;
}

export function WeddingApplicationPreview({
  projectId,
  generationId,
  initials,
  imageUrl,
  pack,
  date,
  paid,
}: Props) {
  const t = useTranslations('pages.design.preview');
  const [scene, setScene] = useState<Scene>('welcome');
  const [choice, setChoice] = useState(0);
  const { partner1, partner2 } = pack;
  const editor = scene === 'welcome' || scene === 'table' ? scene : null;
  const selected = editor ? collections[choice][editor] : null;
  const styleId = selected?.id ?? scene;
  const [dimensions, setDimensions] = useState<{
    width: number;
    height: number;
  } | null>(null);
  const [imageFailed, setImageFailed] = useState(false);

  const [storageFailed, setStorageFailed] = useState(false);
  const [details, setDetails] = useState<CrestDetails>();
  const [images, setImages] = useState<Record<string, string>>({});
  const cache = useRef(new Map<string, Promise<string>>());
  const container = useRef<HTMLElement>(null);
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    if (!container.current || !('IntersectionObserver' in window)) {
      setVisible(true);
      return;
    }
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) {
          setVisible(true);
          observer.disconnect();
        }
      },
      { rootMargin: '600px' }
    );
    observer.observe(container.current);
    return () => observer.disconnect();
  }, []);
  const firstInitial = initials?.[0],
    secondInitial = initials?.[1];
  useEffect(() => {
    if (!visible) return;
    let active = true;
    void import('@/shared/wedding/personal-stationery')
      .then((m) => m.stationeryCrest(imageUrl, paid, projectId, generationId))
      .then(({ mark, width, height }) => {
        if (!active) return;
        setDimensions({ width, height });
        setDetails({
          first: partner1.trim(),
          second: partner2.trim(),
          date: date || '',
          initials: crestInitials(partner1, partner2, [
            firstInitial || '',
            secondInitial || '',
          ]),
          mark,
        });
      })
      .catch(() => {
        if (active) setImageFailed(true);
      });
    return () => {
      active = false;
    };
  }, [
    visible,
    imageUrl,
    paid,
    projectId,
    generationId,
    partner1,
    partner2,
    date,
    firstInitial,
    secondInitial,
  ]);

  useEffect(() => {
    if (!details) return;
    let active = true;
    setImageFailed(false);
    const render = async (id: string) => {
      const key = scene + ':' + id;
      let job = cache.current.get(key);
      if (!job) {
        if (scene === 'invitation' || scene === 'thanks') {
          // Use the same printable artwork as the ZIP, with the preview-safe crest.
          job = import('@/shared/wedding/image-pack').then(
            async ({ renderPrintableStationery }) => {
              const mark = new Image();
              mark.src = details.mark;
              await mark.decode();
              return renderPrintableStationery(
                scene,
                mark,
                pack,
                true
              ).toDataURL('image/webp', 0.95);
            }
          );
        } else {
          job = import('@/shared/wedding/personal-stationery').then((m) =>
            m.renderStationery(scene, id, details)
          );
        }
        cache.current.set(key, job);
      }
      try {
        const url = await job;
        if (active)
          setImages((current) =>
            current[key] === url ? current : { ...current, [key]: url }
          );
      } catch {
        cache.current.delete(key);
        if (active) setImageFailed(true);
      }
    };
    void (async () => {
      await render(styleId);
      if (!editor) return;
      for (const group of collections) {
        if (!active) return;
        if (group[editor].id !== styleId) await render(group[editor].id);
      }
    })();
    return () => {
      active = false;
    };
  }, [scene, styleId, editor, details, pack]);
  const photo = images[scene + ':' + styleId];
  const label =
    details &&
    [details.first, details.second, details.date, details.initials.join('')]
      .filter(Boolean)
      .join(' · ');

  return (
    <section
      ref={container}
      className="overflow-hidden rounded-2xl border"
      aria-labelledby="application-preview-title"
    >
      <div className="space-y-4 p-4 sm:p-6">
        <h2 id="application-preview-title" className="font-serif text-2xl">
          {t('title')}
        </h2>
        <div role="group" className={styles.tabs} aria-label={t('choose')}>
          {scenes.map((key) => (
            <button
              type="button"
              key={key}
              aria-pressed={scene === key}
              onClick={() => setScene(key)}
            >
              {t(key)}
            </button>
          ))}
        </div>
        <div
          className={styles.stage}
          data-scene={scene}
          data-style={styleId}
          aria-live="polite"
          aria-busy={!photo && !imageFailed}
        >
          {photo && (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              key={photo}
              src={photo}
              width={selected?.width ?? (scene === 'thanks' ? 840 : 600)}
              height={selected?.height ?? (scene === 'thanks' ? 600 : 840)}
              alt={`${selected ? selected.name + ' — ' : ''}${t(scene)}: ${label}`}
            />
          )}
        </div>
        {editor && selected && (
          <>
            <div
              role="group"
              className={styles.swatches}
              aria-label={t('styles')}
            >
              {collections.map((group, index) => {
                const item = group[editor];
                const thumb = images[scene + ':' + item.id];
                return (
                  <button
                    type="button"
                    key={item.id}
                    aria-label={item.name}
                    aria-pressed={choice === index}
                    onClick={() => setChoice(index)}
                  >
                    {thumb && (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={thumb}
                        width={item.width}
                        height={item.height}
                        alt=""
                      />
                    )}
                  </button>
                );
              })}
            </div>
            {details && photo ? (
              <Button asChild className="min-h-11 w-full">
                <a
                  href={selected.href}
                  onClick={(event) => {
                    if (!saveCrestDetails(selected.href, details)) {
                      event.preventDefault();
                      setStorageFailed(true);
                    }
                  }}
                >
                  {t(`edit_${scene}`)}
                </a>
              </Button>
            ) : (
              <Button className="min-h-11 w-full" disabled>
                {t(`edit_${scene}`)}
              </Button>
            )}
            {storageFailed && <p role="alert">{t('handoff_error')}</p>}
          </>
        )}
      </div>
      <div className="space-y-5 px-5 pb-5 sm:px-6 sm:pb-6">
        {imageFailed && (
          <p role="status" className="text-destructive text-sm">
            {t('image_error')}
          </p>
        )}
        <details className="rounded-xl border p-4">
          <summary className="cursor-pointer text-sm font-medium">
            {t('delivery_title')}
          </summary>
          <ul className="mt-3 list-disc space-y-2 pl-4 text-sm">
            <li>{t('delivery_files')}</li>
            <li>{t('delivery_guide')}</li>
            <li>
              {dimensions
                ? t('dimensions', dimensions)
                : t('dimensions_pending')}
            </li>
            <li>{t('original_note')}</li>
          </ul>
        </details>
        <details className="rounded-xl border p-4">
          <summary className="cursor-pointer text-sm font-medium">
            {t('how_title')}
          </summary>
          <p className="text-muted-foreground mt-3 text-sm leading-relaxed">
            {t('how_body')}
          </p>
          <p className="text-muted-foreground mt-2 text-xs">
            {t('print_note')}
          </p>
        </details>
        <a
          href="#wedding-pricing"
          className="text-primary inline-block text-sm font-medium underline underline-offset-4"
        >
          {paid ? t('download_link') : t('purchase_link')}
        </a>
      </div>
    </section>
  );
}
