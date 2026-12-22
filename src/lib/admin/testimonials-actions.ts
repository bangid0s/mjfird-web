"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { cleanSourceUrl, isReviewSource } from "@/lib/review-source";
import type { ContentStatus, TestimonialRow } from "@/lib/supabase/types";

function parsePayload(formData: FormData) {
  return {
    quote: String(formData.get("quote") ?? ""),
    name: String(formData.get("name") ?? ""),
    role: String(formData.get("role") ?? ""),
    avatar_url: String(formData.get("avatar_url") ?? "") || null,
    status: String(formData.get("status") ?? "draft") as ContentStatus,
    ...sourceFields(formData),
  };
}

/** Rating and platform, sent only by the form for hand-added reviews. */
function sourceFields(formData: FormData): Partial<Pick<TestimonialRow, "rating" | "source" | "source_url">> {
  if (!formData.has("source")) return {};
  const source = formData.get("source");
  const rating = Number.parseInt(String(formData.get("rating") ?? ""), 10);
  return {
    rating: rating >= 1 && rating <= 5 ? rating : null,
    source: isReviewSource(source) ? source : null,
    source_url: isReviewSource(source) ? cleanSourceUrl(String(formData.get("source_url") ?? "")) : null,
  };
}

/**
 * Until 0063 is applied the source columns don't exist. A review without a
 * platform doesn't need them, so it still saves.
 */
async function saveReview(
  payload: ReturnType<typeof parsePayload>,
  save: (payload: Partial<TestimonialRow>) => PromiseLike<{ error: { code?: string; message: string } | null }>,
) {
  let { error } = await save(payload);
  if (error?.code === "PGRST204" && error.message.includes("source") && !payload.source) {
    const rest = { ...payload };
    delete rest.source;
    delete rest.source_url;
    ({ error } = await save(rest));
  }
  if (error) throw new Error(friendly(error.message));
}

function refreshPublic() {
  revalidatePath("/admin/testimonials");
  revalidatePath("/");
  revalidatePath("/reviews");
  revalidatePath("/resume");
  // Verified reviews also show on their service page.
  revalidatePath("/services", "layout");
}

function friendly(message: string) {
  if (message.includes("review_private")) return "The client asked to keep this review private, so it can't be published.";
  if (message.includes("verified_review_rpc_only")) return "Verified reviews can only be written by the client.";
  if (message.includes("source")) return "Review sources need database migration 0063_review_sources_and_menu.sql. Apply it in Supabase, then try again.";
  if (message.includes("featured")) return "Pinning needs database migration 0048_review_feed.sql. Apply it in Supabase, then try again.";
  return message;
}

export async function createTestimonial(formData: FormData) {
  const supabase = await createClient();
  await saveReview(parsePayload(formData), (payload) => supabase.from("testimonials").insert(payload));
  refreshPublic();
  redirect("/admin/testimonials");
}

export async function updateTestimonial(id: string, formData: FormData) {
  const supabase = await createClient();
  // For verified reviews the database keeps the client's quote and rating as written.
  await saveReview(parsePayload(formData), (payload) => supabase.from("testimonials").update(payload).eq("id", id));
  refreshPublic();
  redirect("/admin/testimonials");
}

/** One-click approve / unpublish from the list. */
export async function setTestimonialStatus(id: string, status: ContentStatus) {
  const supabase = await createClient();
  const { error } = await supabase.from("testimonials").update({ status }).eq("id", id);
  if (error) throw new Error(friendly(error.message));
  refreshPublic();
}

export async function deleteTestimonial(id: string) {
  const supabase = await createClient();
  await supabase.from("testimonials").delete().eq("id", id);
  refreshPublic();
}

/**
 * Pin one review to lead the home page, or unpin it. Only one can be pinned:
 * pinning a review unpins whichever one was pinned before.
 */
export async function setFeaturedTestimonial(id: string, featured: boolean) {
  const supabase = await createClient();
  if (featured) {
    const { error: clearError } = await supabase.from("testimonials").update({ featured: false }).eq("featured", true).neq("id", id);
    if (clearError) throw new Error(friendly(clearError.message));
  }
  const { error } = await supabase.from("testimonials").update({ featured }).eq("id", id);
  if (error) throw new Error(friendly(error.message));
  refreshPublic();
}
