import Image from 'next/image';

import { getGalleryPreview } from '@/shared/wedding/marketing-image-previews';

export function HomeGalleryImage({
  src,
  alt,
  sizes,
  priority = false,
}: {
  src: string;
  alt: string;
  sizes: string;
  priority?: boolean;
}) {
  const preview = getGalleryPreview(src);
  const image = (
    <Image
      src={preview?.src ?? src}
      unoptimized={
        !!preview || src.startsWith('https://images.weddingcrestdesign.com/')
      }
      alt={alt}
      width={640}
      height={640}
      sizes={sizes}
      quality={60}
      fetchPriority={priority ? 'high' : undefined}
      loading={priority ? 'eager' : 'lazy'}
      className="aspect-square h-auto w-full object-cover"
    />
  );

  return preview ? (
    <picture>
      <source srcSet={preview.srcSet} sizes={sizes} type="image/webp" />
      {image}
    </picture>
  ) : (
    image
  );
}
