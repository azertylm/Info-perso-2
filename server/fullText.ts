/**
 * fullText.ts — collecte du FOND des articles (jamais seulement le titre + chapô).
 *
 *  1. Extraction du texte intégral nettoyé (sans menus, pubs, « Lire aussi », pieds de page).
 *  2. Détection de paywall (marqueurs, HTTP 402/403, troncature, domaines à paywall dur).
 *  3. Bascule automatique sur une source ouverte couvrant le même événement.
 *  4. Dédoublonnage d'une même édition : un seul papier fouillé par événement,
 *     enrichi de 1 à 2 faits de contexte tirés d'une seconde dépêche ouverte.
 *
 * Aucune dépendance : fonctionne tel quel au moment de la publication statique
 * (scripts/build-static.mjs fige le résultat dans api/rss/live.json).
 */

export const MIN_CHARS_UTILES = 450;

/** Domaines à paywall dur : le texte n'est pas tenté, on cherche d'emblée une source ouverte. */
const PAYWALL_DUR = ["lesechos.fr", "lemonde.fr", "lefigaro.fr", "lecanardenchaine.fr", "leparisien.fr", "telerama.fr"];

/** Sources ouvertes, par ordre de préférence (service public d'abord). */
const SOURCES_OUVERTES = ["francetvinfo.fr", "franceinfo.fr", "bfmtv.com", "futura-sciences.com", "news.google.com"];

const MARQUEURS_PAYWALL = [
  /r[ée]serv[ée] aux abonn[ée]s/i,
  /la suite est r[ée]serv[ée]/i,
  /cet article est r[ée]serv[ée]/i,
  /article r[ée]serv[ée]/i,
  /pour lire la suite/i,
  /lire la suite de cet article/i,
  /abonnez-vous pour (?:lire|continuer)/i,
  /il vous reste \d+ % de cet article/i,
  /contenu r[ée]serv[ée]/i,
  /d[ée]j[àa] abonn[ée]\s*\?/i,
];

const BRUIT_LIGNE = [
  /^lire aussi\b/i,
  /^[àa] lire aussi\b/i,
  /^lire également\b/i,
  /^voir aussi\b/i,
  /^sur le même sujet\b/i,
  /^recevez notre newsletter/i,
  /^abonnez-vous\b/i,
  /^partager (?:sur|cet article)\b/i,
  /^publicit[ée]\b/i,
  /^cookies?\b/i,
  /^toute l'actualit[ée]/i,
  /^suivez-nous\b/i,
  /^r[ée]agir\b/i,
  /^commentaires?\b/i,
  /^tous droits r[ée]serv[ée]s/i,
  /©/,
];

const ENTITES: Record<string, string> = {
  "&amp;": "&", "&lt;": "<", "&gt;": ">", "&quot;": '"', "&#39;": "'", "&apos;": "'", "&nbsp;": " ",
  "&eacute;": "é", "&egrave;": "è", "&ecirc;": "ê", "&agrave;": "à", "&acirc;": "â", "&ocirc;": "ô",
  "&icirc;": "î", "&ucirc;": "û", "&ccedil;": "ç", "&rsquo;": "’", "&lsquo;": "‘", "&laquo;": "«",
  "&raquo;": "»", "&hellip;": "…", "&ndash;": "–", "&mdash;": "—", "&euro;": "€",
};

export function decoderEntites(s: string): string {
  return s
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(parseInt(d, 10)))
    .replace(/&[a-z]+;/gi, (m) => ENTITES[m.toLowerCase()] ?? m);
}

function nettoyerTexte(s: string): string {
  return decoderEntites(s.replace(/<[^>]+>/g, " "))
    .replace(/\s+/g, " ")
    .replace(/([.!?…»])(?=[A-ZÉÈÀÂÊÎÔÛ«])/g, "$1 ") // phrases collées par le HTML
    .trim();
}

