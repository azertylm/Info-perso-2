/**
 * pipeline.ts — rédaction en 2 passes (« Journaliste » puis « Rédacteur en chef »),
 * filet déterministe, mode 100 % sans clé (extractif sur le texte intégral), « Creuser » en 2 volets.
 * Indépendant du fournisseur : on lui injecte une fonction `appelIA` (BYOK, IA gratuite, Ollama…).
 */
import { LONGUEURS, Longueur, PROMPT_CREUSER, PROMPT_JOURNALISTE, PROMPT_REDACTEUR_EN_CHEF, messageCreuser, messageJournaliste, messageRedacteur } from "./prompts";
import { chevauchementTitre, compterMots, evaluer, faitEchoAuTitre, nettoyerSortie, phrases, reparer } from "./guard";
import { EditionMemory, memoireEnTexte, souvenir } from "./memoire";
import { trouverCliches } from "./blacklist";

export type { Longueur } from "./prompts";
export type Message = { role: "system" | "user" | "assistant"; content: string };
export type AppelIA = (messages: Message[], maxTokens: number) => Promise<string>;

export interface ArticleSource {
  id: number | string;
  title: string;
  fullText?: string;
  contextFacts?: string[];
  mainSource?: { name: string; url?: string; date?: string };
}

export interface ArticleRedige {
  texte: string;
  mode: "ia" | "extractif";
  passes: number;
  problemes: string[];
}

export const SEUIL_TEXTE_UTILE = 450;
export const aTexteComplet = (a: { fullText?: string }) => (a.fullText || "").length >= SEUIL_TEXTE_UTILE;

// ───────────────────────── Longueur (réglage mémorisé) ─────────────────────────

const CLE_LONGUEUR = "infoperso_longueur_v1";
export function lireLongueur(): Longueur {
  try {
    const v = localStorage.getItem(CLE_LONGUEUR);
    return v === "express" ? "express" : "approfondi";
  } catch { return "approfondi"; }
}
export function ecrireLongueur(l: Longueur): void {
  try { localStorage.setItem(CLE_LONGUEUR, l); } catch { /* stockage indisponible */ }
  try { window.dispatchEvent(new CustomEvent("infoperso-longueur", { detail: l })); } catch { /* SSR */ }
}

// ───────────────────────── Mode IA : 2 passes ─────────────────────────

export async function ecrireArticle(p: {
  article: ArticleSource;
  longueur: Longueur;
  memoire?: EditionMemory;
  appelIA: AppelIA;
}): Promise<ArticleRedige> {
  const { article, longueur } = p;
  const texteSource = article.fullText || "";
  const L = LONGUEURS[longueur];
  const memo = memoireEnTexte(p.memoire || []);

  // Passe 1 — Journaliste
  const brut1 = await p.appelIA(
    [
      { role: "system", content: PROMPT_JOURNALISTE },
      { role: "user", content: messageJournaliste({ titre: article.title, texte: texteSource, contexte: article.contextFacts, longueur, memoire: memo }) },
    ],
    L.maxTokens,
  );
  let texte = nettoyerSortie(brut1);
  let passes = 1;

  // Passe 2 — Rédacteur en chef (systématique ; un échec réseau ne casse jamais l'article)
  try {
    const brut2 = await p.appelIA(
      [
        { role: "system", content: PROMPT_REDACTEUR_EN_CHEF },
        { role: "user", content: messageRedacteur({ titre: article.title, texte: texteSource, brut: texte, longueur }) },
      ],
      L.maxTokens,
    );
    const revu = nettoyerSortie(brut2);
    if (compterMots(revu) >= Math.min(90, L.mots[0] * 0.6)) { texte = revu; passes = 2; }
  } catch { /* on garde la passe 1 */ }

  // Filet déterministe
  texte = reparer(texte, article.title, texteSource);
  const rapport = evaluer(texte, article.title, texteSource, longueur);
  return { texte, mode: "ia", passes, problemes: rapport.problemes };
}

