import assert from "node:assert/strict";
import test from "node:test";
import { isSpamInquiry } from "@/lib/inquiry-spam";

const spam = (message: string, extra = {}) => isSpamInquiry({ name: "Rina", message, ...extra });

test("prize-link messages like the December 2026 wave are spam", () => {
  for (const message of [
    "-> https://share.google/abc <<< Access a hidden prize. We have prepared this valuable prize with you in mind.",
    "> https://share.google/abc << This is your moment. Act now. You earned. Feel it",
    ">> https://share.google/abc << Kindly be advised that your request has been selected for a limited offer",
    ">> https://example.com <<< Special alert: your profile is currently to get a bonus.",
    "https://example.com Congratulations, open this today",
    "Congratulations! You have won. Open https://example.com today",
  ]) assert.equal(spam(message), true, message);
});

test("real briefs pass, links and prize talk included", () => {
  for (const message of [
    "I'd like a monthly character art retainer for our game.",
    "References here: https://drive.google.com/abc and <https://pinterest.com/x>. Need it by March.",
    "https://www.artstation.com/someone is the style I like. Can you do a full body in it?",
    "Card art for a tournament prize card, details at https://example.com/brief",
    "We need a poster for our giveaway. The winner can claim your print as a prize.",
  ]) assert.equal(spam(message), false, message);
});

test("a filled honeypot or a link in the name is spam", () => {
  const brief = "I'd like a character illustration.";
  assert.equal(spam(brief, { company: "Acme" }), true);
  assert.equal(spam(brief, { company: "" }), false);
  assert.equal(spam(brief, { name: "Win https://example.com" }), true);
});
