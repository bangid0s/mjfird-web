import type { Metadata } from "next";
import SectionHeader from "@/components/ui/SectionHeader";
import VideoEmbed from "@/components/media/VideoEmbed";
import Reveal from "@/components/motion/Reveal";
import MagneticButton from "@/components/ui/MagneticButton";
import StillsGrid from "@/components/dance/StillsGrid";
import { getDanceMedia, getBattles } from "@/lib/data/dance";
import { getSiteSettings } from "@/lib/data/site-settings";
import { DANCE_RECORD_CATEGORIES, isWin, splitDanceResult } from "@/lib/dance-record";

export const metadata: Metadata = {
  title: "Dance",
  description:
    "MJFIRD's breaking reel, stills, battle achievements, and experience as a judge, teacher, and event organizer.",
};

// The at-a-glance index fills one row on a wide screen however many sections have entries.
const INDEX_COLS: Record<number, string> = {
  1: "grid-cols-1",
  2: "grid-cols-2",
  3: "grid-cols-2 lg:grid-cols-3",
  4: "grid-cols-2 lg:grid-cols-4",
};

// Dance bookings go to their own inbox, apart from commission inquiries.
const BOOKING_EMAIL = "bboy@mjfird.com";
const BOOKING_MAILTO = `mailto:${BOOKING_EMAIL}?${new URLSearchParams({
  subject: "Dance booking",
  body: "What for (judging / workshop / class / event):\nDate:\nCity / venue:\n\n",
})
  .toString()
  .replace(/\+/g, "%20")}`;

