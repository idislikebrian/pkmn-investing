// Authenticated browser checks for /portfolio/exposure against the synthetic pkmn-dev database.
// Run after `npm run db:setup:dev`, then start the app at http://localhost:3100 with
// IMPORT_E2E_VERIFIED=1. Run `npm run test:e2e:exposure` from code/app.
// Uses the installed Google Chrome, headless. SQL checks use the branch-local Neon role.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { mkdir, mkdtemp, rm, unlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const appRoot = path.resolve(here, "..");
const appRequire = createRequire(path.join(appRoot, "package.json"));
const playwrightModule = await import(process.env.PLAYWRIGHT_MODULE ?? appRequire.resolve("playwright-core"));
const chromium = playwrightModule.chromium ?? playwrightModule.default?.chromium;
const neonModule = await import(appRequire.resolve("@neondatabase/serverless"));
const Pool = neonModule.Pool ?? neonModule.default?.Pool;
if (!chromium?.launch) throw new TypeError("Could not load chromium.launch from playwright-core.");
if (typeof Pool !== "function") throw new TypeError("Could not load Pool from @neondatabase/serverless.");
const { assertSafeDatabase } = await import(path.join(here, "lib", "db-guard.mjs"));
if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is required for the isolated pkmn-dev branch.");
assertSafeDatabase(process.env.DATABASE_URL, {
  action: "test:e2e:exposure",
  urlLabel: "DATABASE_URL",
  allowedHost: process.env.NEON_DEV_DATABASE_HOST,
  expectedDatabase: "neondb",
});
const pool = new Pool({ connectionString: process.env.DATABASE_URL });
const shots = path.resolve(appRoot, "../../docs/evidence/2026-11-27-exp/screenshots");
const diagnosticsFile = path.join(shots, "e2e-console-diagnostics.json");
const BASE = "http://localhost:3100";
const PASSWORD = "synthetic-dev-password";
const results = [];
const external = new Set();
const browserDiagnostics = [];
const diagnosticTasks = [];
let awaitedDiagnosticTasks = 0;
let importedEmail;
let browser;
let tempDir;
let failed = 0;

const sql = async (query) => {
  const { rows } = await pool.query(query);
  return rows[0] ? Object.values(rows[0])[0] : undefined;
};

async function check(name, run) {
  try {
    await run();
    results.push(["PASS", name]);
  } catch (error) {
    results.push(["FAIL", name, String(error.message).split("\n").slice(0, 6).join(" | ")]);
  }
}

async function consoleArgument(handle) {
  try {
    const value = await handle.jsonValue();
    if (typeof value === "string") return value;
    return JSON.stringify(value) ?? String(value);
  } catch {
    try {
      return await handle.evaluate((value) =>
        value instanceof Error ? `${value.name}: ${value.message}\n${value.stack ?? ""}` : String(value),
      );
    } catch {
      return handle.toString();
    }
  }
}

async function flushDiagnosticTasks() {
  while (awaitedDiagnosticTasks < diagnosticTasks.length) {
    const pending = diagnosticTasks.slice(awaitedDiagnosticTasks);
    awaitedDiagnosticTasks = diagnosticTasks.length;
    await Promise.all(pending);
  }
}

