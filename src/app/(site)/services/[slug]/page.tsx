import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import JsonLd from "@/components/seo/JsonLd";
import TrackOnView from "@/components/analytics/TrackOnView";
import NotifyForm from "@/components/slots/NotifyForm";
import { getSlotState } from "@/lib/data/slots";
import { startingPrice } from "@/lib/services/storefront";
import Reveal from "@/components/motion/Reveal";
import ServiceOrderPanel from "@/components/services/ServiceOrderPanel";
import ServiceSamples from "@/components/services/ServiceSamples";
import { getServiceSamples, samplesAsGalleryItems } from "@/lib/data/gallery";
import { ReviewBody } from "@/components/reviews/ReviewCard";
import Stars from "@/components/reviews/Stars";
import { getStorefrontService, getStorefrontServices } from "@/lib/data/services";
import { getServiceReviews } from "@/lib/data/testimonials";
import { breadcrumbSchema, serviceSchema } from "@/lib/structured-data";

export async function generateStaticParams() {
  const services = await getStorefrontServices();
  return services.map((s) => ({ slug: s.slug }));
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params;
  const service = await getStorefrontService(slug);
  if (!service) return {};
  return {
    title: service.title,
    description: service.description,
    // One address per service: ?package=… links point back here.
    alternates: { canonical: `/services/${service.slug}` },
    openGraph: {
      title: service.title,
      description: service.description,
      ...(service.coverUrl && { images: [{ url: service.coverUrl, alt: service.title }] }),
    },
  };
}

function Paragraphs({ text }: { text: string }) {
  return (
    <>
      {text
        .split(/\n\s*\n/)
        .map((p) => p.trim())
        .filter(Boolean)
        .map((p, i) => (
          <p key={i} className="whitespace-pre-line text-body-lg text-pretty text-ink-muted">
            {p}
          </p>
        ))}
    </>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="flex flex-col gap-5 border-t border-line pt-8">
      <h2 className="eyebrow">{title}</h2>
      {children}
    </section>
  );
}

