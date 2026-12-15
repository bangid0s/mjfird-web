import { createPublicClient } from "@/lib/supabase/public";
import { isSupabaseConfigured } from "./config";
import type { DanceMediaRow, BattleRow } from "@/lib/supabase/types";
import { parseDanceRecordCategory, type DanceRecordCategory } from "@/lib/dance-record";

export type DanceMedia = { kind: "video" | "photo"; url: string; caption: string };
export type Battle = {
  year: string;
  event: string;
  result: string;
  category: DanceRecordCategory;
};

const placeholderMedia: DanceMedia[] = Array.from({ length: 8 }).map((_, i) => ({
  kind: "photo" as const,
  url: "",
  caption: `Still ${i + 1}`,
}));

const placeholderBattles: Battle[] = [
  { year: "2025", event: "Undercut Sessions Vol. 12", result: "1st — 2v2", category: "achievement" },
  { year: "2024", event: "KL Winter Cypher", result: "Finalist — 1v1", category: "achievement" },
  { year: "2023", event: "Regional Throwdown", result: "1st — Crew", category: "achievement" },
  { year: "2022", event: "Undercut Sessions Vol. 3", result: "2nd — 1v1", category: "achievement" },
  { year: "2025", event: "City Jam Kids Battle", result: "Judge — Kids 1v1", category: "judge" },
  { year: "2024", event: "Campus Breaking Cup", result: "Judge — 1v1 Bboy", category: "judge" },
  { year: "2025", event: "Foundations Weekly", result: "Regular class", category: "teacher" },
  { year: "2023", event: "Footwork Intensive", result: "Workshop", category: "teacher" },
  { year: "2025", event: "Undercut Sessions", result: "Founder & host", category: "organizer" },
];

export async function getDanceMedia(): Promise<DanceMedia[]> {
  if (!isSupabaseConfigured) return placeholderMedia;
  try {
    const supabase = createPublicClient();
    const { data, error } = await supabase
      .from("dance_media")
      .select("*")
      .eq("status", "published")
      .order("sort_order", { ascending: true });
    if (error || !data || data.length === 0) return placeholderMedia;
    return data.map((row: DanceMediaRow) => ({
      kind: row.kind,
      url: row.url,
      caption: row.caption ?? "",
    }));
  } catch {
    return placeholderMedia;
  }
}

export async function getBattles(): Promise<Battle[]> {
  if (!isSupabaseConfigured) return placeholderBattles;
  try {
    const supabase = createPublicClient();
    const { data, error } = await supabase
      .from("battles")
      .select("*")
      .order("sort_order", { ascending: true });
    if (error || !data || data.length === 0) return placeholderBattles;
    return data.map((row: BattleRow) => ({
      year: row.year,
      event: row.event,
      result: row.result ?? "",
      category: parseDanceRecordCategory(row.category),
    }));
  } catch {
    return placeholderBattles;
  }
}
