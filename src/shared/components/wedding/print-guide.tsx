import { envConfigs } from '@/config';

type Guide = {
  title: string;
  intro: string;
  items: readonly (readonly [string, ...string[]])[];
  app?: { name: string; path: string; price?: number };
};

function Schema({ data }: { data: object }) {
  return (
    <script
      type="application/ld+json"
      dangerouslySetInnerHTML={{
        __html: JSON.stringify(data).replace(/</g, '\\u003c'),
      }}
    />
  );
}

// Render answers in the initial HTML, even with JavaScript disabled.
export function PrintGuide({ title, intro, items, app }: Guide) {
  return (
    <section
      aria-labelledby="print-guide"
      className="mx-auto max-w-3xl px-4 pt-8 pb-16 md:pb-24"
    >
      {app && (
        <>
          <Schema
            data={{
              '@context': 'https://schema.org',
              '@type': 'SoftwareApplication',
              name: app.name,
              url: new URL(app.path, envConfigs.app_url).href,
              applicationCategory: 'DesignApplication',
              operatingSystem: 'Web browser',
              ...(app.price !== undefined && {
                offers: {
                  '@type': 'Offer',
                  priceCurrency: 'USD',
                  price: app.price,
                },
              }),
            }}
          />
          <Schema
            data={{
              '@context': 'https://schema.org',
              '@type': 'FAQPage',
              mainEntity: items.map(([name, ...paragraphs]) => ({
                '@type': 'Question',
                name,
                acceptedAnswer: {
                  '@type': 'Answer',
                  text: paragraphs.join(' '),
                },
              })),
            }}
          />
        </>
      )}
      <h2
        id="print-guide"
        className="font-serif text-2xl text-balance md:text-3xl"
      >
        {title}
      </h2>
      <p className="mt-3 mb-6 max-w-prose leading-relaxed">{intro}</p>
      <div className="divide-y border-y">
        {items.map(([question, ...paragraphs]) => (
          <details key={question} name="print-tips">
            <summary className="cursor-pointer py-4 font-medium underline-offset-4 hover:underline focus-visible:outline-2">
              <h3 className="inline">{question}</h3>
            </summary>
            <div className="max-w-prose space-y-3 pb-6 leading-relaxed">
              {paragraphs.map((text) => (
                <p key={text}>{text}</p>
              ))}
            </div>
          </details>
        ))}
      </div>
    </section>
  );
}
