/**
 * stockageArticles.ts — les articles enregistrés sur l'appareil.
 *
 * Règle : une mise à jour du site ne doit JAMAIS effacer ce que le lecteur a déjà.
 *  - une clé versionnée dédiée (« infoperso_articles_v1 ») ;
 *  - l'ancienne clé « infoperso_articles » est relue la première fois et laissée en place
 *    (sauf si le navigateur manque de place, après recopie réussie) ;
 *  - toute écriture fusionne avec ce qui est déjà enregistré (identifiant, adresse ou titre) ;
 *  - seul un effacement demandé par le lecteur (effacerArticles) vide la liste ;
 *  - les fiches de secours (public/data/articles-20.json) complètent l'affichage jusqu'à
 *    MINIMUM_ARTICLES et ne sont pas enregistrées : elles viennent toujours du site.
 */
import type { NewsArticle } from "../types";

export const CLE_ARTICLES = "infoperso_articles_v1";
export const CLE_ANCIENNE = "infoperso_articles";
export const MINIMUM_ARTICLES = 20;
export const FICHIER_SECOURS = "data/articles-20.json";

/** Caches recalculables, libérés en premier quand le navigateur manque de place. */
const CLES_LIBERABLES = ["infoperso_offline_articles_cache", "infoperso_semantic_trail"];

const normaliserTitre = (t: unknown) =>
  String(t || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]/g, "");

