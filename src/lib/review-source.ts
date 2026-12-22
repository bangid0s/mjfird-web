import type { Testimonial } from "@/lib/placeholder-data";

/** Where a hand-added review was first posted. */
export const REVIEW_SOURCES = [
  { value: "fiverr", label: "Fiverr" },
  { value: "vgen", label: "VGen" },
  { value: "other", label: "another site" },
] as const;

export type ReviewSource = (typeof REVIEW_SOURCES)[number]["value"];

export function isReviewSource(value: unknown): value is ReviewSource {
  return REVIEW_SOURCES.some((s) => s.value === value);
}

export function reviewSourceLabel(source: ReviewSource): string {
  return REVIEW_SOURCES.find((s) => s.value === source)!.label;
}

/** An https address, or null. Anything else never becomes a public link. */
export function cleanSourceUrl(raw: string): string | null {
  try {
    const url = new URL(raw.trim());
    return url.protocol === "https:" ? url.toString() : null;
  } catch {
    return null;
  }
}

/** Below this, an average says more about luck than about the work. */
export const MIN_RATINGS_FOR_HERO = 3;

/**
 * The average over every published star rating a visitor can trace: verified
 * here, or credited to the platform it came from. A rating with neither is left
 * out. Not for structured data: search engines only accept ratings collected on
 * this site, which summarize() covers.
 */
export function overallRating(reviews: Pick<Testimonial, "rating" | "verified" | "source">[]) {
  const rated = reviews.filter((r) => typeof r.rating === "number" && (r.verified || r.source));
  const sum = rated.reduce((total, r) => total + (r.rating ?? 0), 0);
  return { average: rated.length ? Math.round((sum / rated.length) * 10) / 10 : 0, count: rated.length };
}
