"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { normalizeMediaUrl } from "@/lib/media";
import { parseDanceRecordCategory } from "@/lib/dance-record";
import type { ContentStatus } from "@/lib/supabase/types";

// ---------- media ----------
export async function createMedia(formData: FormData) {
  const supabase = await createClient();
  await supabase.from("dance_media").insert({
    kind: String(formData.get("kind") ?? "photo"),
    url: normalizeMediaUrl(String(formData.get("url") ?? "")),
    caption: String(formData.get("caption") ?? ""),
    status: String(formData.get("status") ?? "draft") as ContentStatus,
  });
  revalidatePath("/admin/dance");
  revalidatePath("/dance");
}

export async function updateMedia(id: string, formData: FormData) {
  const supabase = await createClient();
  await supabase
    .from("dance_media")
    .update({
      kind: String(formData.get("kind") ?? "photo"),
      url: normalizeMediaUrl(String(formData.get("url") ?? "")),
      caption: String(formData.get("caption") ?? ""),
      status: String(formData.get("status") ?? "draft") as ContentStatus,
    })
    .eq("id", id);
  revalidatePath("/admin/dance");
  revalidatePath("/dance");
}

export async function deleteMedia(id: string) {
  const supabase = await createClient();
  await supabase.from("dance_media").delete().eq("id", id);
  revalidatePath("/admin/dance");
  revalidatePath("/dance");
}

export async function reorderMedia(orderedIds: string[]) {
  const supabase = await createClient();
  await Promise.all(
    orderedIds.map((id, index) =>
      supabase.from("dance_media").update({ sort_order: index }).eq("id", id),
    ),
  );
  revalidatePath("/admin/dance");
  revalidatePath("/dance");
}

// ---------- dance record (achievements, judging, teaching, organizing) ----------
function battleFields(formData: FormData) {
  return {
    year: String(formData.get("year") ?? ""),
    event: String(formData.get("event") ?? ""),
    result: String(formData.get("result") ?? ""),
    category: parseDanceRecordCategory(formData.get("category")),
  };
}

// Until migration 0060 adds battles.category, a write that names it fails.
// Retry without it so achievements keep saving on an older database.
function isMissingCategoryColumn(error: { message?: string } | null) {
  return Boolean(error?.message?.includes("category"));
}

export async function createBattle(formData: FormData) {
  const supabase = await createClient();
  const fields = battleFields(formData);
  const { error } = await supabase.from("battles").insert(fields);
  if (isMissingCategoryColumn(error)) {
    const { category: _category, ...rest } = fields;
    void _category;
    await supabase.from("battles").insert(rest);
  }
  revalidatePath("/admin/dance");
  revalidatePath("/dance");
}

export async function updateBattle(id: string, formData: FormData) {
  const supabase = await createClient();
  const fields = battleFields(formData);
  const { error } = await supabase.from("battles").update(fields).eq("id", id);
  if (isMissingCategoryColumn(error)) {
    const { category: _category, ...rest } = fields;
    void _category;
    await supabase.from("battles").update(rest).eq("id", id);
  }
  revalidatePath("/admin/dance");
  revalidatePath("/dance");
}

export async function deleteBattle(id: string) {
  const supabase = await createClient();
  await supabase.from("battles").delete().eq("id", id);
  revalidatePath("/admin/dance");
  revalidatePath("/dance");
}

export async function reorderBattles(orderedIds: string[]) {
  const supabase = await createClient();
  await Promise.all(
    orderedIds.map((id, index) => supabase.from("battles").update({ sort_order: index }).eq("id", id)),
  );
  revalidatePath("/admin/dance");
  revalidatePath("/dance");
}
