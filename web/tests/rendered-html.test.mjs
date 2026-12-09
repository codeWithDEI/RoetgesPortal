import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import test from "node:test";

const { items: publishedTopics } = JSON.parse(
  readFileSync(
    new URL("../public/data/datasets/topics.json", import.meta.url),
    "utf8",
  ),
);
const { latestComplete: sourceReview } = JSON.parse(
  readFileSync(new URL("../public/data/source-review.json", import.meta.url), "utf8"),
);
const { items: councilTopics } = JSON.parse(
  readFileSync(
    new URL("../public/data/views/council/items.json", import.meta.url),
    "utf8",
  ),
);
const localCouncilTopicCount = councilTopics.filter(
  (topic) =>
    topic.organizations.includes("municipality-roetgesbuettel") &&
    topic.relevantAreaIds.includes("municipality-roetgesbuettel"),
).length;

// Derive the expected order from data, independently of the application helper.
const topicsByExpectedUpdate = [...publishedTopics].sort((left, right) => {
  const dateComparison = right.dates.updatedAt.localeCompare(left.dates.updatedAt);
  return dateComparison || left.title.localeCompare(right.title, "de-DE");
});

const legalEnvironment = {
  LEGAL_OPERATOR_NAME: "Erika Prüfer",
  LEGAL_OPERATOR_STREET: "Prüfweg 1",
  LEGAL_OPERATOR_POSTAL_CODE: "12345",
  LEGAL_OPERATOR_CITY: "Prüfstadt",
  LEGAL_CONTACT_EMAIL: "kontakt@pruefportal.de",
  LEGAL_HOSTING_PROVIDER_NAME: "Prüfhost GmbH",
  LEGAL_HOSTING_PROCESSING_LOCATIONS: "Deutschland und EU/EWR",
  LEGAL_HOSTING_RETENTION_INFORMATION:
    "Providerseitige Betriebsdaten werden nach den geprüften Vertragsfristen gelöscht.",
  LEGAL_HOSTING_THIRD_COUNTRY_INFORMATION:
    "Eine Übermittlung durch den Hostinganbieter in Drittländer ist nicht vorgesehen.",
  LEGAL_EMAIL_PROVIDER_NAME: "Prüfmail GmbH",
  LEGAL_EMAIL_PROCESSING_LOCATIONS: "Deutschland und EU/EWR",
  LEGAL_EMAIL_THIRD_COUNTRY_INFORMATION:
    "Eine Übermittlung durch den Mailanbieter in Drittländer ist nicht vorgesehen.",
};

async function render(pathname = "/", environment = legalEnvironment) {
  const workerUrl = new URL("../dist/server/index.js", import.meta.url);
  workerUrl.searchParams.set("test", `${process.pid}-${Date.now()}`);
  const { default: worker } = await import(workerUrl.href);

  return worker.fetch(
    new Request(`http://localhost${pathname}`, {
      headers: { accept: "text/html" },
    }),
    {
      ...environment,
      ASSETS: {
        fetch: async () => new Response("Not found", { status: 404 }),
      },
    },
    {
      waitUntil() {},
      passThroughOnException() {},
    },
  );
}

test("server-renders the public topic overview", async () => {
  const response = await render("/themen");
  assert.equal(response.status, 200);
  assert.match(response.headers.get("content-type") ?? "", /^text\/html\b/i);
  assert.equal(response.headers.get("x-content-type-options"), "nosniff");
  assert.equal(response.headers.get("x-frame-options"), "DENY");
  assert.match(response.headers.get("content-security-policy") ?? "", /default-src 'self'/);

  const html = await response.text();
  assert.match(html, /<html lang="de">/i);
  assert.match(html, /Kommunale Themen im Überblick · RötgesPortal/);
  assert.match(html, /Was bewegt/);
  assert.match(
    html,
    new RegExp(`\\b${localCouncilTopicCount}(?:<!-- -->)* Themen aus dem Gemeinderat`),
  );
  assert.match(html, /Wohngebiet Aukenroth/);
  assert.match(html, /Themen durchsuchen/);
  assert.match(html, /Politische Ebene/);
  assert.match(html, /Gemeinderat Rötgesbüttel/);
  assert.match(html, /Rötgesbüttel \+ Samtgemeinde/);
  assert.match(html, /Themenstand/);
  assert.match(html, /Räumlicher Bezug/);
  assert.doesNotMatch(html, /Gesamte Samtgemeinde/);
  assert.match(html, /href="\/impressum"/);
  assert.doesNotMatch(html, /codex-preview|Your site is taking shape/i);
});

