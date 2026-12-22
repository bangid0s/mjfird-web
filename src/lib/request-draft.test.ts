import assert from "node:assert/strict";
import test from "node:test";
import { DRAFT_TTL_MS, draftHasContent, isRequestPath, parseDraft, type RequestDraft } from "./request-draft";

const NOW = 1_800_000_000_000;
const draft: RequestDraft = {
  savedAt: NOW - 1000,
  owner: null,
  name: "Ada",
  foundVia: "x",
  brief: "A knight and a very small dragon",
  sharing: "ok",
  answers: { q1: "blue", q2: ["a", "b"] },
  files: { refs: [{ id: "f1", name: "ref.png" }] },
};
const raw = (over: object = {}) => JSON.stringify({ ...draft, ...over });

test("a draft written before signing in opens for a guest and for whoever signs in", () => {
  assert.deepEqual(parseDraft(raw(), null, NOW), draft);
  assert.deepEqual(parseDraft(raw(), "user-a", NOW), draft);
});

test("a signed-in client's draft opens only for that account", () => {
  assert.equal(parseDraft(raw({ owner: "user-a" }), "user-a", NOW)?.brief, draft.brief);
  assert.equal(parseDraft(raw({ owner: "user-a" }), "user-b", NOW), null);
  assert.equal(parseDraft(raw({ owner: "user-a" }), null, NOW), null);
});

test("old, broken and missing drafts are ignored", () => {
  assert.equal(parseDraft(raw({ savedAt: NOW - DRAFT_TTL_MS - 1 }), null, NOW), null);
  assert.equal(parseDraft("{oops", null, NOW), null);
  assert.equal(parseDraft("[]", null, NOW), null);
  assert.equal(parseDraft(null, null, NOW), null);
});

test("malformed answers and files are dropped, not trusted", () => {
  const got = parseDraft(raw({ answers: { a: 3, b: ["x", 4] }, files: { refs: [{ id: 1 }, { id: "f", name: "n", path: 9 }], q: "no" } }), null, NOW);
  assert.deepEqual(got?.answers, { b: ["x"] });
  assert.deepEqual(got?.files, { refs: [{ id: "f", name: "n" }] });
});

test("draftHasContent ignores an untouched form", () => {
  const empty = { foundVia: "", brief: "  ", sharing: "", answers: { q: "" }, files: { refs: [] } };
  assert.equal(draftHasContent(empty), false);
  assert.equal(draftHasContent({ ...empty, brief: "hi" }), true);
  assert.equal(draftHasContent({ ...empty, files: { refs: [{ id: "f", name: "n" }] } }), true);
});

test("isRequestPath matches only request forms", () => {
  assert.equal(isRequestPath("/services/half-body/request"), true);
  assert.equal(isRequestPath("/services/half-body/request?package=a"), true);
  assert.equal(isRequestPath("/services/half-body"), false);
  assert.equal(isRequestPath("/account"), false);
});