/** Revue de plusieurs articles : chaque journaliste reçoit la mémoire d'édition des précédents. */
export async function ecrireRevue(p: {
  articles: ArticleSource[];
  longueur: Longueur;
  appelIA: AppelIA | null;
  surProgres?: (i: number, total: number, r: ArticleRedige) => void;
}): Promise<ArticleRedige[]> {
  const memoire: EditionMemory = [];
  const sortie: ArticleRedige[] = [];
  for (let i = 0; i < p.articles.length; i++) {
    const a = p.articles[i];
    let r: ArticleRedige;
    if (p.appelIA) {
      try { r = await ecrireArticle({ article: a, longueur: p.longueur, memoire, appelIA: p.appelIA }); }
      catch { r = articleExtractif(a, p.longueur, memoire); }
    } else {
      r = articleExtractif(a, p.longueur, memoire);
    }
    memoire.push(souvenir(a.title, r.texte));
    sortie.push(r);
    p.surProgres?.(i + 1, p.articles.length, r);
  }
  return sortie;
}

// ───────────────────────── Mode sans clé : extractif sur le texte intégral ─────────────────────────

const ENTITE = /(?<!^)(?<![.!?]\s)\b[A-ZÉÈÀ][\p{L}'-]{2,}/gu;
const INTERFACE = /(retranscription|cliquez|vidéo ci-dessus|abonnez|newsletter|appel d['’]offre pour prolonger)/i;
const BRUIT = /^(?:lire aussi|à lire aussi|voir aussi|partager|publicit|abonnez|cookies|tous droits)/i;

function score(phrase: string, titre: string): number {
  if (phrase.length < 45 || phrase.length > 420 || BRUIT.test(phrase) || INTERFACE.test(phrase)) return -99;
  if (/\?\s*$/.test(phrase)) return -4; // question d'intervieweur : jamais en ouverture
  let s = 0;
  if (/\d/.test(phrase)) s += 2;
  if (/\d[\d\s.,]*\s?(?:%|€|euros?|millions?|milliards?|km|ans|jours|mois|heures)/i.test(phrase)) s += 1;
  s += Math.min(2, (phrase.match(ENTITE) || []).length * 0.5);
  if (/[«"“]/.test(phrase)) s += 0.5;
  if (phrase.length >= 70 && phrase.length <= 220) s += 1;
  const { ratio, bigrammes } = chevauchementTitre(titre, phrase);
  if (ratio >= 0.75 || bigrammes >= 2) s -= 3; // quasi-copie du titre ; le simple partage de mots est normal dans le corps
  if (trouverCliches(phrase).length) s -= 5;
  return s;
}

/** Article sans IA : sélectionne, dans le corps réel de la source, les phrases porteuses de faits. Jamais de titre répété. */
export function articleExtractif(article: ArticleSource, longueur: Longueur, memoire: EditionMemory = []): ArticleRedige {
  const texte = article.fullText || "";
  const budget = longueur === "express" ? 175 : 370;
  const etiquette = /^[A-ZÉÈ][\p{L}'-]+(?:\s[A-ZÉÈ][\p{L}'-]+){0,2}\s:\s+/u; // « Corinne Jolly : » (retranscription d'interview)
  const toutes = texte.split(/\n{2,}/).flatMap((par) => phrases(par)).map((ph) => ph.replace(etiquette, ""));
  const dejaOuvertures = new Set(memoire.map((m) => m.ouverture.toLowerCase()));

  const notees = toutes.map((ph, i) => ({ ph, i, s: score(ph, article.title) - (i > 10 ? 0.5 : 0) }));
  // Ouverture : la meilleure phrase concrète parmi les premières, qui ne fait pas écho au titre.
  const ouverture =
    notees
      .filter((n) => n.i < 12 && n.s > 0 && !faitEchoAuTitre(article.title, n.ph) && !dejaOuvertures.has(n.ph.split(/\s+/).slice(0, 6).join(" ").toLowerCase()))
      .sort((a, b) => b.s - a.s)[0] || notees.find((n) => n.s > -10 && !faitEchoAuTitre(article.title, n.ph));

  const choisies = new Map<number, string>();
  let mots = 0;
  if (ouverture) { choisies.set(ouverture.i, ouverture.ph); mots += compterMots(ouverture.ph); }
  for (const n of [...notees].sort((a, b) => b.s - a.s)) {
    if (mots >= budget) break;
    if (n.s <= 0 || choisies.has(n.i) || chevauchementTitre(article.title, n.ph).ratio >= 0.75) continue;
    choisies.set(n.i, n.ph);
    mots += compterMots(n.ph);
  }
  // Faits de contexte (seconde dépêche ouverte) en fin de papier.
  const ordonnees = [...choisies.entries()].sort((a, b) => a[0] - b[0]).map(([, ph]) => ph);
  const contexte = (article.contextFacts || []).filter((f) => !ordonnees.some((o) => o.includes(f.slice(0, 40))));
  const toutesChoisies = [...ordonnees, ...contexte.slice(0, 2)];

  const paragraphes: string[] = [];
  for (let i = 0; i < toutesChoisies.length; i += 3) paragraphes.push(toutesChoisies.slice(i, i + 3).join(" "));
  let sortie = paragraphes.join("\n\n");
  sortie = reparer(sortie, article.title, texte);
  const rapport = evaluer(sortie, article.title, texte, longueur);
  return { texte: sortie, mode: "extractif", passes: 0, problemes: rapport.problemes };
}

// ───────────────────────── « Creuser » : nuances + « Qu'est-ce que ça change pour moi ? » ─────────────────────────

export interface QR { question: string; reponse: string }
export interface CreuserResultat { nuances: string; pourMoi: QR[]; mode: "ia" | "extractif" }

/** Parseur tolérant : accepte ###, **, majuscules/minuscules, Q:/Question:, balises parasites. */
export function parserCreuser(brut: string): CreuserResultat | null {
  const t = nettoyerSortie(brut).replace(/^\s*#+\s*/gm, "### ");
  const iN = t.search(/^\s*(?:###\s*)?nuances?[^\n]*$/im);
  const iP = t.search(/^\s*(?:###\s*)?(?:pour moi|qu['’]est-ce que (?:ça|cela) change)[^\n]*$/im);
  if (iN < 0 && iP < 0) return null;
  const coupe = (a: number, b: number) => t.slice(a, b < 0 || b < a ? undefined : b).replace(/^[^\n]*\n/, "").trim();
  const nuances = iN >= 0 ? coupe(iN, iP > iN ? iP : -1) : "";
  const blocP = iP >= 0 ? coupe(iP, iN > iP ? iN : -1) : "";
  const pourMoi: QR[] = [];
  for (const m of blocP.matchAll(/(?:^|\n)\s*(?:Q|Question)\s*\d*\s*[:：]\s*([^\n]+)\n+\s*(?:R|Réponse)\s*\d*\s*[:：]\s*([\s\S]*?)(?=\n\s*(?:Q|Question)\s*\d*\s*[:：]|$)/gi)) {
    pourMoi.push({ question: m[1].trim(), reponse: m[2].trim().replace(/\n+/g, " ") });
  }
  if (!nuances && !pourMoi.length) return null;
  return { nuances, pourMoi: pourMoi.slice(0, 3), mode: "ia" };
}

export async function creuser(p: { article: ArticleSource; articleAffiche: string; appelIA: AppelIA }): Promise<CreuserResultat> {
  const brut = await p.appelIA(
    [
      { role: "system", content: PROMPT_CREUSER },
      { role: "user", content: messageCreuser({ titre: p.article.title, texte: p.article.fullText || "", article: p.articleAffiche, contexte: p.article.contextFacts }) },
    ],
    1100,
  );
  const r = parserCreuser(brut);
  if (!r) throw new Error("Réponse « Creuser » illisible");
  r.nuances = reparer(r.nuances, "", p.article.fullText || "");
  return r;
}

/** Sans IA : uniquement ce que dit réellement la source, sans rien inventer. */
export function creuserExtractif(article: ArticleSource, articleAffiche: string): CreuserResultat {
  const toutes = (article.fullText || "").split(/\n{2,}/).flatMap((par) => phrases(par)).filter((s) => s.length >= 50 && s.length <= 320);
  const nouveau = (s: string) => !articleAffiche.includes(s.slice(0, 40)) && !faitEchoAuTitre(article.title, s);
  const prudence = /\b(pourrait|pourraient|reste à|reste encore|toutefois|cependant|néanmoins|contest\w*|critiqu\w*|dénonc\w*|inquiet\w*|réserves?|incertain\w*|on ne sait|polémique|en revanche|nuancer|nuancé\w*)\b/i;
  const nuancesPhrases = toutes.filter((s) => prudence.test(s) && nouveau(s)).slice(0, 3);
  const nuances = nuancesPhrases.length
    ? nuancesPhrases.join(" ")
    : "Le texte source ne détaille ni objection, ni comparaison passée ou internationale. Avec une IA connectée (clé API ou IA gratuite), ce volet apporte du recul historique et des points de vue contradictoires.";

  const trouve = (re: RegExp) => toutes.find((s) => re.test(s) && nouveau(s)) || toutes.find((s) => re.test(s) && !faitEchoAuTitre(article.title, s));
  const quand = trouve(/\b(?:dès|à partir d[eu]|d['’]ici|prévu|entrera? en vigueur|en 20\d\d|janvier|février|mars|avril|mai|juin|juillet|août|septembre|octobre|novembre|décembre)\b/i);
  const combien = trouve(/\d[\d\s.,]*\s?(?:€|euros?|%|millions?|milliards?)/i);
  const qui = trouve(/\b(?:concern|touch|bénéficiaires?|habitants|salariés|locataires|ménages|patients|élèves|automobilistes|retraités|usagers|consommateurs)\w*/i);
  const pourMoi: QR[] = [];
  if (quand) pourMoi.push({ question: "À partir de quand ?", reponse: quand });
  if (combien) pourMoi.push({ question: "Combien cela représente-t-il ?", reponse: combien });
  if (qui) pourMoi.push({ question: "Qui est concerné ?", reponse: qui });
  const vus = new Set<string>();
  const distincts = pourMoi.filter((q) => (vus.has(q.reponse) ? false : (vus.add(q.reponse), true)));
  return { nuances, pourMoi: distincts.slice(0, 3), mode: "extractif" };
}

// ───────────────────────── Appel IA branché sur l'existant (BYOK / IA gratuite) ─────────────────────────

export function creerAppelIA(cfg: { provider: string; model?: string; apiKey?: string }): AppelIA {
  return async (messages, maxTokens) => {
    const res = await fetch("/api/chat/proxy", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ provider: cfg.provider, model: cfg.model, apiKey: cfg.apiKey, messages, maxTokens, enableSearch: false }),
    });
    let data: any = null;
    try { data = await res.json(); } catch { /* corps vide */ }
    if (!res.ok || !data?.content) throw new Error(data?.error || `IA indisponible (${res.status})`);
    return String(data.content);
  };
}

// ───────────────────────── Cache local (localStorage uniquement) ─────────────────────────

const CLE_CACHE = "infoperso_editorial_cache_v1";
const MAX_ENTREES = 40;

export function lireCache(cle: string): ArticleRedige | null {
  try { return JSON.parse(localStorage.getItem(CLE_CACHE) || "{}")[cle]?.v || null; } catch { return null; }
}
export function ecrireCache(cle: string, v: ArticleRedige): void {
  try {
    const tout = JSON.parse(localStorage.getItem(CLE_CACHE) || "{}");
    tout[cle] = { v, t: Date.now() };
    const cles = Object.keys(tout).sort((a, b) => tout[a].t - tout[b].t);
    while (cles.length > MAX_ENTREES) delete tout[cles.shift()!];
    localStorage.setItem(CLE_CACHE, JSON.stringify(tout));
  } catch { /* quota plein : on ignore */ }
}