test("server-renders a source-backed topic detail", async () => {
  const response = await render("/themen/aukenroth-residential-development");
  assert.equal(response.status, 200);

  const html = await response.text();
  assert.match(html, /Wohngebiet Aukenroth/);
  assert.match(html, /Worum geht es\?/);
  assert.match(html, /Was ist bisher passiert\?/);
  assert.match(html, /Öffentliche Quellen/);
  assert.match(html, /Vorlage Rötg\/2026\/0298/);
  assert.match(html, /Neutral zusammengefasst/);
  assert.match(html, /Räumlicher Bezug/);
  assert.match(html, /Rötgesbüttel/);
});

test("renders the editorial source review in the shared header", async () => {
  const html = await (await render("/themen")).text();
  const header = html.match(/<header class="site-header">.*?<\/header>/s)?.[0];
  assert.ok(header);

  if (!sourceReview) {
    assert.match(header, /Für die offiziellen Quellen ist noch keine vollständige Prüfung dokumentiert\./);
    assert.doesNotMatch(header, /<time\b/);
    return;
  }

  const [year, month, day] = sourceReview.date.split("-");
  assert.match(header, /Offizielle Quellen zuletzt geprüft:/);
  assert.ok(header.includes(`<time dateTime="${sourceReview.date}">${day}.${month}.${year}</time>`));
  assert.ok(header.includes({
    "no-new-publications": "Keine neuen relevanten Veröffentlichungen gefunden.",
    incorporated: "Neue Veröffentlichungen wurden eingearbeitet.",
    "pending-editorial": "Neue Veröffentlichungen werden redaktionell geprüft.",
  }[sourceReview.outcome]));
  assert.match(header, /href="\/projekt#quellenpruefung"/);
  const projectHtml = await (await render("/projekt")).text();
  assert.match(projectHtml, /id="quellenpruefung"/);
});

