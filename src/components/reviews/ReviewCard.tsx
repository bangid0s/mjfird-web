import ClampedQuote from "@/components/reviews/ClampedQuote";
import ReviewAvatar from "@/components/reviews/ReviewAvatar";
import Stars from "@/components/reviews/Stars";
import VerifiedBadge from "@/components/reviews/VerifiedBadge";
import { reviewSourceLabel } from "@/lib/review-source";
import type { Testimonial } from "@/lib/placeholder-data";

/** Who said it. Always carries a mark: the portrait, or initials when there is none. */
export function ReviewAttribution({
  t,
  showService = true,
  size,
}: {
  t: Testimonial;
  showService?: boolean;
  size?: string;
}) {
  return (
    <figcaption className="flex flex-col gap-2.5">
      <span className="flex items-center gap-3">
        <ReviewAvatar src={t.avatarUrl} name={t.name} size={size} />
        <span className="flex min-w-0 flex-col">
          <span className="text-body-sm font-medium text-ink">{t.name}</span>
          {t.role && <span className="text-body-sm text-ink-muted">{t.role}</span>}
        </span>
      </span>
      {t.verified ? (
        <VerifiedBadge serviceTitle={showService ? t.serviceTitle : undefined} />
      ) : t.source ? (
        <SourceCredit source={t.source} url={t.sourceUrl} />
      ) : null}
    </figcaption>
  );
}

/** Where a review from another platform was first posted, linked when there is an address. */
function SourceCredit({ source, url }: { source: NonNullable<Testimonial["source"]>; url?: string }) {
  const text = `Posted on ${reviewSourceLabel(source)}`;
  if (!url) return <span className="mono-meta text-ink-muted">{text}</span>;
  return (
    <a
      href={url}
      target="_blank"
      rel="noopener noreferrer"
      className="mono-meta self-start text-ink-muted underline decoration-line-strong underline-offset-4 transition-colors hover:text-ink"
    >
      {text} <span aria-hidden="true">↗</span>
    </a>
  );
}

/** Quote + attribution. Stars show when it has a rating; verified ones also name the commission. */
export function ReviewBody({
  t,
  showService = true,
  clamp = false,
}: {
  t: Testimonial;
  showService?: boolean;
  /** Cut long quotes to four lines with a "Read more" toggle. */
  clamp?: boolean;
}) {
  return (
    <>
      <blockquote className="flex flex-col gap-4 text-body text-pretty text-ink">
        <span aria-hidden="true" className="block h-2 w-6 bg-accent" />
        {t.rating ? <Stars rating={t.rating} /> : null}
        {clamp ? <ClampedQuote text={t.quote} /> : <span className="whitespace-pre-line">{t.quote}</span>}
      </blockquote>
      <ReviewAttribution t={t} showService={showService} />
    </>
  );
}
