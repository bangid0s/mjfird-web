import assert from "node:assert/strict";
import test from "node:test";
import { REFS, reorderFormPath, reorderFrom } from "@/lib/commissions/reorder";
import type { ServiceQuestion } from "@/lib/services/storefront";

const U = "22222222-2222-4222-8222-222222222222";
const question = (id: string, type: ServiceQuestion["type"], options: string[] = []) =>
  ({ id, label: id, type, required: false, options, help: "" }) as ServiceQuestion;
const old = {
  id: "r1", ref: 1020, contact_name: "Ann", brief: "A knight.\nA dragon.", sharing: "nda", package_id: "bust", package_name: "Bust Up",
  answers: [
    { id: "mood", label: "Mood", value: "Calm" },
    { id: "gone", label: "Removed", value: "x" },
    { id: "extras", label: "Extras", value: ["Sword", "Cape"] },
    { id: "sheet", label: "Sheet", value: ["my sheet.png"] },
    { id: "pose", label: "Pose", value: ["pose.jpg"] },
    { id: "found_via", label: "How did you find me?", value: "X / Twitter" },
  ],
  reference_paths: [`${U}/refs/1700000000000-ab1cd-pose.jpg`, `${U}/refs/1700000000001-ab1ce-my-sheet.png`],
  references_purged_at: null,
};
const questions = [
  question("mood", "select", ["Calm", "Angry"]),
  question("extras", "checkbox", ["Cape"]),
  question("sheet", "file"),
  question("pose", "file"),
];
const service = { packages: [{ id: "bust" }], questions };

test("the old brief fills the form, and files go back under their question", () => {
  const { draft, missingPackage, filesGone } = reorderFrom(old, service);
  assert.equal(draft.brief, old.brief);
  assert.equal(draft.sharing, "nda");
  assert.equal(draft.foundVia, "returning");
  assert.deepEqual(draft.answers, { mood: "Calm", extras: ["Cape"] });
  assert.deepEqual(draft.files.sheet.map((f) => f.name), ["my-sheet.png"]);
  assert.deepEqual(draft.files.pose.map((f) => f.path), [old.reference_paths[0]]);
  assert.equal(missingPackage, null);
  assert.equal(filesGone, false);
});

test("what the service no longer offers is dropped, and said so", () => {
  const r = reorderFrom({ ...old, sharing: null, reference_paths: [], references_purged_at: "2026-12-01" }, {
    packages: [{ id: "full" }],
    questions: [question("mood", "select", ["Angry"])],
  });
  assert.deepEqual(r.draft.answers, {});
  assert.deepEqual(r.draft.files, {});
  assert.equal(r.draft.sharing, "");
  assert.equal(r.missingPackage, "Bust Up");
  assert.equal(r.filesGone, true);
});

test("without a file question, files go under References; a quote has no package to miss", () => {
  const r = reorderFrom({ ...old, package_id: "custom-quote" }, { packages: [], questions: [] });
  assert.equal(r.draft.files[REFS].length, 2);
  assert.equal(r.missingPackage, null);
});

test("the order choices travel in the address", () => {
  const base = { id: "r1", package_id: "bust", addons: [], extra_characters: 0, license_id: "personal" as const, background_id: null };
  assert.equal(reorderFormPath(base, "half-body"), "/services/half-body/request?from=r1&package=bust");
  assert.equal(
    reorderFormPath({ ...base, addons: [{ id: "a", name: "A", price: 1 }, { id: "b", name: "B", price: 1 }], extra_characters: 2, license_id: "commercial", background_id: "bg" }, "x"),
    "/services/x/request?from=r1&package=bust&addons=a%2Cb&characters=2&background=bg&license=commercial",
  );
});
