/**
 * Filet de sécurité déterministe (JavaScript, sans IA) appliqué APRÈS toute génération,
 * avant affichage et avant lecture audio :
 *  - chevauchement lexical titre / première phrase (mots + bigrammes),
 *  - clichés de la liste noire,
 *  - nettoyage des balises markdown parasites renvoyées par certains petits modèles,
 *  - réparation : coupe l'écho du titre, retire les phrases à cliché.
 */
import { trouverCliches } from "./blacklist";

const MOTS_VIDES = new Set([
  "le", "la", "les", "un", "une", "des", "du", "de", "d", "l", "et", "ou", "en", "au", "aux", "a", "à", "il", "elle",
  "ce", "cet", "cette", "ces", "se", "sa", "son", "ses", "sur", "sous", "par", "pour", "dans", "avec", "sans", "que",
  "qui", "quoi", "dont", "est", "sont", "été", "être", "ont", "plus", "pas", "ne", "n", "y", "s", "qu", "c", "j", "m", "t",
]);

const sansAccents = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "");

export function motsUtiles(s: string): string[] {
  return sansAccents(s.toLowerCase().replace(/[’']/g, " "))
    .replace(/[^a-z0-9\s-]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length >= 3 && !MOTS_VIDES.has(w))
    .map((w) => w.slice(0, 6)); // racine grossière : « présidente » ≈ « présidents »
}

export function phrases(texte: string): string[] {
  return texte
    .replace(/\s+/g, " ")
    .split(/(?<=[.!?…»])\s+(?=[A-ZÀ-ÖØ-Þ«"“0-9])/)
    .map((p) => p.trim())
    .filter(Boolean);
}

export function premierParagraphe(texte: string): string {
  return texte.trim().split(/\n{2,}/)[0] || "";
}

export function compterMots(texte: string): number {
  return (texte.match(/[\p{L}\p{N}'’-]+/gu) || []).length;
}

/** Part des mots du titre retrouvés dans la phrase (0 à 1) + bigrammes communs. */
export function chevauchementTitre(titre: string, phrase: string): { ratio: number; bigrammes: number } {
  const t = motsUtiles(titre);
  const p = new Set(motsUtiles(phrase));
  if (!t.length) return { ratio: 0, bigrammes: 0 };
  const communs = t.filter((m) => p.has(m)).length;
  const lp = motsUtiles(phrase);
  const bp = new Set(lp.slice(0, -1).map((m, i) => `${m}_${lp[i + 1]}`));
  let bi = 0;
  for (let i = 0; i < t.length - 1; i++) if (bp.has(`${t[i]}_${t[i + 1]}`)) bi++;
  return { ratio: communs / t.length, bigrammes: bi };
}

/** Vrai si la phrase fait écho au titre (reformulation ou copie). */
export function faitEchoAuTitre(titre: string, phrase: string): boolean {
  const { ratio, bigrammes } = chevauchementTitre(titre, phrase);
  return ratio >= 0.6 || bigrammes >= 2 || (ratio >= 0.5 && bigrammes >= 1);
}

/** Nettoyage tolérant : balises markdown, enrobages de modèle bavard, JSON enveloppant. */
export function nettoyerSortie(brut: string): string {
  let t = (brut || "").replace(/\r/g, "").trim();
  // Enveloppe JSON {"article": "..."} renvoyée par certains petits modèles
  if (/^\s*\{[\s\S]*\}\s*$/.test(t)) {
    try {
      const o = JSON.parse(t);
      const v = o.article || o.texte || o.text || o.content || o.resultat;
      if (typeof v === "string") t = v;
    } catch { /* on garde le texte brut */ }
  }
  t = t.replace(/^```[a-z]*\n?/i, "").replace(/\n?```\s*$/i, "").replace(/```/g, "");
  // Phrases d'enrobage « Voici l'article : »
  t = t.replace(/^\s*(?:voici|ci-dessous|bien sûr|certainement|d'accord)[^\n]{0,120}[:：]\s*\n+/i, "");
  t = t.replace(/^\s*(?:article(?: final| réécrit)?|texte(?: final)?|version finale)\s*[:：]\s*/i, "");
  t = t.replace(/\n+\s*(?:note|remarque|commentaire)(?: du rédacteur| de la rédaction)?\s*[:：][\s\S]*$/i, "");
  // Titres markdown, gras, puces, numérotation
  t = t.replace(/^\s{0,3}#{1,6}\s+.*$/gm, (l) => (/^\s*#{1,6}\s+(?:titre|article)\b/i.test(l) ? "" : l.replace(/^\s*#{1,6}\s+/, "")));
  t = t.replace(/\*\*([^*\n]+)\*\*/g, "$1").replace(/__([^_\n]+)__/g, "$1").replace(/(?<!\*)\*([^*\n]+)\*(?!\*)/g, "$1");
  t = t.replace(/^\s*[-*•–]\s+/gm, "").replace(/^\s*\d+[.)]\s+/gm, "");
  // Parenthèses à rallonge : on garde le contenu comme incise
  t = t.replace(/\(([^()]{40,})\)/g, ", $1,");
  t = t.replace(/[ \t]+/g, " ").replace(/\n{3,}/g, "\n\n").trim();
  return t;
}

export interface RapportQualite {
  ok: boolean;
  problemes: string[];
  cliches: string[];
  echoTitre: boolean;
  mots: number;
}

export function evaluer(texte: string, titre: string, sourceTexte = "", longueur: "express" | "approfondi" = "approfondi"): RapportQualite {
  const problemes: string[] = [];
  const cliches = trouverCliches(texte, sourceTexte);
  const p1 = premierParagraphe(texte);
  const premiere = phrases(texte)[0] || "";
  const echoTitre = faitEchoAuTitre(titre, premiere) || faitEchoAuTitre(titre, p1.slice(0, 220));
  const mots = compterMots(texte);
  if (echoTitre) problemes.push("La première phrase reprend le titre.");
  if (cliches.length) problemes.push(`Clichés : ${cliches.join(", ")}.`);
  const [min, max] = longueur === "express" ? [110, 260] : [230, 560];
  if (mots < min) problemes.push(`Trop court (${mots} mots).`);
  if (mots > max) problemes.push(`Trop long (${mots} mots).`);
  if (!/\d/.test(texte)) problemes.push("Aucun chiffre ni date concrète.");
  if (/^\s*[-*•]/m.test(texte)) problemes.push("Liste à puces dans un récit.");
  return { ok: problemes.length === 0, problemes, cliches, echoTitre, mots };
}

/** Réparation déterministe : coupe l'écho du titre et les phrases à cliché, sans jamais vider l'article. */
export function reparer(texte: string, titre: string, sourceTexte = ""): string {
  const paragraphes = texte.split(/\n{2,}/).map((p) => phrases(p));
  const plat = paragraphes.flat();
  const garder = (s: string) => trouverCliches(s, sourceTexte).length === 0;

  // 1. Écho du titre : on retire les premières phrases qui le reformulent (tant qu'il en reste assez).
  while (paragraphes.length && paragraphes[0].length && faitEchoAuTitre(titre, paragraphes[0][0]) && plat.length > 3) {
    paragraphes[0].shift();
    plat.shift();
    if (!paragraphes[0].length) paragraphes.shift();
  }
  // 2. Phrases à cliché : retirées si l'article reste lisible.
  const net = paragraphes.map((ph) => ph.filter(garder)).filter((ph) => ph.length);
  const reste = net.flat().length;
  const base = reste >= 2 ? net : paragraphes;
  let sortie = base.map((ph) => ph.join(" ")).join("\n\n").trim();
  // 3. Premier mot en majuscule après coupe.
  sortie = sortie.replace(/^[a-zà-ÿ]/, (c) => c.toUpperCase());
  return sortie;
}
