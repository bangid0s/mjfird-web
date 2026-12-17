import Link from "next/link";
import SmartImage from "@/components/media/SmartImage";
import type { Project } from "@/lib/placeholder-data";
import { cn } from "@/lib/cn";

/*
  One project on /work, laid out like the opening of a case study rather than
  a thumbnail: a large cover, and beside it what the client needed and what
  the work did for them. A buyer weighing a retainer reads outcomes, not
  titles, so the challenge and result lines carry the card; the full story
  stays on the project page.

  Rows alternate sides on desktop so a long list doesn't read as a column of
  identical blocks. Everything is one link, so the whole row is the target.
*/

/** First sentence-ish of a longer text, for a two-line teaser. */
function teaser(text: string, max = 190): string {
  const t = text.trim();
  if (t.length <= max) return t;
  const cut = t.slice(0, max);
  const stop = cut.lastIndexOf(". ");
  return stop > max * 0.5 ? cut.slice(0, stop + 1) : `${cut.slice(0, cut.lastIndexOf(" "))}…`;
}

export default function CaseStudyRow({
  project,
  index,
  priority = false,
}: {
  project: Project;
  /** Position in the list, for the "01" marker and the side the cover sits. */
  index: number;
  priority?: boolean;
}) {
  const hasCover = Boolean(project.cover) && !project.cover.startsWith("/placeholder");
  const byline = [project.client, project.year].filter(Boolean).join(" · ");
  const challenge = teaser(project.narrative.context);
  const result = teaser(project.narrative.result);
  const flip = index % 2 === 1;

  return (
    <Link
      href={`/work/${project.slug}`}
      data-cursor="view"
      className="group grid items-center gap-6 border-t border-line pt-8 sm:gap-8 sm:pt-10 lg:grid-cols-12 lg:gap-12"
    >
      <div
        className={cn(
          "relative aspect-[4/3] w-full overflow-hidden rounded-[var(--radius-lg)] border border-line bg-bg-raised-2 transition-colors duration-[var(--duration-fast)] group-hover:border-line-strong lg:col-span-7",
          flip && "lg:order-2",
        )}
      >
        {hasCover ? (
          <SmartImage
            src={project.cover}
            alt={project.title}
            priority={priority}
            sizes="(min-width: 1280px) 720px, (min-width: 1024px) 56vw, 100vw"
            className="object-cover transition-transform duration-[var(--duration-expressive)] ease-[var(--ease-freeze)] group-hover:scale-[1.03]"
          />
        ) : (
          <div className="absolute inset-0 flex items-center justify-center bg-gradient-to-br from-bg-raised to-bg-raised-2">
            <span className="eyebrow">{project.category}</span>
          </div>
        )}
      </div>

      <div className={cn("flex flex-col gap-5 lg:col-span-5", flip && "lg:order-1")}>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <span className="mono-meta text-ink">{String(index + 1).padStart(2, "0")}</span>
          {project.category && <span className="spec border border-line px-2 py-1">{project.category}</span>}
        </div>

        <div className="flex flex-col gap-2">
          <h2 className="display-md text-balance transition-colors duration-[var(--duration-fast)] group-hover:text-accent-strong">
            {project.title}
          </h2>
          {byline && <p className="label">{byline}</p>}
        </div>

        {challenge || result ? (
          <dl className="flex flex-col gap-4 border-l border-line pl-4">
            {challenge && (
              <div className="flex flex-col gap-1">
                <dt className="eyebrow">Challenge</dt>
                <dd className="text-body text-pretty text-ink-muted">{challenge}</dd>
              </div>
            )}
            {result && (
              <div className="flex flex-col gap-1">
                <dt className="eyebrow text-accent-strong">Result</dt>
                <dd className="text-body text-pretty text-ink">{result}</dd>
              </div>
            )}
          </dl>
        ) : (
          project.hook && <p className="text-body-lg text-pretty text-ink-muted">{project.hook}</p>
        )}

        <span className="inline-flex w-fit items-center gap-2 text-body-sm font-medium text-ink">
          Read the case study
          <span
            aria-hidden="true"
            className="transition-transform duration-[var(--duration-fast)] group-hover:translate-x-1"
          >
            →
          </span>
        </span>
      </div>
    </Link>
  );
}
