import type { DanceRecordCategory } from "@/lib/supabase/types";

export type { DanceRecordCategory };

/**
 * The sections of the dance record, in the order they appear on /dance.
 * `detailLabel` names the third column (the badge on the public page).
 */
export const DANCE_RECORD_CATEGORIES: {
  value: DanceRecordCategory;
  label: string;
  title: string;
  detailLabel: string;
  detailPlaceholder: string;
  eventPlaceholder: string;
}[] = [
  {
    value: "achievement",
    label: "Achievements",
    title: "Battle results",
    detailLabel: "Result",
    detailPlaceholder: "1st — 2v2",
    eventPlaceholder: "Battle / event name",
  },
  {
    value: "judge",
    label: "Judge experience",
    title: "Behind the judges' table",
    detailLabel: "Role",
    detailPlaceholder: "Judge — 1v1 Bboy",
    eventPlaceholder: "Battle / event name",
  },
  {
    value: "teacher",
    label: "Teaching experience",
    title: "Classes & workshops",
    detailLabel: "Format",
    detailPlaceholder: "Workshop",
    eventPlaceholder: "Studio / workshop / program",
  },
  {
    value: "organizer",
    label: "Event organizer",
    title: "Events I've built",
    detailLabel: "Role",
    detailPlaceholder: "Organizer",
    eventPlaceholder: "Event name",
  },
];

export function parseDanceRecordCategory(value: unknown): DanceRecordCategory {
  return DANCE_RECORD_CATEGORIES.some((c) => c.value === value)
    ? (value as DanceRecordCategory)
    : "achievement";
}
