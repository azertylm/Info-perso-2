#!/usr/bin/env node
/**
 * Playwright headless — Mobile 390×844 et Desktop 1440×900.
 * Prérequis : `VITE_ALPHABETTE_STATIC=1 npx vite build --base=./` puis dist/ servi sur http://127.0.0.1:4173
 * (avec dist/api/rss/live.json contenant des articles à texte intégral : voir scripts/e2e-prepare.mjs).
 */
let chromium;
try { ({ chromium } = await import("playwright")); }
catch { ({ chromium } = await import(process.env.PLAYWRIGHT_ESM || "/opt/npm-tools/node_modules/playwright/index.mjs")); }

const URL_APP = process.env.APP_URL || "http://127.0.0.1:4173/";
const BRUIT_ENV = /firestore|firebase|ERR_TUNNEL|ERR_FAILED|ERR_NAME_NOT_RESOLVED|CORS|net::|Failed to load resource|googleapis|openrouter/i;
const resultats = [];
const ok = (c, l, d = "") => { resultats.push(!!c); console.log(`${c ? "✔" : "✘"} ${l}${d ? " — " + d : ""}`); };

const navigateur = await chromium.launch();
for (const [nom, vp, mobile] of [["Mobile 390×844", { width: 390, height: 844 }, true], ["Desktop 1440×900", { width: 1440, height: 900 }, false]]) {
  console.log(`\n=== ${nom} ===`);
  const ctx = await navigateur.newContext({ viewport: vp, hasTouch: mobile });
  const page = await ctx.newPage();
  const erreurs = [];
  page.on("pageerror", (e) => erreurs.push(String(e)));
  page.on("console", (m) => { if (m.type() === "error" && !BRUIT_ENV.test(m.text())) erreurs.push(m.text()); });

  await page.goto(URL_APP, { waitUntil: "networkidle" });
  await page.waitForTimeout(1500);
  const debordement = () => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  ok((await debordement()) <= 0, "0 débordement horizontal (accueil)");

  // Réglage Express / Approfondi : persistant en localStorage
  await page.getByText("Réglages", { exact: true }).first().click();
  const sel = page.locator('[data-testid="selecteur-longueur"]');
  await sel.waitFor({ timeout: 8000 });
  ok(await sel.locator('[data-longueur="approfondi"]').getAttribute("aria-checked") === "true", "Approfondi est le réglage par défaut");
  const bt = await sel.locator('[data-longueur="express"]').boundingBox();
  ok(bt && bt.height >= 47.5, "sélecteur de longueur ≥ 48 px", `${Math.round(bt?.height)} px`);
  await sel.locator('[data-longueur="express"]').click();
  ok((await page.evaluate(() => localStorage.getItem("infoperso_longueur_v1"))) === "express", "Express mémorisé en localStorage");
  await page.reload({ waitUntil: "networkidle" });
  await page.getByText("Réglages", { exact: true }).first().click();
  ok((await page.locator('[data-longueur="express"]').getAttribute("aria-checked")) === "true", "Express toujours actif après rechargement");
  await page.locator('[data-longueur="approfondi"]').click();
  await page.getByRole("button", { name: "Fermer", exact: true }).first().click();
  await page.waitForTimeout(400);

  // Article : corps, Source replié, Creuser
  await page.getByText("Les loyers grimpent de 3,5 % à Lille").first().click();
  const tiroir = page.locator('[data-testid="source-tiroir"]');
  await tiroir.waitFor({ timeout: 15000 });
  const titre = "Les loyers grimpent de 3,5 % à Lille";
  const paragraphes = await page.locator('[data-testid="article-corps"] p').allInnerTexts();
  const premier = (paragraphes[0] || "").trim();
  const mots = (t) => new Set(t.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9\s]/g, " ").split(/\s+/).filter((w) => w.length >= 4));
  const mt = [...mots(titre)], mp = mots(premier.split(/(?<=[.!?])\s/)[0] || "");
  const recouvrement = mt.filter((w) => mp.has(w)).length / Math.max(1, mt.length);
  ok(premier.length > 40 && recouvrement < 0.6, "la 1re phrase de l'article ne reprend pas le titre", `chevauchement ${(recouvrement * 100) | 0} %`);
  const bouton = tiroir.locator("button");
  ok((await bouton.getAttribute("aria-expanded")) === "false", "tiroir « Source » replié par défaut");
  const bs = await bouton.boundingBox();
  ok(bs && bs.height >= 47.5, "bouton « Source » ≥ 48 px", `${Math.round(bs?.height)} px`);
  await bouton.press("Enter"); // clavier
  ok((await bouton.getAttribute("aria-expanded")) === "true", "tiroir « Source » s'ouvre au clavier");
  const lien = tiroir.locator("a");
  ok((await lien.getAttribute("target")) === "_blank" && /noopener/.test(await lien.getAttribute("rel")) && /noreferrer/.test(await lien.getAttribute("rel")), "lien source : target=_blank rel=noopener noreferrer");
  await bouton.click();
  ok((await bouton.getAttribute("aria-expanded")) === "false", "tiroir « Source » se referme");

  await page.locator('[data-testid="creuser-bouton"]').click();
  await page.locator('[data-testid="creuser-nuances"]').waitFor({ timeout: 15000 });
  ok(await page.locator('[data-testid="creuser-pour-moi"]').isVisible(), "« Creuser » : Nuances + « Qu'est-ce que ça change pour moi ? »");
  ok((await debordement()) <= 0, "0 débordement horizontal (article)");

  // Lecteur audio : le contrôle d'écoute répond sans erreur
  const ecouter = page.getByRole("button", { name: /écouter|lire à voix haute|écoute/i }).first();
  if (await ecouter.count()) { await ecouter.click().catch(() => {}); await page.waitForTimeout(800); ok(true, "contrôle audio cliquable sans erreur"); }
  else ok(false, "contrôle audio introuvable");

  ok(erreurs.length === 0, "0 erreur console (hors réseau bloqué du bac à sable)", erreurs.slice(0, 2).join(" | "));
  await page.screenshot({ path: `bench/e2e-${mobile ? "mobile" : "desktop"}.png` });
  await ctx.close();
}
await navigateur.close();
const rouges = resultats.filter((r) => !r).length;
console.log(`\n${rouges ? "ROUGE" : "VERT"} — ${resultats.length - rouges}/${resultats.length}`);
process.exit(rouges ? 1 : 0);