export default async function DancePage() {
  const [media, battles, settings] = await Promise.all([
    getDanceMedia(),
    getBattles(),
    getSiteSettings(),
  ]);
  // Entries without a URL are placeholders: a visitor should never see an empty frame.
  const stills = media.filter((m) => m.kind === "photo" && m.url);
  const videos = media.filter((m) => m.kind === "video" && m.url);
  const [featured, ...moreVideos] = videos;
  // Each section runs newest year first. Ties keep their saved sort_order
  // (Array.prototype.sort is stable), so admins still control same-year ordering.
  const orderedBattles = [...battles].sort(
    (a, b) => (parseInt(b.year, 10) || 0) - (parseInt(a.year, 10) || 0),
  );
  const recordSections = DANCE_RECORD_CATEGORIES.map((category) => ({
    ...category,
    rows: orderedBattles.filter((b) => b.category === category.value),
  })).filter((section) => section.rows.length > 0);

  return (
    <div>
      <div className="container-page pb-10 pt-14 sm:pt-20">
        <SectionHeader
          index={1}
          as="h1"
          eyebrow={settings.danceSectionEyebrow}
          title={settings.danceSectionTitle}
          description={settings.danceIntro}
          className="mb-0 sm:mb-0"
        />
      </div>

      {/* Featured reel. Hidden until there is one: an empty frame tells a visitor nothing. */}
      {featured && (
        <Reveal as="figure" className="container-page pb-[var(--space-block)]">
          <div className="aspect-video w-full overflow-hidden border border-line bg-bg-raised-2">
            <VideoEmbed url={featured.url} title={featured.caption || "Reel"} />
          </div>
          {featured.caption && <figcaption className="meta mt-3">{featured.caption}</figcaption>}
        </Reveal>
      )}

      {moreVideos.length > 0 && (
        <section aria-labelledby="dance-footage" className="container-page pb-[var(--space-block)]">
          <h2 id="dance-footage" className="display-sm mb-6">
            More footage
          </h2>
          <div className="grid gap-x-5 gap-y-8 sm:grid-cols-2 lg:grid-cols-3">
            {moreVideos.map((video, i) => (
              <Reveal as="figure" key={`${video.url}-${i}`} delay={(i % 3) * 60}>
                <div className="aspect-video w-full overflow-hidden border border-line bg-bg-raised-2">
                  <VideoEmbed url={video.url} title={video.caption} />
                </div>
                {video.caption && <figcaption className="meta mt-2.5 truncate">{video.caption}</figcaption>}
              </Reveal>
            ))}
          </div>
        </section>
      )}

      {stills.length > 0 && (
        <section aria-labelledby="dance-stills" className="container-page pb-[var(--space-section)]">
          <div className="mb-6 flex items-baseline justify-between gap-4">
            <h2 id="dance-stills" className="display-sm">
              Stills
            </h2>
            <span className="meta hidden sm:inline">Select a still to view it full size</span>
          </div>
          <StillsGrid stills={stills.map(({ url, caption }) => ({ url, caption }))} />
        </section>
      )}

      {recordSections.length > 0 && (
        <div className="border-t border-line bg-bg-raised/60">
          <div className="container-page py-[var(--space-section)]">
            <SectionHeader eyebrow="Dance record" title="On the record" className="sm:mb-12" />

            {/* The record at a glance. Each count is also a jump link to its list. */}
            <nav aria-label="Dance record sections" className="mb-16 sm:mb-20">
              <ul className={`grid border-l border-t border-line ${INDEX_COLS[recordSections.length] ?? INDEX_COLS[4]}`}>
                {recordSections.map((section) => (
                  <li key={section.value} className="border-b border-r border-line">
                    <a
                      href={`#${section.value}`}
                      className="group flex h-full flex-col justify-between gap-6 p-4 transition-colors hover:bg-bg sm:p-6"
                    >
                      <span className="display-lg tabular-nums transition-colors group-hover:text-accent-strong">
                        {section.rows.length}
                      </span>
                      <span className="label text-ink">{section.label}</span>
                    </a>
                  </li>
                ))}
              </ul>
            </nav>

            <div className="flex flex-col gap-16 sm:gap-20">
              {recordSections.map((section) => {
                const isAchievement = section.value === "achievement";
                return (
                  <section
                    key={section.value}
                    id={section.value}
                    aria-labelledby={`${section.value}-title`}
                    className="scroll-mt-28 lg:grid lg:grid-cols-[16rem_1fr] lg:gap-12"
                  >
                    <div className="mb-5 lg:mb-0 lg:pt-5">
                      <h3 id={`${section.value}-title`} className="display-sm">
                        {section.title}
                      </h3>
                      <p className="meta mt-1.5">{section.label}</p>
                    </div>

                    <ol className="border-t border-line-strong">
                      {section.rows.map((b, i) => {
                        const { headline, detail } = splitDanceResult(b.result);
                        const win = isAchievement && isWin(headline);
                        return (
                          <li
                            key={`${b.year}-${b.event}-${i}`}
                            className="grid grid-cols-[3.25rem_1fr_auto] items-baseline gap-x-3 border-b border-line py-5 sm:grid-cols-[5rem_1fr_auto] sm:gap-x-4"
                          >
                            <span className="mono-meta">{b.year}</span>
                            <div className="min-w-0">
                              <p className="text-body-lg text-pretty text-ink">{b.event}</p>
                              {/* Achievements show the division here; other sections show the whole role. */}
                              {(isAchievement ? detail : b.result) && (
                                <p className="meta mt-1">{isAchievement ? detail : b.result}</p>
                              )}
                            </div>
                            {isAchievement && headline ? (
                              <span className="flex items-center gap-2 text-right font-[family-name:var(--font-display)] text-display-sm font-semibold tracking-tight text-ink">
                                {win && <span aria-hidden="true" className="inline-block size-2.5 bg-accent" />}
                                {headline}
                              </span>
                            ) : (
                              <span />
                            )}
                          </li>
                        );
                      })}
                    </ol>
                  </section>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* Booking: the record above is the pitch, this is what to do with it. */}
      <section aria-labelledby="dance-booking" className="tone-invert">
        <div className="container-page flex flex-col gap-8 py-[var(--space-section)] md:flex-row md:items-end md:justify-between">
          <div className="max-w-xl">
            <h2 id="dance-booking" className="display-md">
              Need a judge, a teacher or a host?
            </h2>
            <p className="mt-4 text-body-lg text-pretty text-ink-muted">
              I judge battles, teach foundations and footwork, and run events. Tell me the date, the city and
              what you have in mind.
            </p>
          </div>
          <div className="flex shrink-0 flex-col items-start gap-3 md:items-end">
            <MagneticButton href={BOOKING_MAILTO} variant="primary" size="lg">
              Email a booking request
            </MagneticButton>
            <p className="meta">
              or write to{" "}
              <a href={`mailto:${BOOKING_EMAIL}`} className="text-ink underline underline-offset-4 hover:text-accent-strong">
                {BOOKING_EMAIL}
              </a>
            </p>
          </div>
        </div>
      </section>
    </div>
  );
}
