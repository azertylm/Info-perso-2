#!/usr/bin/env node
/**
 * Contrôle du stockage des articles : npx tsx scripts/test-stockage-articles.mjs
 */
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import {
  CLE_ANCIENNE, CLE_ARTICLES, completerAvecSecours, effacerArticles, enregistrerArticles, lireArticles,
} from "../src/lib/stockageArticles.ts";
import { avecDatePublication, deduplicateArticlesList, ensureArticleDeepData, formatArticleDateTime, getArticleRelativeTime } from "../src/lib/articleEnricher.ts";

let quota = Infinity;
const memoire = new Map();
globalThis.localStorage = {
  getItem: (k) => memoire.get(k) ?? null,
  setItem: (k, v) => {
    const total = [...memoire].reduce((n, [c, x]) => n + (c === k ? 0 : x.length), 0) + String(v).length;
    if (total > quota) throw new Error("QuotaExceededError");
    memoire.set(k, String(v));
  },
  removeItem: (k) => memoire.delete(k),
};

const lot = JSON.parse(await readFile(new URL("../public/data/articles-20.json", import.meta.url), "utf8"));
const fiches = lot.articles;
const compter = (l) => deduplicateArticlesList(l).length;
const reel = (i, plus = {}) => ({
  id: 1000 + i, title: `Sujet numéro${i} différent unique${i}`, source: "Source", category: "Actualité",
  time: "", score: 90, emoji: "📰", tags: [], summary: `Résumé ${i}`, content: `${i} `.repeat(400),
  featured: false, createdAt: Date.now() - i * 1000, originalUrl: `https://exemple.test/${i}`, ...plus,
});
const reels = (n, depart = 0) => Array.from({ length: n }, (_, i) => reel(depart + i));
const vider = () => { memoire.clear(); quota = Infinity; };

test("le lot de secours : au moins 20 fiches, étiquetées, aucune supprimée par l'anti-doublon", () => {
  assert.ok(fiches.length >= 20);
  assert.equal(compter(fiches), fiches.length);
  for (const f of fiches) {
    assert.match(f.source, /pas une actualité/);
    assert.equal(f.isSecours, true);
    assert.ok(f.content.length >= 450, f.title);
    assert.equal(ensureArticleDeepData(f), f);
  }
});

test("première visite : 20 affichés, avec ou sans flux", () => {
  assert.equal(completerAvecSecours([], fiches, new Set(), compter).length, 20);
  const avecFlux = completerAvecSecours(reels(15), fiches, new Set(), compter);
  assert.equal(avecFlux.length, 20);
  assert.equal(avecFlux.filter((a) => a.isSecours).length, 5);
});

test("les fiches s'effacent quand le fil réel suffit, sauf celles gardées ; la liste stable n'est pas recréée", () => {
  const debut = completerAvecSecours([], fiches, new Set(), compter);
  const plein = completerAvecSecours([...reels(25), ...debut], fiches, new Set([fiches[3].id]), compter);
  assert.equal(plein.length, 26);
  assert.equal(completerAvecSecours(plein, fiches, new Set([fiches[3].id]), compter), plein);
});

test("mise à jour du site : l'ancienne clé est reprise et conservée", () => {
  vider();
  const anciens = JSON.stringify(reels(30));
  localStorage.setItem(CLE_ANCIENNE, anciens);
  assert.equal(lireArticles().length, 30);
  enregistrerArticles(lireArticles());
  assert.equal(lireArticles().length, 30);
  assert.equal(localStorage.getItem(CLE_ANCIENNE), anciens);
});

test("écriture : fusion par identifiant, adresse ou titre, jamais d'écrasement", () => {
  vider();
  enregistrerArticles(reels(30));
  enregistrerArticles(reels(3, 100));
  assert.equal(lireArticles().length, 33);
  enregistrerArticles([reel(1, { aiSummaryCustom: "mon résumé" }), reel(500, { originalUrl: "https://exemple.test/2/" }), reel(501, { title: reel(3).title.toUpperCase() })]);
  assert.equal(lireArticles().length, 33);
  assert.equal(lireArticles().find((a) => a.id === 1001).aiSummaryCustom, "mon résumé");
  enregistrerArticles([]);
  enregistrerArticles(fiches);
  assert.equal(lireArticles().length, 33);
});

test("texte en double stocké une seule fois puis restitué", () => {
  vider();
  const a = reel(1);
  enregistrerArticles([{ ...a, fullText: a.content }]);
  assert.ok(!localStorage.getItem(CLE_ARTICLES).includes('"fullText"'));
  assert.equal(lireArticles()[0].fullText, a.content);
});

test("navigateur plein : on allège les textes avant de retirer un article", () => {
  vider();
  localStorage.setItem(CLE_ANCIENNE, JSON.stringify(reels(30)));
  quota = 90_000;
  enregistrerArticles(reels(60, 100));
  assert.equal(lireArticles().length, 90);
});

test("navigateur saturé : la version déjà enregistrée reste intacte", () => {
  vider();
  enregistrerArticles(reels(25));
  const avant = localStorage.getItem(CLE_ARTICLES);
  quota = 10;
  enregistrerArticles(reels(5, 200));
  assert.equal(localStorage.getItem(CLE_ARTICLES), avant);
});

test("dépêches : la vraie date de publication, jamais une heure inventée", () => {
  const publie = Date.parse("2026-03-02T08:15:00Z");
  const remplacee = reel(1, { createdAt: Date.now(), time: "À l'instant", mainSource: { name: "Source", date: new Date(publie).toISOString() } });
  const corrigee = avecDatePublication(remplacee);
  assert.equal(corrigee.createdAt, publie);
  assert.equal(corrigee.time, formatArticleDateTime(corrigee));
  assert.equal(avecDatePublication(reel(2, { createdAt: publie })).createdAt, publie);
  const sansDate = avecDatePublication(reel(3, { dateInconnue: true }));
  assert.equal(sansDate.time, "Date non communiquée");
  assert.equal(formatArticleDateTime(sansDate), "Date non communiquée");
  assert.equal(getArticleRelativeTime(sansDate), "");
  vider();
  enregistrerArticles(reels(25));
  enregistrerArticles([corrigee]);
  assert.equal(lireArticles().length, 25);
  assert.equal(lireArticles().find((a) => a.id === corrigee.id).createdAt, publie);
});

test("seul l'effacement demandé vide la liste", () => {
  vider();
  enregistrerArticles(reels(5));
  effacerArticles();
  assert.equal(lireArticles().length, 0);
});