try {
await mkdir(shots, { recursive: true });
tempDir = await mkdtemp(path.join(tmpdir(), "pkmn-exp-acceptance-"));
browser = await chromium.launch({ channel: "chrome", headless: true });

async function newPage(width = 1280, height = 900) {
  const context = await browser.newContext({ viewport: { width, height } });
  const page = await context.newPage();
  page.on("request", (r) => { const u = new URL(r.url()); if (u.host !== "localhost:3100") external.add(u.host || u.protocol); });
  page.on("console", (message) => {
    if (message.type() !== "error") return;
    diagnosticTasks.push((async () => {
      browserDiagnostics.push({
        kind: "console-error",
        url: page.url(),
        text: message.text(),
        location: message.location(),
        args: await Promise.all(message.args().map(consoleArgument)),
      });
    })());
  });
  page.on("pageerror", (error) => {
    browserDiagnostics.push({ kind: "page-error", url: page.url(), name: error.name, message: error.message, stack: error.stack });
  });
  return page;
}

async function signIn(page, email) {
  await page.goto(`${BASE}/login`);
  await page.waitForLoadState("networkidle");
  await page.getByPlaceholder("Email").fill(email);
  await page.getByPlaceholder("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.waitForURL(`${BASE}/dashboard`);
}

const table = (page, selector) =>
  page.$$eval(`${selector} tbody tr`, (rows) => rows.map((r) => [...r.children].map((c) => c.textContent.trim())));
const breakdown = (page) => table(page, 'table[aria-labelledby="breakdown"]');
const stats = (page) =>
  page.$$eval('dl[aria-label="Concentration summary"] > div', (tiles) => tiles.map((t) => [...t.children].map((c) => c.textContent.trim())));
const drillRows = (page) => table(page, "#holdings table");
const text = (page) => page.locator("main").innerText();
const go = (page, query = "") => page.goto(`${BASE}/portfolio/exposure${query}`);

/** Elements poking past the viewport that are not inside their own horizontal scroller. */
const overflow = (page) =>
  page.evaluate(() => {
    const width = document.documentElement.clientWidth;
    const scrolls = (el) => { for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) if (["auto", "scroll"].includes(getComputedStyle(p).overflowX)) return true; return false; };
    return [...document.querySelectorAll("main *")]
      .filter((el) => { const b = el.getBoundingClientRect(); return b.width > 0 && (b.right > width + 0.5 || b.left < -0.5) && !scrolls(el); })
      .map((el) => `${el.tagName}.${el.className} right=${Math.round(el.getBoundingClientRect().right)}`)
      .slice(0, 5);
  });

await check("signed-out request redirects to /login", async () => {
  const page = await newPage();
  await go(page, "?by=rarity&bucket=Common");
  assert.equal(new URL(page.url()).pathname, "/login");
  assert.ok(!(await page.content()).includes("Cinderpup"));
});

const alex = await newPage();
await signIn(alex, "alex@synthetic.test");

await check("navigation link opens the page with set selected", async () => {
  await alex.getByRole("link", { name: "Exposure" }).click();
  await alex.waitForURL(`${BASE}/portfolio/exposure`);
  assert.equal(await alex.locator('nav[aria-label="Group exposure by"] a[aria-current="page"]').innerText(), "SET");
});

await check("set breakdown: copies, share, unique, Unknown last", async () => {
  assert.deepEqual(await breakdown(alex), [
    ["Emberfall", "13", "52.0%", "4"], ["Tidewater", "8", "32.0%", "3"],
    ["Glasshouse Promos", "3", "12.0%", "2"], ["Unknown", "1", "4.0%", "1"],
  ]);
});

await check("set concentration uses classified copies and states coverage", async () => {
  // Alex has 24 copies with a recorded set; the remaining Unknown copy stays in portfolio shares only.
  assert.deepEqual(await stats(alex), [
    ["Total copies", "25"], ["Unique cards", "10"],
    ["Largest set share", "54.2%", "Emberfall · of classified copies"],
    ["Top three sets share", "100%", "of classified copies · 3 groups"],
    ["Effective sets", "2.4", "equal-sized groups · classified copies"],
  ]);
  assert.match(await text(alex), /24 of 25 copies have a recorded set\./);
});

await check("rarity and variant breakdowns", async () => {
  await go(alex, "?by=rarity");
  assert.deepEqual((await breakdown(alex)).map((r) => r.slice(0, 2)), [["Common", "11"], ["Rare Holo", "6"], ["Uncommon", "4"], ["Promo", "3"], ["Unknown", "1"]]);
  await go(alex, "?by=variant");
  assert.deepEqual((await breakdown(alex)).map((r) => r.slice(0, 2)), [["Normal", "14"], ["Holo", "8"], ["Reverse Holo", "2"], ["Unknown", "1"]]);
});

await check("grading: default graded=false shows as Unknown, not Raw", async () => {
  await go(alex, "?by=grading");
  assert.deepEqual(await breakdown(alex), [["Raw", "4", "16.0%", "2"], ["Graded", "1", "4.0%", "1"], ["Unknown", "20", "80.0%", "8"]]);
  assert.match(await text(alex), /Unknown does not mean raw\./);
});

await check("totals reconcile with the dashboard", async () => {
  await alex.goto(`${BASE}/dashboard`);
  assert.match(await text(alex), /total cards\s+25\b/i);
});

await check("most-held cards combine rows and order deterministically", async () => {
  await go(alex);
  const items = await alex.$$eval('section[aria-labelledby="most-held"] li', (l) => l.map((i) => [i.querySelector("strong").textContent, i.lastElementChild.textContent]));
  assert.deepEqual(items, [
    ["Cinderpup", "6 copies · 24.0%"], ["Gloomtoad", "4 copies · 16.0%"],
    ["Ashen Warden of the Smouldering Northern Caldera", "3 copies · 12.0%"], ["Reefling", "3 copies · 12.0%"], ["Cinderpup", "2 copies · 8.0%"],
  ]);
});

await check("drill-down is URL addressable and sums to its bucket; reload, back and forward hold", async () => {
  await go(alex);
  await alex.getByRole("link", { name: "Emberfall", exact: true }).click();
  await alex.waitForURL(`${BASE}/portfolio/exposure?by=set&bucket=Emberfall#holdings`);
  const sum = async () => (await drillRows(alex)).reduce((n, r) => n + Number(r[1]), 0);
  assert.equal(await sum(), 13);
  assert.match(await text(alex), /13 copies · 4 unique cards · 52\.0% of all copies/);
  await alex.reload();
  assert.equal(await sum(), 13);
  await alex.getByRole("link", { name: "Tidewater", exact: true }).click();
  await alex.waitForURL(/bucket=Tidewater/);
  assert.equal(await sum(), 8);
  await alex.goBack();
  assert.match(alex.url(), /bucket=Emberfall/);
  assert.equal(await sum(), 13);
  await alex.goForward();
  assert.equal(await sum(), 8);
  await alex.getByRole("link", { name: "clear selection" }).click();
  await alex.waitForURL(/by=set#breakdown$/);
  assert.equal(await alex.locator("#holdings").count(), 0);
});

await check("Unknown and multi-word buckets drill down", async () => {
  await go(alex, "?by=grading&unknown=1");
  assert.equal((await drillRows(alex)).reduce((n, r) => n + Number(r[1]), 0), 20);
  await go(alex);
  await alex.getByRole("link", { name: "Glasshouse Promos", exact: true }).click();
  await alex.waitForURL(/Glasshouse/);
  assert.equal((await drillRows(alex)).length, 2);
});

await check("invalid parameters fall back to the unfiltered set view", async () => {
  await go(alex, "?by=price&bucket=Emberfall&userId=1");
  assert.equal((await breakdown(alex)).length, 4);
  assert.equal(await alex.locator("#holdings").count(), 0);
  await go(alex, "?by=set&bucket=%3Cscript%3Ealert(1)%3C%2Fscript%3E");
  assert.match(await text(alex), /No cards in your collection match this set\./);
});

await check("keyboard: dimensions and rows are reachable, show focus, and activate", async () => {
  await go(alex);
  const tabTo = async (label) => {
    for (let i = 0; i < 40; i++) {
      await alex.keyboard.press("Tab");
      const focused = await alex.evaluate(() => ({ text: document.activeElement.textContent.trim(), outline: getComputedStyle(document.activeElement).outlineStyle }));
      if (focused.text.toLowerCase() === label.toLowerCase()) return focused;
    }
    throw new Error(`never focused ${label}`);
  };
  assert.equal((await tabTo("rarity")).outline, "solid");
  await alex.keyboard.press("Enter");
  await alex.waitForURL(/by=rarity$/);
  assert.equal((await tabTo("Rare Holo")).outline, "solid");
  await alex.screenshot({ path: path.join(shots, "07-desktop-keyboard-focus.png") });
  await alex.keyboard.press("Enter");
  await alex.waitForURL(/bucket=Rare\+Holo#holdings$/);
  await alex.waitForFunction(() => document.activeElement?.id === "holdings", null, { timeout: 3000 });
  await alex.keyboard.press("Tab");
  assert.equal(await alex.evaluate(() => document.activeElement.textContent.trim()), "clear selection");
});

await check("semantics: one aria-current dimension, selected row marked, column headers", async () => {
  await go(alex, "?by=variant&bucket=Holo");
  assert.equal(await alex.locator('nav[aria-label="Group exposure by"] a[aria-current]').count(), 1);
  assert.equal(await alex.locator('a[aria-current="true"]').innerText(), "Holo");
  assert.equal(await alex.locator('table[aria-labelledby="breakdown"] thead th[scope="col"]').count(), 4);
});

await check("no price or currency appears in the page", async () => {
  for (const query of ["", "?by=rarity&bucket=Rare+Holo", "?by=grading&unknown=1"]) {
    await go(alex, query);
    assert.doesNotMatch(await text(alex), /\$|USD|unit price|line total/i);
  }
});

await check("isolation: Alex never sees Blair, even by naming Blair's set", async () => {
  await go(alex, "?by=set&bucket=Moonlit+Harbor&userId=999");
  assert.match(await text(alex), /No cards in your collection match this set\./);
  for (const q of ["", "?by=rarity", "?by=rarity&bucket=Secret+Rare", "?by=grading&unknown=1"]) {
    await go(alex, q);
    assert.ok(!(await alex.content()).includes("Blair Only"), q);
  }
});

const blair = await newPage();
await signIn(blair, "blair@synthetic.test");
await check("isolation: Blair sees only Blair, including the shared printing at Blair's quantity", async () => {
  await go(blair);
  assert.deepEqual((await breakdown(blair)).map((r) => r.slice(0, 2)), [["Emberfall", "40"], ["Moonlit Harbor", "12"]]);
  await go(blair, "?by=set&bucket=Tidewater");
  assert.match(await text(blair), /No cards in your collection match this set\./);
  await go(blair, "?by=set&bucket=Emberfall");
  assert.deepEqual((await drillRows(blair)).map((r) => [r[0], r[1]]), [["Cinderpup", "40"]]);
  assert.ok(!(await blair.content()).includes("Pyrelisk"));
});

await check("new account without a collection: empty state, and viewing creates no row", async () => {
  const page = await newPage(375, 700);
  await signIn(page, "casey@synthetic.test");
  // Sign-in lands on the dashboard, which provisions a row by design. Remove it to test this page alone.
  await sql("DELETE FROM users WHERE better_auth_user_id = 'synthetic-casey'");
  const before = await sql("SELECT count(*)::text FROM users");
  await go(page);
  assert.match(await text(page), /Nothing to analyze yet/);
  assert.equal(await sql("SELECT count(*)::text FROM users"), before);
  await page.screenshot({ path: path.join(shots, "09-mobile-375-empty.png"), fullPage: true });
});

await check("real flow: sign up, import a synthetic Dex file, see all copies as Unknown grading", async () => {
  const header = "Type;Category;Locale;Series;Set;Id;Number;Name;Variant;Rarity;Illustrator;Quantity;Price;Note 1;Note 2;Note 3;Note 4;Note 5";
  const row = (set, id, number, name, variant, rarity, qty) => `collection;Binder;International;Synthetic;${set};${id};${number};${name};${variant};${rarity};Nobody;${qty};$1.00;;;;;`;
  const csv = [header, row("Fernhollow", "syn-fern-1", "1/30", "Mossling", "Holo", "Rare", 3), row("Fernhollow", "syn-fern-2", "2/30", "Barkbeetle", "Normal", "Common", 5), row("Saltmarsh", "syn-salt-9", "9/40", "Mudskip", "Normal", "Common", 2)].join("\r\n");
  const file = path.join(tempDir, "synthetic-dex.csv");
  await writeFile(file, Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(csv, "utf16le")]));

  const page = await newPage();
  await page.goto(`${BASE}/sign-up`);
  await page.waitForLoadState("networkidle");
  await page.getByPlaceholder("Name").fill("Dana Synthetic");
  importedEmail = `dana-${Date.now()}@synthetic.test`;
  await page.getByPlaceholder("Email").fill(importedEmail);
  await page.getByPlaceholder("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Sign up" }).click();
  await page.waitForURL(`${BASE}/dashboard`);
  await page.goto(`${BASE}/import`);
  await page.waitForLoadState("networkidle");
  await page.getByLabel("Dex CSV file").setInputFiles(file);
  await page.getByRole("button", { name: "Import" }).click();
  await page.getByTestId("import-summary").waitFor();
  assert.match(await page.getByTestId("import-summary").innerText(), /Inserted 3, updated 0/);
  await go(page, "?by=grading");
  assert.deepEqual(await breakdown(page), [["Unknown", "10", "100%", "3"]]);
  assert.deepEqual((await stats(page)).map((s) => s[1]), ["10", "3", "unavailable", "unavailable", "unavailable"]);
  assert.match(await text(page), /Concentration is unavailable until at least one copy does\./);
  await page.screenshot({ path: path.join(shots, "08-desktop-imported-grading-unknown.png"), fullPage: true });
  await go(page);
  assert.deepEqual((await breakdown(page)).map((r) => r.slice(0, 3)), [["Fernhollow", "8", "80.0%"], ["Saltmarsh", "2", "20.0%"]]);
});