export default async function ServicePage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const service = await getStorefrontService(slug);
  if (!service) notFound();

  const [reviews, gallerySamples, slots] = await Promise.all([
    getServiceReviews(service.id),
    getServiceSamples(service.id),
    getSlotState(),
  ]);
  const notify =
    slots.kind === "full" ? (
      <div className="mt-6">
        <NotifyForm service={service.slug} />
      </div>
    ) : null;
  // Gallery images filed under this service lead; samples typed on the service
  // itself (videos, process shots that aren't in the gallery) follow.
  const samples = [...gallerySamples, ...samplesAsGalleryItems(service.samples, "sample")];
  const hasSamples = samples.length > 0;

  return (
    <div className="container-page pb-[var(--space-section)] pt-10 sm:pt-14">
      <TrackOnView
        event="view_item"
        params={{ item_id: service.slug, item_name: service.title, value: startingPrice(service.packages) ?? undefined, currency: "USD" }}
      />
      <JsonLd
        data={{
          ...serviceSchema(service),
          ...(reviews.count > 0 && {
            aggregateRating: {
              "@type": "AggregateRating",
              ratingValue: reviews.average,
              reviewCount: reviews.count,
              bestRating: 5,
            },
          }),
        }}
      />

      <JsonLd
        data={breadcrumbSchema([
          { name: "Services", path: "/services" },
          { name: service.title, path: `/services/${service.slug}` },
        ])}
      />

      <nav aria-label="Breadcrumb" className="mb-8">
        <Link href="/services" className="spec text-ink-muted transition-colors hover:text-accent">
          ← All services
        </Link>
      </nav>

      <div className="grid gap-12 lg:grid-cols-[1fr_24rem] lg:gap-16">
        <div className="flex min-w-0 flex-col gap-10">
          <Reveal as="header" className="flex flex-col gap-4">
            {service.category && <p className="eyebrow eyebrow-accent">{service.category}</p>}
            <h1 className="display-lg text-balance">{service.title}</h1>
            {service.description && (
              <p className="max-w-2xl text-body-lg text-pretty text-ink-muted">{service.description}</p>
            )}
          </Reveal>

          {/* The cover leads, then the portfolio filed under this service. */}
          {(service.coverUrl || hasSamples) && (
            <Reveal className="flex flex-col gap-4">
              <ServiceSamples
                items={samples}
                cover={service.coverUrl ? { url: service.coverUrl, alt: service.title } : undefined}
              />
              {gallerySamples.length > 0 && (
                <Link
                  href={`/gallery?service=${encodeURIComponent(service.slug)}`}
                  className="self-start border border-line px-5 py-2.5 text-body-sm font-medium text-ink-muted transition-colors duration-[var(--duration-fast)] hover:border-accent hover:text-accent"
                >
                  See all {service.title} works in the gallery →
                </Link>
              )}
            </Reveal>
          )}

          {/* On phones the order panel sits here, right after the samples. */}
          <div id="order" className="scroll-mt-24 lg:hidden">
            <ServiceOrderPanel stickyBar service={service} rating={reviews.count > 0 ? { average: reviews.average, count: reviews.count } : undefined} />
            {notify}
          </div>

          {service.details && (
            <Section title="About this commission">
              <div className="flex max-w-2xl flex-col gap-4">
                <Paragraphs text={service.details} />
              </div>
            </Section>
          )}

          {(service.willDraw.length > 0 || service.wontDraw.length > 0) && (
            <Section title="What I will & won't do">
              <div className="grid gap-8 sm:grid-cols-2">
                {service.willDraw.length > 0 && (
                  <div className="flex flex-col gap-3">
                    <h3 className="text-body font-medium text-ink">Will do</h3>
                    <ul className="flex flex-col gap-2">
                      {service.willDraw.map((item) => (
                        <li key={item} className="flex items-start gap-2.5 text-body-sm text-ink-muted">
                          <span aria-hidden="true" className="text-accent">✓</span>
                          {item}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
                {service.wontDraw.length > 0 && (
                  <div className="flex flex-col gap-3">
                    <h3 className="text-body font-medium text-ink">Won&apos;t do</h3>
                    <ul className="flex flex-col gap-2">
                      {service.wontDraw.map((item) => (
                        <li key={item} className="flex items-start gap-2.5 text-body-sm text-ink-muted">
                          <span aria-hidden="true" className="text-ink-faint">✕</span>
                          {item}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            </Section>
          )}

          {reviews.count > 0 && (
            <section id="reviews" className="flex scroll-mt-28 flex-col gap-6 border-t border-line pt-8">
              <div className="flex flex-wrap items-baseline justify-between gap-3">
                <h2 className="eyebrow">Client reviews</h2>
                <p className="flex items-center gap-2 text-body-sm text-ink-muted">
                  <Stars rating={reviews.average} />
                  <span>
                    {reviews.average.toFixed(1)} · {reviews.count} verified review{reviews.count === 1 ? "" : "s"}
                  </span>
                </p>
              </div>
              <div className="grid gap-x-10 border-b border-line sm:grid-cols-2">
                {reviews.reviews.map((t) => (
                  <figure key={t.id} className="flex flex-col justify-between gap-6 border-t border-line py-7">
                    <ReviewBody t={t} showService={false} />
                  </figure>
                ))}
              </div>
            </section>
          )}

          {service.faq.length > 0 && (
            <Section title="FAQ">
              <div className="flex flex-col border-b border-line">
                {service.faq.map((item) => (
                  <details key={item.q} className="group border-t border-line first:border-t-0">
                    <summary className="flex cursor-pointer list-none items-center justify-between gap-4 py-4 text-body text-ink [&::-webkit-details-marker]:hidden">
                      {item.q}
                      <span aria-hidden="true" className="font-mono text-ink-faint transition-transform group-open:rotate-45">
                        +
                      </span>
                    </summary>
                    <p className="whitespace-pre-line pb-5 text-body-sm text-pretty text-ink-muted">{item.a}</p>
                  </details>
                ))}
              </div>
            </Section>
          )}

          {service.terms && (
            <Section title="Terms of service">
              <p className="max-w-2xl whitespace-pre-line text-body-sm text-pretty text-ink-muted">{service.terms}</p>
              {/* One source of truth: the service lists its own specifics, the
                  site-wide rules live on /terms. */}
              <p className="mt-4 text-body-sm text-ink-muted">
                Everything else (payment schedule, refunds, usage rights) is in the{" "}
                <Link
                  href="/terms#at-a-glance"
                  className="text-ink underline decoration-line-strong underline-offset-4 hover:text-accent"
                >
                  commission terms
                </Link>
                .
              </p>
            </Section>
          )}
        </div>

        <aside className="hidden lg:block">
          <div className="sticky top-[calc(var(--nav-h)+2rem)]">
            <ServiceOrderPanel service={service} rating={reviews.count > 0 ? { average: reviews.average, count: reviews.count } : undefined} />
            {notify}
          </div>
        </aside>
      </div>
    </div>
  );
}
