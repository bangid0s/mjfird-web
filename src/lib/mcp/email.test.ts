import { test } from "node:test";
import assert from "node:assert/strict";
import { simpleParser } from "mailparser";
import { buildDraft, quoteOriginal, replyRecipients, replySubject, buildEmailTools } from "./email";

test("reply subject adds Re: once", () => {
  assert.equal(replySubject("Commission request"), "Re: Commission request");
  assert.equal(replySubject("RE: hi"), "RE: hi");
  assert.equal(replySubject(""), "Re: (no subject)");
});

test("quote prefixes lines and caps length", () => {
  const q = quoteOriginal("a\nb", "Ana <ana@x.com>", new Date("2026-12-01T00:00:00Z"));
  assert.match(q, /wrote:\n> a\n> b$/);
  assert.equal(quoteOriginal(Array(100).fill("x").join("\n"), "x", undefined).split("\n").length, 61);
});

test("reply goes to Reply-To, skips our own address, reply-all adds others", async () => {
  const original = await simpleParser(
    "From: Ana <ana@x.com>\r\nReply-To: billing@x.com\r\nTo: info@mjfird.com, bob@x.com\r\nCc: INFO@mjfird.com, cy@x.com\r\nSubject: s\r\n\r\nhi",
  );
  const one = replyRecipients(original, "info@mjfird.com", false);
  assert.deepEqual(one.to.map((a) => a.address), ["billing@x.com"]);
  assert.equal(one.cc.length, 0);
  const all = replyRecipients(original, "info@mjfird.com", true);
  assert.deepEqual(all.cc.map((a) => a.address), ["bob@x.com", "cy@x.com"]);
});

test("draft is a threaded RFC 822 message from the right address", async () => {
  const raw = await buildDraft({
    from: { name: "FiRD Creative Studio", address: "info@mjfird.com" },
    to: [{ name: "Ana", address: "ana@x.com" }],
    subject: "Re: Halo",
    text: "Terima kasih!\n\n— Fird",
    inReplyTo: "<abc@x.com>",
    references: ["<root@x.com>", "<abc@x.com>"],
  });
  const back = await simpleParser(raw);
  assert.equal(back.from?.value[0].address, "info@mjfird.com");
  assert.equal(back.subject, "Re: Halo");
  assert.equal(back.inReplyTo, "<abc@x.com>");
  assert.match(back.text ?? "", /Terima kasih!/);
});

test("email tools are registered; only drafts/flags write", () => {
  const tools = buildEmailTools();
  assert.deepEqual(
    tools.filter((t) => t.writes).map((t) => t.name).sort(),
    ["mark_email", "save_new_draft", "save_reply_draft"],
  );
  assert.ok(!tools.some((t) => /send/.test(t.name)));
});

test("unset password gives a clear message, not a crash", async () => {
  delete process.env.MAIL_PASSWORD_BBOY;
  const list = buildEmailTools().find((t) => t.name === "list_emails")!;
  await assert.rejects(list.run({ account: "bboy", folder: "inbox", unread_only: false, limit: 5 }), /isn't set up yet/);
});
