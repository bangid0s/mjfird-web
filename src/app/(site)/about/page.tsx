import type { Metadata } from "next";
import Avatar from "@/components/ui/Avatar";
import SectionHeader from "@/components/ui/SectionHeader";
import MagneticButton from "@/components/ui/MagneticButton";
import Reveal from "@/components/motion/Reveal";
import AnimatedNumber from "@/components/ui/AnimatedNumber";
import Timeline from "@/components/about/Timeline";
import { getProfile } from "@/lib/data/profile";
import { getSiteSettings } from "@/lib/data/site-settings";
import { getStorefrontServices } from "@/lib/data/services";
import { getTestimonials } from "@/lib/data/testimonials";
import { ReviewAttribution } from "@/components/reviews/ReviewCard";
import Stars from "@/components/reviews/Stars";
import Link from "next/link";
import JsonLd from "@/components/seo/JsonLd";
import { personSchema } from "@/lib/structured-data";
import { SITE_URL } from "@/lib/site-url";

export const metadata: Metadata = {
  title: "About",
  description:
    "M.J. Fird is an Indonesian illustrator and graphic designer in Semarang: hand-drawn DnD character art, custom MTG and Pokémon card illustration, emotes and brand design for clients worldwide.",
};

export default async function AboutPage() {
  const [profile, settings, services, testimonials] = await Promise.all([
    getProfile(),
    getSiteSettings(),
    getStorefrontServices(),
    getTestimonials(),
  ]);
  // Pinned first, then newest: the same voice that leads the home page.
  const leadReview = testimonials[0];
  const meta = [settings.resumeRole, settings.resumeLocation].filter((part) => part?.trim());

  const paragraphs = settings.aboutDescription
    ? settings.aboutDescription
        .split("\n\n")
        .map((paragraph) => paragraph.trim())
        .filter(Boolean)
    : [profile.bio];

  return (
    <div>
      <JsonLd
        data={{
          "@context": "https://schema.org",
          "@type": "ProfilePage",
          url: `${SITE_URL}/about`,
          mainEntity: personSchema({
            ...profile,
            jobTitle: settings.resumeRole,
            location: settings.resumeLocation,
            knowsAbout: services.map((s) => s.title),
          }),
        }}
      />
      <div className="container-page grid gap-8 pb-[var(--space-section)] pt-8 sm:gap-10 sm:pt-20 lg:grid-cols-[0.85fr_1.15fr] lg:gap-16">
        <Reveal>
          {profile.avatarUrl ? (
            <Avatar
              src={profile.avatarUrl}
              alt={profile.name}
              sizes="(min-width: 1024px) 40vw, 100vw"
              // The frame takes the photo's own shape, so there's no empty
              // accent band whatever its proportions. Height is capped so a
              // tall portrait doesn't fill a phone's first screen.
              fit="natural"
              imageClassName="max-h-[45svh] sm:max-h-[60svh] lg:max-h-[78svh]"
            />
          ) : (
            <div className="aspect-[4/3] max-h-[40svh] w-full border border-line bg-bg-raised-2 sm:aspect-[16/11] sm:max-h-none lg:aspect-[4/5]" />
          )}
        </Reveal>

        <Reveal delay={80} className="flex flex-col justify-center gap-6">
          <p className="eyebrow eyebrow-accent">About</p>
          <div className="flex flex-col gap-3">
            <h1 className="display-lg max-w-2xl">{settings.aboutHeadline}</h1>
            {meta.length > 0 && <p className="mono-meta text-ink-muted">{meta.join(" · ")}</p>}
          </div>
          <div className="flex max-w-xl flex-col gap-4">
            {paragraphs.map((paragraph, i) => (
              <p key={i} className="text-body-lg text-pretty text-ink-muted">
                {paragraph}
              </p>
            ))}
          </div>
          {/* The page's job: turn "who is this" into "let's work together". */}
          <div className="mt-2 flex flex-wrap items-center gap-3">
            <MagneticButton href="/services" arrow cursorLabel="view">
              Start a commission
            </MagneticButton>
            {settings.aboutCtaLabel && (
              <MagneticButton href={settings.aboutCtaUrl} variant="secondary" cursorLabel="view">
                {settings.aboutCtaLabel}
              </MagneticButton>
            )}
          </div>
          {/* A plain, crawlable address: clients and press look for it here. */}
          {settings.contactEmail && (
            <p className="text-body text-ink-muted">
              Or email{" "}
              <a
                href={`mailto:${settings.contactEmail}`}
                className="text-ink underline decoration-line-strong underline-offset-4 transition-colors duration-[var(--duration-fast)] hover:text-accent hover:decoration-accent"
              >
                {settings.contactEmail}
              </a>
            </p>
          )}
        </Reveal>
      </div>

      {settings.stats.length > 0 && (
        <div className="border-t border-line">
          <div className="container-page grid grid-cols-2 gap-x-6 gap-y-10 py-14 sm:grid-cols-4">
            {settings.stats.map((stat, i) => (
              <Reveal key={stat.label} delay={i * 60}>
                <AnimatedNumber value={stat.value} suffix={stat.suffix} label={stat.label} />
              </Reveal>
            ))}
          </div>
        </div>
      )}

      {/* One client in their own words, straight after the numbers: the bio
          says what I do, this says what it was like. */}
      {leadReview && (
        <div className="border-t border-line">
          <Reveal
            as="figure"
            className="container-page grid gap-8 py-14 sm:py-20 lg:grid-cols-[1.5fr_1fr] lg:items-end lg:gap-16"
          >
            <blockquote className="flex flex-col gap-5">
              <span aria-hidden="true" className="block h-2 w-6 bg-accent" />
              {leadReview.rating ? <Stars rating={leadReview.rating} /> : null}
              <p className="display-sm line-clamp-[8] max-w-3xl whitespace-pre-line font-normal text-pretty">
                &ldquo;{leadReview.quote}&rdquo;
              </p>
            </blockquote>
            <div className="flex flex-col gap-6">
              <ReviewAttribution t={leadReview} size="h-12 w-12" />
              {testimonials.length > 1 && (
                <Link
                  href="/reviews"
                  className="label group inline-flex w-fit items-center gap-3 border border-line px-5 py-3 transition-colors duration-[var(--duration-fast)] hover:border-ink hover:text-ink"
                >
                  See all reviews
                  <span className="mono-meta">({testimonials.length})</span>
                  <span aria-hidden="true" className="transition-transform duration-[var(--duration-base)] group-hover:translate-x-1">
                    →
                  </span>
                </Link>
              )}
            </div>
          </Reveal>
        </div>
      )}

      <div className="border-y border-line bg-bg-raised/60">
        <div className="container-page py-[var(--space-section)]">
          <SectionHeader index={1} eyebrow="Timeline" title="How I got here" />
          <Timeline items={settings.aboutTimeline} />
        </div>
      </div>

      {services.length > 0 && (
        <div className="container-page pt-[var(--space-section)]">
          <SectionHeader
            index={2}
            eyebrow="What I make"
            title="Ways to work with me"
            description="Every commission has its own page with prices, turnaround and examples."
          />
          <ul className="flex flex-col border-b border-line">
            {services.slice(0, 6).map((service, i) => (
              <Reveal as="li" key={service.id} delay={Math.min(i * 50, 250)}>
                <Link
                  href={`/services/${service.slug}`}
                  data-cursor="view"
                  className="group grid grid-cols-[2.5rem_1fr_auto] items-baseline gap-4 border-t border-line py-5 sm:grid-cols-[4rem_1fr_auto] sm:py-6"
                >
                  <span className="mono-meta text-ink-faint">{String(i + 1).padStart(2, "0")}</span>
                  <span className="flex flex-col gap-1 sm:flex-row sm:items-baseline sm:gap-4">
                    <span className="display-sm transition-colors duration-[var(--duration-fast)] group-hover:text-accent-strong">
                      {service.title}
                    </span>
                    {service.category && <span className="spec text-ink-muted">{service.category}</span>}
                  </span>
                  <span
                    aria-hidden="true"
                    className="text-ink-muted transition-[transform,color] duration-[var(--duration-fast)] group-hover:translate-x-1 group-hover:text-accent-strong"
                  >
                    →
                  </span>
                </Link>
              </Reveal>
            ))}
          </ul>
          {services.length > 6 && (
            <Link href="/services" className="label mt-6 inline-flex items-center gap-2 hover:text-ink">
              All {services.length} services <span aria-hidden="true">→</span>
            </Link>
          )}
        </div>
      )}

      {settings.aboutSkills.length > 0 && (
        <div className="container-page py-[var(--space-section)]">
          <SectionHeader index={services.length > 0 ? 3 : 2} eyebrow="Toolkit" title="What I work with" />
          <div className="flex flex-wrap gap-2.5">
            {settings.aboutSkills.map((skill, i) => (
              <Reveal
                key={skill}
                delay={Math.min(i * 30, 240)}
                className="spec border border-line px-3.5 py-2 transition-colors duration-[var(--duration-fast)] hover:border-line-strong hover:text-ink"
              >
                {skill}
              </Reveal>
            ))}
          </div>
        </div>
      )}

      {/* Close on the next step rather than on a list of software. */}
      <div className="border-t border-line bg-bg-raised/60">
        <Reveal className="container-page flex flex-col gap-8 py-[var(--space-section)] lg:flex-row lg:items-end lg:justify-between">
          <div className="flex flex-col gap-4">
            <p className="eyebrow eyebrow-accent">Next step</p>
            <h2 className="display-lg max-w-2xl text-balance">Have a project in mind?</h2>
            <p className="max-w-xl text-body-lg text-pretty text-ink-muted">
              Pick a commission to see prices and book a slot, or ask about a monthly retainer if you need art
              every month.
            </p>
          </div>
          <div className="flex flex-col items-start gap-4 lg:items-end">
            <div className="flex flex-wrap gap-3">
              <MagneticButton href="/services" size="lg" arrow cursorLabel="view">
                Start a commission
              </MagneticButton>
              {settings.retainerEnabled && (
                <MagneticButton href="/contact?type=retainer" size="lg" variant="secondary">
                  {settings.retainerCtaLabel}
                </MagneticButton>
              )}
            </div>
            {settings.contactEmail && (
              <a
                href={`mailto:${settings.contactEmail}`}
                className="text-body-sm text-ink-muted underline decoration-line-strong underline-offset-4 hover:text-accent hover:decoration-accent"
              >
                {settings.contactEmail}
              </a>
            )}
          </div>
        </Reveal>
      </div>
    </div>
  );
}
