import { getTranslations, setRequestLocale } from 'next-intl/server';

import { envConfigs } from '@/config';
import { defaultLocale } from '@/config/locale';
import { PrintGuide } from '@/shared/components/wedding/print-guide';
import { homePrintGuide } from '@/shared/content/stationery-guides';
import { getMetadata } from '@/shared/lib/seo';
import { getAllConfigs } from '@/shared/models/config';
import { DynamicPage } from '@/shared/types/blocks/landing';
import HomePage from '@/themes/default/pages/home-page';

export const revalidate = 3600;
export const dynamic = 'force-static';
export const dynamicParams = false;

// The homepage is English-only: localized homepages (/zh, /ko, ...) were
// removed. `dynamicParams = false` turns any other locale into a 404, and
// middleware redirects those root URLs to the canonical English homepage.
export function generateStaticParams() {
  return [{ locale: defaultLocale }];
}

export const generateMetadata = getMetadata({
  metadataKey: 'pages.index.metadata',
  canonicalUrl: '/',
  alternateLocales: [defaultLocale],
});

// JSON-LD structured data for homepage
const baseUrl = envConfigs.app_url;

const breadcrumbJsonLd = {
  '@context': 'https://schema.org',
  '@type': 'BreadcrumbList',
  itemListElement: [
    {
      '@type': 'ListItem',
      position: 1,
      name: 'Home',
      item: baseUrl,
    },
  ],
};

function buildOrganizationJsonLd(logoUrl?: string) {
  return {
    '@context': 'https://schema.org',
    '@type': 'Organization',
    name: 'Wedding Crest Design',
    url: baseUrl,
    // Google uses this for the brand logo (knowledge panel / search results).
    ...(logoUrl ? { logo: logoUrl } : {}),
    description:
      'Design a custom wedding crest in minutes with AI-illustrated artwork and programmatic typography.',
  };
}

// FAQ schema built from the i18n FAQ section (spec: FAQ rich results)
function buildFaqJsonLd(items: Array<{ question: string; answer: string }>) {
  return {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: (items || []).map((item) => ({
      '@type': 'Question',
      name: item.question,
      acceptedAnswer: { '@type': 'Answer', text: item.answer },
    })),
  };
}

export default async function LandingPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  setRequestLocale(locale);

  const [t, tp, configs] = await Promise.all([
    getTranslations('pages.index'),
    getTranslations('pages.pricing'),
    getAllConfigs(),
  ]);

  // get page data
  const page: DynamicPage = t.raw('page');

  // Organization logo (admin-configured brand logo)
  const organizationJsonLd = buildOrganizationJsonLd(configs.app_logo || '');

  // FAQ items for structured data
  const faqItems =
    (page.sections?.faq?.items as Array<{
      question: string;
      answer: string;
    }>) || [];
  const faqJsonLd = buildFaqJsonLd(faqItems);

  // inject pricing section
  if (page.sections) {
    page.sections.pricing = {
      ...tp.raw('page.sections.pricing'),
    };
  }

  return (
    <>
      {/* Structured Data: BreadcrumbList */}
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(breadcrumbJsonLd) }}
      />
      {/* Structured Data: Organization */}
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: JSON.stringify(organizationJsonLd),
        }}
      />
      {/* Structured Data: FAQ */}
      {faqJsonLd.mainEntity.length > 0 && (
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(faqJsonLd) }}
        />
      )}
      <HomePage page={page} />
      {locale === 'en' && <PrintGuide {...homePrintGuide} />}
    </>
  );
}