test("ships wrapping source-review and narrow-header styles", () => {
  const assets = new URL("../dist/client/assets/", import.meta.url);
  const styles = readdirSync(assets)
    .filter((name) => name.endsWith(".css"))
    .map((name) => readFileSync(new URL(name, assets), "utf8"))
    .join("\n");

  assert.ok(/\.site-header__review-inner\s*\{[^}]*flex-wrap:\s*wrap/.test(styles));
  assert.ok(/\.site-header__review-inner strong\s*\{[^}]*flex-basis:\s*100%/.test(styles));
  const narrowHeader = /@media\s*\((?:max-width:\s*|width\s*<=\s*)360px\)\s*\{\s*\.site-header__inner\s*\{[^}]*display:\s*grid/;
  assert.ok(narrowHeader.test(styles));
});

test("separates the topic phase from the latest decision", async () => {
  const response = await render("/themen/automated-post-station");
  assert.equal(response.status, 200);

  const html = await response.text();
  assert.match(html, /Themenstand/);
  assert.match(html, /Angekündigt/);
  assert.match(html, /Letzte Entscheidung/);
  assert.match(html, /Zur Kenntnis genommen/);
  assert.match(html, /Grundlage des Themenstands/);
  assert.match(html, /Entscheidungsquelle öffnen/);
});

test("separates a verified event date from the editorial update", async () => {
  const response = await render("/themen/roetgesbuettel-council-election-results-2026");
  assert.equal(response.status, 200);
  const html = await response.text();
  assert.match(html, /Letzte belegte Entwicklung/);
  assert.match(html, /<time dateTime="2026-09-15">15\. September 2026<\/time>/i);
  assert.match(html, /Redaktionell aktualisiert<\/dt><dd>27\. September 2026<\/dd>/);
  assert.match(html, /Quelle zur Entwicklung öffnen/);
  assert.match(html, /href="https:\/\/www\.papenteich\.de\/loadDocument\.phtml\?FID=3716\.1990\.1&amp;Ext=PDF"/);

  const withoutActivity = await render("/themen/winter-service-agreement");
  assert.doesNotMatch(await withoutActivity.text(), /Letzte belegte Entwicklung/);
});

test("ships the activity index with source evidence and explicit coverage", () => {
  const { items, coverage } = JSON.parse(readFileSync(
    new URL("../public/data/latest-activity.json", import.meta.url), "utf8",
  ));
  assert.equal(coverage.publishedTopics, publishedTopics.length);
  assert.equal(coverage.topicsWithLatestActivity, items.length);
  for (const item of items) {
    const topic = publishedTopics.find((topic) => topic.id === item.id);
    assert.deepEqual(item.latestActivity, topic.latestActivity);
    assert.ok(topic.sources.some((source) => source.url === item.latestActivity.sourceUrl));
  }
});

test("publishes canonical and source-backed structured metadata", async () => {
  const overview = await render("/");
  assert.equal(overview.status, 200);
  const overviewHtml = await overview.text();
  assert.match(
    overviewHtml,
    /<link rel="canonical" href="https:\/\/roetgesportal\.de\/"/,
  );
  assert.match(overviewHtml, /"@type":"WebSite"/);
  assert.match(overviewHtml, /"name":"RötgesPortal"/);

  const legacyOverview = await render("/themen");
  assert.equal(legacyOverview.status, 200);
  assert.match(
    await legacyOverview.text(),
    /<link rel="canonical" href="https:\/\/roetgesportal\.de\/"/,
  );

  const detail = await render("/themen/aukenroth-residential-development");
  assert.equal(detail.status, 200);
  const detailHtml = await detail.text();
  assert.match(
    detailHtml,
    /<link rel="canonical" href="https:\/\/roetgesportal\.de\/themen\/aukenroth-residential-development"/,
  );
  assert.match(detailHtml, /property="og:title" content="Wohngebiet Aukenroth"/);
  assert.match(detailHtml, /name="twitter:title" content="Wohngebiet Aukenroth"/);
  assert.match(detailHtml, /"@type":"Article"/);
  assert.match(detailHtml, /"@type":"BreadcrumbList"/);
  assert.match(detailHtml, /"citation":\["https:\/\/www\.papenteich\.sitzung-online\.de\//);
  assert.doesNotMatch(detailHtml, /property="og:image"[^>]*og\.png/);
  assert.doesNotMatch(detailHtml, /name="twitter:image"[^>]*og\.png/);
});

test("publishes robots and sitemap discovery routes", async () => {
  const robots = await render("/robots.txt");
  assert.equal(robots.status, 200);
  assert.match(robots.headers.get("content-type") ?? "", /^text\/plain\b/i);
  const robotsText = await robots.text();
  assert.match(robotsText, /User-Agent: \*/i);
  assert.match(robotsText, /Disallow: \/api\//);
  assert.match(robotsText, /Disallow: \/data\//);
  assert.match(
    robotsText,
    /Sitemap: https:\/\/roetgesportal\.de\/sitemap\.xml/,
  );

  const sitemap = await render("/sitemap.xml");
  assert.equal(sitemap.status, 200);
  assert.match(sitemap.headers.get("content-type") ?? "", /^application\/xml\b/i);
  const sitemapXml = await sitemap.text();
  assert.match(sitemapXml, /<loc>https:\/\/roetgesportal\.de\/<\/loc>/);
  assert.match(
    sitemapXml,
    /<loc>https:\/\/roetgesportal\.de\/themen\/fire-service-procurements-2026<\/loc>/,
  );
  assert.doesNotMatch(sitemapXml, /preview\.roetgesportal\.de|\/themen<\/loc>/);
});

test("returns not found for an unknown topic", async () => {
  const response = await render("/themen/unknown-topic");
  assert.equal(response.status, 404);
});

test("server-renders project and trust pages", async () => {
  for (const [pathname, text] of [
    ["/projekt", "Transparenz, die man prüfen kann"],
    ["/barrierefreiheit", "Barrierefreiheit ist Teil des Fundaments"],
    ["/datenschutz", "So wenig personenbezogene Daten wie möglich"],
    ["/impressum", "Verantwortung klar benennen"],
    ["/kontakt", "Gemeinsam genauer werden"],
  ]) {
    const response = await render(pathname);
    assert.equal(response.status, 200);
    assert.match(await response.text(), new RegExp(text));
  }
});

test("server-renders the chronological update stream", async () => {
  const response = await render("/neu");
  assert.equal(response.status, 200);

  const html = await response.text();
  assert.match(html, /Neu &amp; aktualisiert/);
  assert.match(html, /Zuletzt bearbeitet/);
  assert.match(
    html,
    new RegExp(`${publishedTopics.length}(?:<!-- -->)* veröffentlichte Themen`),
  );
  assert.match(html, /RSS-Feed abonnieren/);
  assert.match(
    html,
    /rel="alternate" type="application\/rss\+xml" href="https:\/\/roetgesportal\.de\/feed\.xml"/,
  );
  assert.match(html, /Feuerschutz/);
  assert.match(html, /Beschaffung/);
  const topicLinks = [...html.matchAll(/<h3>\s*<a\b[^>]*href="([^"]+)"/g)]
    .map((match) => match[1]);
  assert.deepEqual(
    topicLinks,
    topicsByExpectedUpdate.map((topic) => `/themen/${topic.id}`),
    "The update stream must include every published topic in recent-update order",
  );
});

test("publishes a deterministic RSS update feed", async () => {
  const response = await render("/feed.xml");
  assert.equal(response.status, 200);
  assert.match(
    response.headers.get("content-type") ?? "",
    /^application\/rss\+xml\b/i,
  );
  assert.match(response.headers.get("cache-control") ?? "", /max-age=300/);

  const xml = await response.text();
  assert.match(xml, /^<\?xml version="1\.0" encoding="UTF-8"\?>/);
  assert.match(xml, /<rss version="2\.0"/);
  assert.match(xml, /<title>RötgesPortal – Neu und aktualisiert<\/title>/);
  assert.match(xml, /<atom:link href="https:\/\/roetgesportal\.de\/feed\.xml"/);
  const expectedTopics = topicsByExpectedUpdate.slice(0, 25);
  const items = [...xml.matchAll(/<item>([\s\S]*?)<\/item>/g)]
    .map((match) => match[1]);
  assert.equal(items.length, Math.min(25, publishedTopics.length));
  assert.deepEqual(
    items.map((item) => item.match(/<link>([^<]+)<\/link>/)?.[1]),
    expectedTopics.map((topic) => `https://roetgesportal.de/themen/${topic.id}`),
    "The feed must contain exactly the latest 25 topics, with German title ordering for equal dates",
  );
  for (const [index, item] of items.entries()) {
    const topic = expectedTopics[index];
    assert.equal(
      item.match(/<pubDate>([^<]+)<\/pubDate>/)?.[1],
      new Date(`${topic.dates.updatedAt}T00:00:00Z`).toUTCString(),
    );
    assert.equal((item.match(/<category>/g) ?? []).length, topic.categories.length);
  }
  assert.doesNotMatch(xml, /preview\.roetgesportal\.de/);

  const repeatedResponse = await render("/feed.xml");
  assert.equal(repeatedResponse.status, 200);
  assert.equal(await repeatedResponse.text(), xml);
});

test("renders complete legal and privacy disclosures from runtime configuration", async () => {
  const legalNotice = await render("/impressum");
  assert.equal(legalNotice.status, 200);
  const legalHtml = await legalNotice.text();
  assert.match(legalHtml, /Anbieterkennzeichnung/);
  assert.match(legalHtml, /Erika Prüfer/);
  assert.match(legalHtml, /Prüfweg 1/);
  assert.match(legalHtml, /mailto:kontakt@pruefportal.de/);
  assert.match(legalHtml, /§ 18 Abs. 1/);
  assert.match(legalHtml, /§ 18 Abs. 2/);
  assert.match(legalHtml, /Keine amtliche Veröffentlichung/);

  const privacyNotice = await render("/datenschutz");
  assert.equal(privacyNotice.status, 200);
  const privacyHtml = await privacyNotice.text();
  assert.match(privacyHtml, /Prüfhost GmbH/);
  assert.match(privacyHtml, /Prüfmail GmbH/);
  assert.match(privacyHtml, /Art. 6 Abs. 1 lit. f DSGVO/);
  assert.match(privacyHtml, /tile\.openstreetmap\.org/);
  assert.match(privacyHtml, /Angemessenheitsbeschluss/);
  assert.match(privacyHtml, /Prinzenstraße 5/);
  assert.match(privacyHtml, /Art. 22 DSGVO/);
  assert.match(privacyHtml, /Stand: 10. Oktober 2026/);
  assert.match(privacyHtml, /400 Tage/);
  assert.match(privacyHtml, /Unbekannte automatisierte Zugriffe/);
  assert.doesNotMatch(privacyHtml, /TODO|NOCH ANGEBEN|im Aufbau/i);
});

test("blocks every route when legal production values are missing or placeholders", async () => {
  const missingResponse = await render("/api/health", {});
  assert.equal(missingResponse.status, 503);
  assert.equal(missingResponse.headers.get("cache-control"), "no-store");

  const placeholderResponse = await render("/impressum", {
    ...legalEnvironment,
    LEGAL_OPERATOR_STREET: "<Straße und Hausnummer>",
  });
  assert.equal(placeholderResponse.status, 503);
  assert.doesNotMatch(await placeholderResponse.text(), /Straße und Hausnummer/);
});

test("server-renders the source-backed council map", async () => {
  const response = await render("/karte");
  assert.equal(response.status, 200);

  const html = await response.text();
  assert.match(html, /Wo werden Entscheidungen sichtbar\?/);
  assert.match(html, /12(?:<!-- -->)* verortete Themen/);
  assert.match(html, /Themen auf der Karte/);
  assert.match(html, /Ortsbezüge durchsuchen/);
  assert.match(html, /id="map-topic-search"/);
  assert.match(html, /Kartendaten: OpenStreetMap/);
  assert.match(html, /href="https:\/\/www\.openstreetmap\.org\/copyright"/);
  assert.match(html, /© OpenStreetMap contributors/);
  assert.match(html, /Kartenfehler bei OpenStreetMap melden/);
  assert.match(html, /Politische Ebene/);
  assert.match(html, /Gemeinderat Rötgesbüttel/);
  assert.match(html, /Rötgesbüttel \+ Samtgemeinde/);
  assert.match(html, /Räumlicher Bezug/);
  assert.doesNotMatch(html, /Gesamte Samtgemeinde/);
});

test("exposes a non-cached health endpoint", async () => {
  const response = await render("/api/health");
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("cache-control"), "no-store");

  const body = await response.json();
  assert.equal(body.status, "ok");
  assert.equal(body.service, "roetgesportal");
  assert.match(body.contentLastVerifiedAt, /^\d{4}-\d{2}-\d{2}$/);
});
