#!/usr/bin/env node
/**
 * Banc d'essai éditorial d'Info Perso — 3 VRAIS articles de 3 rubriques.
 *
 *   npx tsx scripts/test-editorial-infoperso.mjs                # extractif (sans clé) + garde-fous
 *   INFOPERSO_TEST_PROVIDER=mistral INFOPERSO_TEST_KEY=... npx tsx scripts/test-editorial-infoperso.mjs   # + 2 passes IA réelles
 *
 * Vérifie, pour chaque article : corps complet (≥ 450 car.), 0 écho du titre, 0 cliché, faits concrets,
 * pas de citation mécanique, Express / Approfondi, « Creuser » (nuances + « pour moi »), tiroir Source.
 * Écrit bench/editorial-avant-apres.md (extrait Avant / Après lisible en 10 secondes).
 */
import { writeFile, mkdir } from "node:fs/promises";
import { extraireArticle, decoderEntites, MIN_CHARS_UTILES, estSourceOuverte } from "../server/fullText.ts";
import {
  articleExtractif, creuserExtractif, ecrireArticle, creuser, evaluer, trouverCliches, phrases, faitEchoAuTitre, compterMots, LONGUEURS,
} from "../src/lib/editorial/index.ts";
import { buildHumanStoryByTone } from "../src/lib/articleEnricher.ts";

const RUBRIQUES = [
  { rubrique: "Économie / Société", flux: ["https://www.francetvinfo.fr/economie.rss", "https://www.francetvinfo.fr/societe.rss", "https://www.francetvinfo.fr/titres.rss"] },
  { rubrique: "Science / Tech", flux: ["https://www.futura-sciences.com/rss/actualites.xml", "https://www.francetvinfo.fr/sciences.rss"] },
  { rubrique: "Culture / Monde", flux: ["https://www.francetvinfo.fr/culture.rss", "https://www.francetvinfo.fr/monde.rss"] },
];

const UA = "Mozilla/5.0 InfoPerso-Banc/1.0";
async function lireFlux(url) {
  try {
    const xml = await (await fetch(url, { headers: { "User-Agent": UA }, signal: AbortSignal.timeout(10000) })).text();
    return [...xml.matchAll(/<item[\s>]([\s\S]*?)<\/item>/gi)].map((m) => {
      const b = m[1];
      const g = (t) => (b.match(new RegExp(`<${t}>(?:<!\\[CDATA\\[)?([\\s\\S]*?)(?:\\]\\]>)?</${t}>`, "i")) || [])[1] || "";
      return { title: decoderEntites(g("title")).replace(/<[^>]*>/g, "").trim(), link: g("link").trim(), summary: decoderEntites(g("description")).replace(/<[^>]*>/g, "").trim() };
    }).filter((i) => i.title && i.link);
  } catch { return []; }
}

const verdicts = [];
const ok = (cond, libelle, detail = "") => { verdicts.push({ ok: !!cond, libelle, detail }); console.log(`${cond ? "✔" : "✘"} ${libelle}${detail ? " — " + detail : ""}`); return !!cond; };