/** Phrases d'interface ou de service, jamais du fond. */
const MARQUEURS_INTERFACE = /(retranscription|cliquez (?:sur|ici)|vidéo ci-dessus|regarder (?:la|cette) vidéo|pour (?:voir|regarder|écouter)|écouter (?:cet|ce|l['’])|abonnez-vous|newsletter|connectez-vous|créer un compte|partagez? (?:cet|cette)|télécharger l['’]application|suivez-nous|lire la suite)/i;

const domaineDe = (url: string): string => {
  try { return new URL(url).hostname.replace(/^www\./, ""); } catch { return ""; }
};

export function estPaywallDur(url: string): boolean {
  const d = domaineDe(url);
  return PAYWALL_DUR.some((p) => d === p || d.endsWith("." + p));
}

export function estSourceOuverte(url: string): boolean {
  const d = domaineDe(url);
  return SOURCES_OUVERTES.some((p) => d === p || d.endsWith("." + p));
}

export interface ResultatExtraction {
  texte: string;
  paywall: boolean;
  statut: number;
  raison?: string;
  datePublication?: number;
}

/** Extrait le corps d'article d'une page HTML : JSON-LD articleBody en priorité, sinon paragraphes de <article>/<main>. */
export function extraireCorpsHtml(html: string): { texte: string; paywallMarque: boolean } {
  const paywallMarque = MARQUEURS_PAYWALL.some((re) => re.test(html));

  // 1. JSON-LD (articleBody) : le plus propre quand il existe.
  const ld = [...html.matchAll(/<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)];
  for (const m of ld) {
    try {
      const data = JSON.parse(m[1].trim());
      const noeuds = Array.isArray(data) ? data : data["@graph"] ? data["@graph"] : [data];
      for (const n of noeuds) {
        const corps = typeof n?.articleBody === "string" ? nettoyerTexte(n.articleBody) : "";
        if (corps.length >= MIN_CHARS_UTILES) return { texte: corps, paywallMarque };
      }
    } catch { /* JSON-LD invalide : on passe aux paragraphes */ }
  }

  // 2. Paragraphes du bloc principal, sans éléments parasites.
  let zone = html
    .replace(/<(script|style|noscript|svg|iframe|form|nav|header|footer|aside|figure|figcaption|button)\b[\s\S]*?<\/\1>/gi, " ")
    .replace(/<!--[\s\S]*?-->/g, " ");
  const bloc =
    zone.match(/<article\b[\s\S]*?<\/article>/i)?.[0] ||
    zone.match(/<main\b[\s\S]*?<\/main>/i)?.[0] ||
    zone;
  const paragraphes: string[] = [];
  for (const p of bloc.matchAll(/<p\b[^>]*>([\s\S]*?)<\/p>/gi)) {
    // Lien « À lire aussi » : paragraphe entièrement contenu dans un <a>.
    if (/^\s*<a\b[^>]*>[\s\S]*<\/a>\s*$/i.test(p[1])) continue;
    const t = nettoyerTexte(p[1]);
    if (t.length < 40) continue;
    if (MARQUEURS_INTERFACE.test(t)) continue;
    // Accroche de lien sans ponctuation finale (teaser) : écartée.
    if (t.length < 160 && !/[.!?…»"”)]$/.test(t)) continue;
    if (BRUIT_LIGNE.some((re) => re.test(t))) continue;
    if (MARQUEURS_PAYWALL.some((re) => re.test(t))) continue;
    if (paragraphes[paragraphes.length - 1] === t) continue;
    paragraphes.push(t);
  }
  return { texte: paragraphes.join("\n\n"), paywallMarque };
}

const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) InfoPerso-LectureComplete/1.0";

const memoExtraction = new Map<string, { t: number; r: ResultatExtraction }>();
const DUREE_MEMO_MS = 30 * 60 * 1000;

/** Date de publication déclarée par la page elle-même (balise meta ou données structurées). */
export function extraireDatePublication(html: string): number | undefined {
  const brut =
    html.match(/<meta[^>]+property=["']article:published_time["'][^>]+content=["']([^"']+)["']/i)?.[1] ??
    html.match(/"datePublished"\s*:\s*"([^"]+)"/)?.[1];
  const date = Date.parse(brut || "");
  return date > 0 && date <= Date.now() + 60000 ? date : undefined;
}

/** Télécharge et extrait un article (mémorisé 30 min). Ne lève jamais d'exception. */
export async function extraireArticle(url: string, delaiMs = 7000): Promise<ResultatExtraction> {
  const memo = memoExtraction.get(url);
  if (memo && Date.now() - memo.t < DUREE_MEMO_MS) return memo.r;
  const r = await extraireArticleSansMemo(url, delaiMs);
  if (r.statut !== 0) memoExtraction.set(url, { t: Date.now(), r });
  return r;
}

async function extraireArticleSansMemo(url: string, delaiMs: number): Promise<ResultatExtraction> {
  if (!/^https?:\/\//i.test(url)) return { texte: "", paywall: false, statut: 0, raison: "lien invalide" };
  try {
    const res = await fetch(url, {
      headers: { "User-Agent": UA, Accept: "text/html,application/xhtml+xml", "Accept-Language": "fr-FR,fr;q=0.9" },
      redirect: "follow",
      signal: AbortSignal.timeout(delaiMs),
    });
    if (res.status === 402 || res.status === 403) return { texte: "", paywall: true, statut: res.status, raison: "paywall HTTP" };
    if (!res.ok) return { texte: "", paywall: false, statut: res.status, raison: `HTTP ${res.status}` };
    const type = res.headers.get("content-type") || "";
    if (!/html|xml/i.test(type)) return { texte: "", paywall: false, statut: res.status, raison: "pas du HTML" };
    const html = (await res.text()).slice(0, 1_500_000);
    const { texte, paywallMarque } = extraireCorpsHtml(html);
    const utile = texte.length >= MIN_CHARS_UTILES;
    // Paywall : marqueur explicite, ou texte tronqué sur un domaine à paywall dur.
    const paywall = (paywallMarque && texte.length < 2500) || (!utile && estPaywallDur(url));
    return { texte: paywall && !utile ? "" : texte, paywall, statut: res.status, datePublication: extraireDatePublication(html) };
  } catch (e: any) {
    return { texte: "", paywall: false, statut: 0, raison: e?.name === "TimeoutError" ? "délai dépassé" : "réseau" };
  }
}

// ───────────────────────── Dédoublonnage par événement ─────────────────────────

const MOTS_VIDES = new Set([
  "dans", "avec", "pour", "cette", "apres", "après", "avoir", "faire", "plus", "sont", "leur", "leurs", "nous",
  "vous", "tout", "tous", "toute", "toutes", "bien", "aussi", "entre", "sans", "comme", "mais", "vers", "chez",
  "sous", "selon", "fait", "deux", "trois", "quatre", "etre", "être", "sera", "sont", "elle", "elles", "ils",
  "cest", "quil", "quelle", "contre", "depuis", "encore", "alors", "ainsi", "dont", "dune", "entre", "lors",
]);

const sansAccents = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "");

/** Mots-clés, entités nommées (mots capitalisés hors début de phrase) et chiffres d'un texte. */
export function signature(titre: string, texte = ""): { mots: Set<string>; entites: Set<string>; chiffres: Set<string> } {
  const base = `${titre} ${texte.slice(0, 600)}`;
  const mots = new Set(
    sansAccents(base.toLowerCase())
      .replace(/[^a-z0-9\s]/g, " ")
      .split(/\s+/)
      .filter((w) => w.length >= 4 && !MOTS_VIDES.has(w)),
  );
  const entites = new Set<string>();
  for (const m of titre.matchAll(/\b([A-ZÉÈÀ][\p{L}'-]{3,})\b/gu)) entites.add(sansAccents(m[1].toLowerCase()));
  for (const m of texte.slice(0, 600).matchAll(/(?<![.!?]\s)(?<!^)\b([A-ZÉÈÀ][\p{L}'-]{3,})\b/gu)) entites.add(sansAccents(m[1].toLowerCase()));
  const chiffres = new Set((base.match(/\b\d[\d.,]*\b/g) || []).filter((c) => c.length >= 2));
  return { mots, entites, chiffres };
}

export function memeEvenement(a: { titre: string; texte?: string }, b: { titre: string; texte?: string }): boolean {
  const sa = signature(a.titre, a.texte), sb = signature(b.titre, b.texte);
  const inter = (x: Set<string>, y: Set<string>) => [...x].filter((v) => y.has(v)).length;
  const motsCommuns = inter(sa.mots, sb.mots);
  const jaccard = motsCommuns / Math.max(1, new Set([...sa.mots, ...sb.mots]).size);
  const entCommunes = inter(sa.entites, sb.entites);
  const chiffresCommuns = inter(sa.chiffres, sb.chiffres);
  return jaccard >= 0.34 || (entCommunes >= 2 && motsCommuns >= 3) || (entCommunes >= 1 && chiffresCommuns >= 1 && motsCommuns >= 2);
}

/** 1 à 2 phrases de contexte, absentes du texte principal (chiffres ou faits nouveaux). */
export function faitsDeContexte(principal: string, autre: string, max = 2): string[] {
  const phrases = autre.split(/(?<=[.!?])\s+/).map((p) => p.trim()).filter((p) => p.length >= 50 && p.length <= 320);
  const dejaVu = sansAccents(principal.toLowerCase());
  const candidates = phrases
    .filter((p) => /\d/.test(p))
    .filter((p) => {
      const chiffres = p.match(/\b\d[\d.,]*\b/g) || [];
      return chiffres.some((c) => !dejaVu.includes(c));
    });
  return candidates.slice(0, max);
}

// ───────────────────────── Orchestration ─────────────────────────

export interface ArticleBrut {
  id: number;
  title: string;
  source: string;
  originalUrl?: string;
  createdAt?: number;
  [k: string]: any;
}

async function enParallele<T, R>(items: T[], limite: number, fn: (x: T) => Promise<R>): Promise<R[]> {
  const sortie: R[] = new Array(items.length);
  let i = 0;
  await Promise.all(
    Array.from({ length: Math.min(limite, items.length) }, async () => {
      while (i < items.length) {
        const k = i++;
        sortie[k] = await fn(items[k]);
      }
    }),
  );
  return sortie;
}

export interface StatsCollecte {
  candidats: number;
  complets: number;
  paywall: number;
  bascules: number;
  ecartes: number;
  fusions: number;
}

/**
 * Enrichit une liste d'articles RSS avec leur texte intégral.
 * - `fullText`, `mainSource {name,url,date}`, `contextFacts[]`, `mergedFrom[]`.
 * - Les articles dont le texte réel est < 450 caractères utiles sont écartés (jamais de broderie sur un titre).
 */
export async function enrichirAvecTexteIntegral(
  articles: ArticleBrut[],
  opts: { max?: number; concurrence?: number } = {},
): Promise<{ articles: ArticleBrut[]; stats: StatsCollecte }> {
  const max = opts.max ?? 36;
  const stats: StatsCollecte = { candidats: 0, complets: 0, paywall: 0, bascules: 0, ecartes: 0, fusions: 0 };
  const candidats = articles.filter((a) => a.originalUrl).slice(0, max);
  stats.candidats = candidats.length;

  // 1. Lecture de bout en bout de chaque source (ouvertes d'abord : elles servent aussi de repli).
  const lus = await enParallele(candidats, opts.concurrence ?? 6, async (a) => ({ a, r: await extraireArticle(a.originalUrl!) }));
  const complets = lus.filter((x) => x.r.texte.length >= MIN_CHARS_UTILES).map((x) => ({ a: x.a, texte: x.r.texte }));
  for (const x of lus) if (x.r.paywall) stats.paywall++;
  // Flux sans date (Le Parisien) : on reprend celle que la page de l'article déclare.
  for (const x of lus) {
    if (x.a.dateInconnue && x.r.datePublication) {
      x.a.createdAt = x.r.datePublication;
      x.a.dateInconnue = false;
    }
  }

  const ouverts = complets.filter((c) => estSourceOuverte(c.a.originalUrl!));

  // 2. Articles verrouillés ou vides : bascule sur une source ouverte du même événement, sinon on écarte.
  const retenus: { a: ArticleBrut; texte: string; bascule?: ArticleBrut }[] = [...complets.map((c) => ({ ...c }))];
  for (const x of lus) {
    if (x.r.texte.length >= MIN_CHARS_UTILES) continue;
    const jumeau = ouverts.find((o) => o.a.id !== x.a.id && memeEvenement({ titre: x.a.title }, { titre: o.a.title, texte: o.texte }));
    if (jumeau) {
      stats.bascules++;
      retenus.push({ a: x.a, texte: jumeau.texte, bascule: jumeau.a });
    } else {
      stats.ecartes++;
    }
  }

  // 3. Regroupement par événement : un seul papier, les autres dépêches nourrissent le contexte.
  const groupes: (typeof retenus)[] = [];
  for (const r of retenus) {
    const g = groupes.find((grp) => memeEvenement({ titre: grp[0].a.title, texte: grp[0].texte }, { titre: r.a.title, texte: r.texte }));
    if (g) g.push(r); else groupes.push([r]);
  }

  const resultat: ArticleBrut[] = [];
  for (const g of groupes) {
    // Principal : source ouverte la plus riche, sinon le texte le plus long.
    const trie = [...g].sort((x, y) => {
      const ox = estSourceOuverte((x.bascule || x.a).originalUrl || "") ? 1 : 0;
      const oy = estSourceOuverte((y.bascule || y.a).originalUrl || "") ? 1 : 0;
      return oy - ox || y.texte.length - x.texte.length;
    });
    const principal = trie[0];
    const source = principal.bascule || principal.a;
    const autres = trie.slice(1);
    const contexte: string[] = [];
    for (const o of autres) {
      for (const f of faitsDeContexte(principal.texte, o.texte, 2 - contexte.length)) contexte.push(f);
      if (contexte.length >= 2) break;
    }
    if (autres.length) stats.fusions += autres.length;
    stats.complets++;
    resultat.push({
      ...principal.a,
      fullText: principal.texte.slice(0, 12000),
      mainSource: {
        name: source.source,
        url: source.originalUrl,
        date: principal.a.dateInconnue ? undefined : new Date(principal.a.createdAt || source.createdAt || Date.now()).toISOString(),
      },
      contextFacts: contexte,
      mergedFrom: autres.map((o) => ({ name: (o.bascule || o.a).source, url: (o.bascule || o.a).originalUrl })),
      content: principal.texte.slice(0, 12000),
    });
  }
  return { articles: resultat, stats };
}