for (const width of [320, 375, 768, 1280]) {
  await check(`layout at ${width}px: nothing overflows the page in any view`, async () => {
    await alex.setViewportSize({ width, height: 900 });
    for (const q of ["", "?by=rarity&bucket=Rare+Holo", "?by=variant", "?by=grading&unknown=1"]) {
      await go(alex, q);
      assert.deepEqual(await overflow(alex), [], `${width} ${q}`);
    }
  });
}

await check("desktop and mobile navigation stays visible and clears the exposure heading", async () => {
  const expected = ["Dashboard", "Exposure", "Market", "Grading", "Tax", "Import"];
  for (const width of [320, 375, 768, 1280]) {
    await alex.setViewportSize({ width, height: 900 });
    await go(alex);
    const audit = await alex.evaluate(() => {
      const nav = document.querySelector("nav");
      const heading = document.querySelector("main p");
      if (!nav || !heading) return null;
      const navBox = nav.getBoundingClientRect();
      const headingBox = heading.getBoundingClientRect();
      return {
        links: [...nav.querySelectorAll("a")].map((link) => {
          const box = link.getBoundingClientRect();
          const style = getComputedStyle(link);
          return { label: link.textContent.trim(), visible: style.display !== "none" && style.visibility !== "hidden" && box.width > 0 && box.height > 0, inside: box.left >= -0.5 && box.right <= document.documentElement.clientWidth + 0.5 && box.top >= navBox.top && box.bottom <= navBox.bottom };
        }),
        headingTop: headingBox.top,
        navBottom: navBox.bottom,
      };
    });
    assert.ok(audit, `navigation or EXP heading missing at ${width}px`);
    assert.deepEqual(audit.links.map((link) => link.label), expected, `${width}px link labels`);
    assert.ok(audit.links.every((link) => link.visible && link.inside), `${width}px links clipped: ${JSON.stringify(audit.links)}`);
    assert.ok(audit.navBottom <= audit.headingTop, `${width}px navigation overlaps EXP heading`);
  }
});

