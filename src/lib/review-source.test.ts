import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { cleanSourceUrl, overallRating } from "./review-source";

const migration = readFileSync(new URL("../../supabase/migrations/0063_review_sources_and_menu.sql", import.meta.url), "utf8");

test("overallRating counts only ratings a visitor can trace", () => {
  assert.deepEqual(overallRating([]), { average: 0, count: 0 });
  assert.deepEqual(
    overallRating([
      { rating: 5, verified: true },
      { rating: 4, source: "fiverr" },
      { rating: 5, source: "vgen" },
      { rating: 1 }, // no source and not verified
      { verified: true }, // no stars
    ]),
    { average: 4.7, count: 3 },
  );
});

test("cleanSourceUrl only lets https links through", () => {
  assert.equal(cleanSourceUrl(" https://vgen.co/someone "), "https://vgen.co/someone");
  assert.equal(cleanSourceUrl("http://vgen.co/someone"), null);
  assert.equal(cleanSourceUrl("javascript:alert(1)"), null);
  assert.equal(cleanSourceUrl(""), null);
});

test("0063 adds sources, replaces the old menu once and keeps later menu edits", async () => {
  const pg = new PGlite();
  await pg.exec(`
    create table testimonials (id int primary key, request_id uuid, rating int);
    create table site_settings (id int primary key, nav_links jsonb not null default '[]');
    insert into site_settings values (1, '[{"label":"Blog","href":"/blog"},{"label":"Project","href":"/work"}]');
  `);
  await pg.exec(migration);
  const menu = async () =>
    (await pg.query<{ nav_links: { label: string }[] }>("select nav_links from site_settings")).rows[0].nav_links.map((l) => l.label);
  assert.deepEqual(await menu(), ["Services", "For Studios", "Work", "Shop", "About"]);

  await pg.exec(`update site_settings set nav_links = nav_links || '[{"label":"Blog","href":"/blog"}]'`);
  await pg.exec(migration);
  assert.equal((await menu()).length, 6);

  await pg.exec("insert into testimonials (id, source, source_url) values (1, 'fiverr', 'https://www.fiverr.com/x'), (2, null, null)");
  await assert.rejects(pg.exec("insert into testimonials (id, source) values (3, 'yelp')"));
  await assert.rejects(pg.exec("insert into testimonials (id, source, source_url) values (4, 'vgen', 'http://vgen.co')"));
  // A verified review was written here, so it can't be credited elsewhere.
  await assert.rejects(
    pg.exec("insert into testimonials (id, source, request_id) values (5, 'vgen', '11111111-1111-4111-8111-111111111111')"),
  );
  await pg.close();
});