const normaliserUrl = (u: unknown) =>
  String(u || "").trim().toLowerCase().replace(/#.*$/, "").replace(/\/+$/, "");

/** Les repères qui désignent un même article : identifiant, adresse, titre. */
function reperes(a: NewsArticle): string[] {
  const r: string[] = [];
  if (typeof a.id === "number" && Number.isFinite(a.id)) r.push(`i:${a.id}`);
  const url = normaliserUrl(a.originalUrl || a.url);
  if (url) r.push(`u:${url}`);
  const titre = normaliserTitre(a.title);
  if (titre) r.push(`t:${titre}`);
  return r;
}

const estArticle = (a: unknown): a is NewsArticle =>
  !!a && typeof a === "object" && typeof (a as NewsArticle).title === "string";

/** Garde tous les articles de `prioritaires`, puis ajoute ceux de `autres` qui n'y sont pas déjà. */
export function fusionnerArticles(prioritaires: NewsArticle[], autres: NewsArticle[]): NewsArticle[] {
  const vus = new Set<string>();
  const resultat: NewsArticle[] = [];
  for (const article of [...prioritaires, ...autres]) {
    if (!estArticle(article)) continue;
    const r = reperes(article);
    if (r.some((x) => vus.has(x))) continue;
    r.forEach((x) => vus.add(x));
    resultat.push(article);
  }
  return resultat;
}

type Enregistre = NewsArticle & { _texteCommun?: boolean };

/** Le flux fournit souvent deux fois le même texte (content et fullText) : on ne le stocke qu'une fois. */
function compacter(a: NewsArticle): Enregistre {
  if (!a.fullText || a.fullText !== a.content) return a;
  const { fullText: _, ...reste } = a;
  return { ...(reste as NewsArticle), _texteCommun: true };
}

function deplier(a: Enregistre): NewsArticle {
  if (!a._texteCommun) return a;
  const { _texteCommun: _, ...reste } = a;
  return { ...(reste as NewsArticle), fullText: reste.content };
}

function lireCle(cle: string): NewsArticle[] | null {
  try {
    const brut = localStorage.getItem(cle);
    if (!brut) return null;
    const liste = JSON.parse(brut);
    return Array.isArray(liste) ? liste.filter(estArticle).map(deplier) : null;
  } catch {
    return null;
  }
}

/** Les articles enregistrés sur l'appareil (nouvelle clé, sinon ancienne). */
export function lireArticles(): NewsArticle[] {
  return lireCle(CLE_ARTICLES) ?? lireCle(CLE_ANCIENNE) ?? [];
}

function tenterEcriture(valeur: string): boolean {
  try {
    localStorage.setItem(CLE_ARTICLES, valeur);
    return true;
  } catch {
    return false;
  }
}

const raccourcir = (a: NewsArticle, max: number): NewsArticle => {
  const texte = a.content || a.summary || "";
  if (texte.length <= max && !a.fullText) return a;
  const { fullText: _, ...reste } = a;
  return { ...(reste as NewsArticle), content: texte.length > max ? `${texte.slice(0, max)}…` : texte };
};

/**
 * Écrit la liste. Si le navigateur est plein, on allège d'abord (caches, doublon de texte,
 * texte des articles anciens) et on ne retire des articles qu'en tout dernier recours, les
 * plus anciens non gardés d'abord. En cas d'échec, la version déjà enregistrée reste intacte.
 */
function ecrireAvecPlace(liste: NewsArticle[]): void {
  const serie = (l: NewsArticle[]) => JSON.stringify(l.map(compacter));
  if (tenterEcriture(serie(liste))) return;

  for (const cle of CLES_LIBERABLES) {
    try { localStorage.removeItem(cle); } catch {}
  }
  if (tenterEcriture(serie(liste))) return;

  // L'ancienne clé est une copie : on ne la libère que si la nouvelle écriture réussit.
  let ancienne: string | null = null;
  try {
    ancienne = localStorage.getItem(CLE_ANCIENNE);
    if (ancienne) localStorage.removeItem(CLE_ANCIENNE);
  } catch {}

  let gardes = new Set<number>();
  try { gardes = new Set<number>(JSON.parse(localStorage.getItem("infoperso_saved") || "[]")); } catch {}
  const protege = (a: NewsArticle) => gardes.has(a.id) || !!a.isCustomGenerated;
  const parDate = [...liste].sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
  const recents = new Set(parDate.slice(0, 40));

  const allegees = [
    liste.map((a) => (protege(a) || recents.has(a) ? a : raccourcir(a, 1500))),
    liste.map((a) => (protege(a) ? a : raccourcir(a, 600))),
  ];
  for (const l of allegees) if (tenterEcriture(serie(l))) return;

  const courte = allegees[1];
  const ordre = [...courte].sort(
    (a, b) => Number(protege(b)) - Number(protege(a)) || (b.createdAt || 0) - (a.createdAt || 0),
  );
  for (let n = Math.floor(ordre.length * 0.8); n >= MINIMUM_ARTICLES; n = Math.floor(n * 0.8)) {
    if (tenterEcriture(serie(ordre.slice(0, n)))) return;
  }

  if (ancienne) {
    try { localStorage.setItem(CLE_ANCIENNE, ancienne); } catch {}
  }
}

/**
 * Enregistre des articles sans jamais faire disparaître ceux déjà présents : les versions
 * reçues remplacent les anciennes, tout le reste est conservé à la suite.
 */
export function enregistrerArticles(articles: NewsArticle[]): void {
  if (!Array.isArray(articles)) return;
  const nouveaux = articles.filter((a) => estArticle(a) && !a.isSecours);
  if (nouveaux.length === 0) return;
  ecrireAvecPlace(fusionnerArticles(nouveaux, lireArticles()));
}

/** Effacement demandé explicitement par le lecteur. */
export function effacerArticles(): void {
  try {
    localStorage.removeItem(CLE_ARTICLES);
    localStorage.removeItem(CLE_ANCIENNE);
    localStorage.removeItem("infoperso_offline_articles_cache");
  } catch {}
}

/**
 * Complète la liste avec des fiches de secours tant qu'il y a moins de MINIMUM_ARTICLES
 * « vrais » articles ; retire les fiches devenues inutiles (sauf celles que le lecteur a gardées).
 * Renvoie la liste d'origine, inchangée, s'il n'y a rien à faire.
 */
export function completerAvecSecours(
  liste: NewsArticle[],
  secours: NewsArticle[],
  gardes: Set<number>,
  compter: (l: NewsArticle[]) => number = (l) => l.length,
): NewsArticle[] {
  if (secours.length === 0) return liste;
  const reels = liste.filter((a) => !a.isSecours);
  const manque = Math.max(0, MINIMUM_ARTICLES - compter(reels));
  const disponibles = fusionnerArticles(reels, secours).slice(fusionnerArticles(reels, []).length);
  const fichesGardees = disponibles.filter((a) => gardes.has(a.id));
  const complement = disponibles.filter((a) => !gardes.has(a.id)).slice(0, Math.max(0, manque - fichesGardees.length));
  const voulues = [...fichesGardees, ...complement];

  const actuelles = liste.filter((a) => a.isSecours);
  const identiques = actuelles.length === voulues.length && voulues.every((v) => actuelles.some((a) => a.id === v.id));
  if (identiques) return liste;
  return [...reels, ...voulues.map((v) => actuelles.find((a) => a.id === v.id) ?? v)];
}

/** Charge le lot de secours publié avec le site ; liste vide si indisponible. */
export async function chargerSecours(): Promise<NewsArticle[]> {
  try {
    const reponse = await fetch(new URL(FICHIER_SECOURS, document.baseURI).href);
    if (!reponse.ok) return [];
    const lot = await reponse.json();
    if (!Array.isArray(lot?.articles)) return [];
    return lot.articles.filter(estArticle).map((a: NewsArticle) => ({ ...a, isSecours: true }));
  } catch {
    return [];
  }
}