await check("grading Unknown selection hydrates without browser errors", async () => {
  const before = browserDiagnostics.length;
  await go(alex, "?by=grading&unknown=1");
  await alex.waitForLoadState("networkidle");
  await flushDiagnosticTasks();
  const routeDiagnostics = browserDiagnostics.slice(before).filter((entry) => entry.url.includes("/portfolio/exposure?by=grading&unknown=1"));
  assert.deepEqual(routeDiagnostics, [], JSON.stringify(routeDiagnostics, null, 2));
});

const capture = async (name, width, query, fullPage = true) => {
  await alex.setViewportSize({ width, height: width < 500 ? 740 : 900 });
  await go(alex, query);
  await alex.waitForLoadState("networkidle");
  await alex.screenshot({ path: path.join(shots, `${name}.png`), fullPage });
};
await capture("01-desktop-set", 1280, "");
await capture("02-desktop-set-drilldown", 1280, "?by=set&bucket=Emberfall");
await capture("03-desktop-grading", 1280, "?by=grading");
await capture("04-mobile-375-set", 375, "");
await capture("05-mobile-320-grading-unknown", 320, "?by=grading&unknown=1");
await capture("06-tablet-768-rarity", 768, "?by=rarity");
await alex.setViewportSize({ width: 375, height: 740 });
await go(alex);
await alex.getByRole("link", { name: "Emberfall", exact: true }).click();
await alex.waitForURL(/#holdings$/);
await alex.screenshot({ path: path.join(shots, "10-mobile-375-after-choosing-row.png") });
await alex.setViewportSize({ width: 1280, height: 900 });
await alex.goto(`${BASE}/dashboard`);
await alex.screenshot({ path: path.join(shots, "11-desktop-existing-dashboard.png") });

await check("no requests left the machine", async () => assert.deepEqual([...external], []));
await flushDiagnosticTasks();
if (browserDiagnostics.length) {
  const diagnosticText = JSON.stringify(browserDiagnostics, null, 2);
  await writeFile(diagnosticsFile, diagnosticText);
  console.error(`Complete browser diagnostics written to ${diagnosticsFile}`);
  console.error(diagnosticText);
} else {
  await unlink(diagnosticsFile).catch(() => {});
}
await check("no browser console errors", async () => assert.deepEqual(browserDiagnostics, []));

failed = results.filter((r) => r[0] === "FAIL").length;
} finally {
  if (importedEmail) {
    try {
      await pool.query(`DELETE FROM users WHERE better_auth_user_id IN (SELECT id FROM better_auth_user WHERE email = $1)`, [importedEmail]);
      await pool.query(`DELETE FROM better_auth_user WHERE email = $1`, [importedEmail]);
    } catch {
      console.error("Could not remove the synthetic browser account; inspect the isolated pkmn-dev database before rerunning.");
    }
  }
  try {
    if (tempDir) await rm(tempDir, { recursive: true, force: true });
  } finally {
    try {
      if (browser) await browser.close();
    } finally {
      await pool.end();
    }
  }
}
for (const r of results) console.log(r.join("  "));
console.log(`\n${results.length - failed} passed, ${failed} failed`);
if (failed) process.exitCode = 1;
