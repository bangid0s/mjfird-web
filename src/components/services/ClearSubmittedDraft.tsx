"use client";

import { useEffect } from "react";
import { clearSubmittedDraft } from "@/lib/client/draft-store";

/** On the page a sent request lands on: forget the draft it came from. */
export default function ClearSubmittedDraft() {
  useEffect(() => clearSubmittedDraft(), []);
  return null;
}