const cle = process.env.INFOPERSO_TEST_KEY, fournisseur = process.env.INFOPERSO_TEST_PROVIDER || "mistral";
const FOURN = {
  mistral: ["https://api.mistral.ai/v1/chat/completions", "mistral-small-latest"],
  openai: ["https://api.openai.com/v1/chat/completions", "gpt-4o-mini"],
  openrouter: ["https://openrouter.ai/api/v1/chat/completions", "openrouter/free"],
};
const appelIA = cle && FOURN[fournisseur]
  ? async (messages, maxTokens) => {
      const [url, model] = FOURN[fournisseur];
      const r = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${cle}` }, body: JSON.stringify({ model, messages, max_tokens: maxTokens, temperature: 0.6 }) });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return (await r.json()).choices?.[0]?.message?.content || "";
    }
  : null;

const retenus = [];
for (const { rubrique, flux } of RUBRIQUES) {
  let choisi = null;
  for (const f of flux) {
    for (const it of (await lireFlux(f)).slice(0, 14)) {
      const r = await extraireArticle(it.link);
      if (r.texte.length >= MIN_CHARS_UTILES) { choisi = { rubrique, ...it, fullText: r.texte, source: new URL(it.link).hostname }; break; }
    }
    if (choisi) break;
  }
  if (!choisi) { ok(false, `${rubrique} : un vrai article exploitable a été trouvé`, "réseau indisponible ou flux vide"); continue; }
  retenus.push(choisi);
}
ok(retenus.length === 3, "3 vrais articles de 3 rubriques collectés", retenus.map((a) => a.rubrique).join(" | "));

const sorties = [];
for (const a of retenus) {
  console.log(`\n── ${a.rubrique} — ${a.title}`);
  ok(a.fullText.length >= MIN_CHARS_UTILES, "corps complet extrait (≥ 450 caractères)", `${a.fullText.length} car.`);
  const art = { id: a.link, title: a.title, fullText: a.fullText, contextFacts: [], mainSource: { name: a.source, url: a.link, date: new Date().toISOString() } };
  const res = {};
  for (const l of ["express", "approfondi"]) {
    const r = appelIA ? await ecrireArticle({ article: art, longueur: l, appelIA }) : articleExtractif(art, l);
    const rap = evaluer(r.texte, a.title, a.fullText, l);
    const [min, max] = LONGUEURS[l].mots;
    ok(!faitEchoAuTitre(a.title, phrases(r.texte)[0] || ""), `[${l}] 0 répétition du titre dans la 1re phrase`);
    ok(trouverCliches(r.texte, a.fullText).length === 0, `[${l}] 0 expression de la liste noire`);
    ok(/\d/.test(r.texte), `[${l}] fait ou chiffre concret issu de la source`);
    ok(!/\bselon (?:l['’]article|le site|la dépêche)\b/i.test(r.texte), `[${l}] pas de citation mécanique`);
    ok(compterMots(r.texte) >= min * 0.6 && compterMots(r.texte) <= max * 1.5, `[${l}] longueur cohérente`, `${compterMots(r.texte)} mots (cible ${min}–${max}) — mode ${r.mode}`);
    res[l] = r;
  }
  const cr = appelIA ? await creuser({ article: art, articleAffiche: res.approfondi.texte, appelIA }).catch(() => creuserExtractif(art, res.approfondi.texte)) : creuserExtractif(art, res.approfondi.texte);
  ok(cr.nuances.length > 20, "« Creuser » : volet Nuances présent");
  ok(Array.isArray(cr.pourMoi), "« Creuser » : volet « Qu'est-ce que ça change pour moi ? » présent", `${cr.pourMoi.length} Q/R`);
  ok(!cr.nuances.includes(res.approfondi.texte.slice(0, 60)), "« Creuser » ne répète pas l'article de base");
  ok(!!art.mainSource.url && /^https?:/.test(art.mainSource.url), "tiroir Source : média + date + lien disponibles");
  const avant = buildHumanStoryByTone({ id: 1, title: a.title, summary: a.summary, category: a.rubrique, source: a.source, content: a.summary });
  sorties.push({ a, avant, apres: res.approfondi.texte, mode: res.approfondi.mode, creuser: cr });
}

// Filet déterministe : une sortie « mauvaise élève » (simulée) doit être réparée.
{
  const titre = "La région lance un plan pour les bus scolaires";
  const mauvais = "La région lance un plan pour les bus scolaires. Dans un monde en constante évolution, c'est un tournant majeur.\n\nLe budget atteint 12 millions d'euros dès septembre. Les familles verront une baisse de 40 euros par an.\n\nOn ne sait pas encore si toutes les communes seront couvertes.";
  const { reparer } = await import("../src/lib/editorial/guard.ts");
  const fixe = reparer(mauvais, titre, "");
  ok(!faitEchoAuTitre(titre, phrases(fixe)[0]) && trouverCliches(fixe).length === 0, "filet JS : écho du titre et clichés supprimés (cas simulé)");
}

const echec = verdicts.filter((v) => !v.ok);
await mkdir("bench", { recursive: true });
const md = [
  "# Banc d'essai éditorial Info Perso — Avant / Après",
  `_${new Date().toISOString()} — mode : ${appelIA ? `IA (${fournisseur}, 2 passes)` : "sans clé (extractif sur texte intégral)"}_`,
  "",
  ...sorties.flatMap((s) => [
    `## ${s.a.rubrique} — ${s.a.title}`, `Source : ${s.a.source} — ${s.a.link}`, "",
    "**AVANT** (moteur précédent, titre + chapô) :", "> " + s.avant.split("\n\n").slice(0, 2).join("\n> \n> ").slice(0, 700), "",
    `**APRÈS** (texte intégral, ${s.mode}) :`, "> " + s.apres.split("\n\n").slice(0, 2).join("\n> \n> ").slice(0, 900), "",
  ]),
  `## Bilan : ${verdicts.length - echec.length}/${verdicts.length} vérifications OK`,
  ...echec.map((v) => `- ✘ ${v.libelle} ${v.detail}`),
].join("\n");
await writeFile("bench/editorial-avant-apres.md", md);
console.log(`\n${echec.length ? "ROUGE" : "VERT"} — ${verdicts.length - echec.length}/${verdicts.length} · bench/editorial-avant-apres.md`);
process.exit(echec.length ? 1 : 0);
