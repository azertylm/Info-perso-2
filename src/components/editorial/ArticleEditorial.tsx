import { useEffect, useRef, useState } from "react";
import { ChevronDown, Search } from "lucide-react";
import {
  AppelIA, ArticleRedige, ArticleSource, CreuserResultat, EditionMemory, Longueur, LONGUEURS,
  aTexteComplet, articleExtractif, creuser, creuserExtractif, ecrireArticle, ecrireCache,
  ecrireLongueur, lireCache, lireLongueur, souvenir,
} from "../../lib/editorial";

// ───────────── Longueur : synchronisée entre le tiroir Réglages et la lecture ─────────────

export function useLongueur(): Longueur {
  const [l, setL] = useState<Longueur>(() => lireLongueur());
  useEffect(() => {
    const f = (e: Event) => setL((e as CustomEvent).detail === "express" ? "express" : "approfondi");
    window.addEventListener("infoperso-longueur", f);
    return () => window.removeEventListener("infoperso-longueur", f);
  }, []);
  return l;
}

/** Sélecteur Express / Approfondi pour le tiroir Réglages (cibles ≥ 48 px, contrastes AAA). */
export function SelecteurLongueur({ isDark }: { isDark?: boolean }) {
  const longueur = useLongueur();
  return (
    <div role="radiogroup" aria-label="Longueur des articles" data-testid="selecteur-longueur" className="space-y-2">
      <p className={`text-sm font-bold ${isDark ? "text-slate-100" : "text-slate-900"}`}>Longueur des articles</p>
      <div className="grid grid-cols-2 gap-2">
        {(Object.keys(LONGUEURS) as Longueur[]).map((k) => {
          const actif = longueur === k;
          return (
            <button
              key={k}
              type="button"
              role="radio"
              aria-checked={actif}
              data-longueur={k}
              onClick={() => ecrireLongueur(k)}
              className={`min-h-[48px] px-3 py-2 rounded-xl border-2 text-left font-bold focus-visible:outline focus-visible:outline-4 focus-visible:outline-offset-2 focus-visible:outline-indigo-600 ${
                actif
                  ? "bg-indigo-800 border-indigo-900 text-white"
                  : isDark ? "bg-slate-900 border-slate-500 text-slate-100" : "bg-white border-slate-700 text-slate-900"
              }`}
            >
              <span className="block text-sm">{LONGUEURS[k].libelle}{k === "approfondi" ? " (par défaut)" : ""}</span>
              <span className={`block text-xs font-medium ${actif ? "text-indigo-100" : isDark ? "text-slate-200" : "text-slate-700"}`}>
                {LONGUEURS[k].detail}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

// ───────────── Rédaction d'un article (IA en 2 passes ou extractif) ─────────────

const memoireSession: EditionMemory = [];

export interface EtatEditorial {
  texte: string | null;
  mode: "ia" | "extractif" | null;
  chargement: boolean;
}

export function useTexteEditorial(article: ArticleSource | null, longueur: Longueur, appelIA: AppelIA | null): EtatEditorial {
  const [etat, setEtat] = useState<EtatEditorial>({ texte: null, mode: null, chargement: false });
  const jeton = useRef(0);

  useEffect(() => {
    const mon = ++jeton.current;
    if (!article || !aTexteComplet(article)) { setEtat({ texte: null, mode: null, chargement: false }); return; }
    const cle = `${article.id}|${longueur}|${appelIA ? "ia" : "x"}`;
    const cache = lireCache(cle);
    if (cache) { setEtat({ texte: cache.texte, mode: cache.mode, chargement: false }); return; }
    if (!appelIA) {
      const r = articleExtractif(article, longueur, memoireSession.filter((m) => m.titre !== article.title));
      ecrireCache(cle, r);
      setEtat({ texte: r.texte, mode: "extractif", chargement: false });
      return;
    }
    // Affichage immédiat : le texte extractif (instantané, sans IA) s'écrit tout de suite ; la version rédigée par l'IA le remplace dès qu'elle est prête.
    try {
      const provisoire = articleExtractif(article, longueur, memoireSession.filter((m) => m.titre !== article.title));
      setEtat({ texte: provisoire.texte, mode: "extractif", chargement: true });
    } catch {
      setEtat({ texte: null, mode: null, chargement: true });
    }
    (async () => {
      let r: ArticleRedige;
      try {
        r = await ecrireArticle({ article, longueur, appelIA, memoire: memoireSession.filter((m) => m.titre !== article.title) });
      } catch {
        r = articleExtractif(article, longueur, memoireSession);
      }
      if (mon !== jeton.current) return;
      ecrireCache(cle, r);
      if (!memoireSession.some((m) => m.titre === article.title)) {
        memoireSession.push(souvenir(article.title, r.texte));
        if (memoireSession.length > 8) memoireSession.shift();
      }
      setEtat({ texte: r.texte, mode: r.mode, chargement: false });
    })();
  }, [article?.id, longueur, !!appelIA]); // eslint-disable-line react-hooks/exhaustive-deps

  return etat;
}

// ───────────── Tiroir « Source » (replié par défaut) ─────────────

export function SourceTiroir({ article, isDark }: { article: ArticleSource & { source?: string; originalUrl?: string; createdAt?: number }; isDark?: boolean }) {
  const [ouvert, setOuvert] = useState(false);
  const nom = article.mainSource?.name || article.source || "Source";
  const url = article.mainSource?.url || article.originalUrl;
  const dateBrute = article.mainSource?.date || (article.createdAt ? new Date(article.createdAt).toISOString() : "");
  const date = dateBrute ? new Date(dateBrute).toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric" }) : "";
  return (
    <div data-testid="source-tiroir" className={`mt-4 rounded-xl border-2 ${isDark ? "border-slate-500 bg-slate-900 text-slate-100" : "border-slate-700 bg-white text-slate-900"}`}>
      <button
        type="button"
        aria-expanded={ouvert}
        aria-controls="source-tiroir-contenu"
        onClick={() => setOuvert((o) => !o)}
        className="w-full min-h-[48px] px-4 flex items-center justify-between gap-2 font-bold text-sm focus-visible:outline focus-visible:outline-4 focus-visible:outline-offset-2 focus-visible:outline-indigo-600 rounded-xl"
      >
        <span>Source</span>
        <ChevronDown className={`w-5 h-5 transition-transform ${ouvert ? "rotate-180" : ""}`} aria-hidden="true" />
      </button>
      {ouvert && (
        <div id="source-tiroir-contenu" className="px-4 pb-4 text-sm space-y-1">
          <p><strong>{nom}</strong>{date ? ` · ${date}` : ""}</p>
          {url && (
            <a href={url} target="_blank" rel="noopener noreferrer" className={`inline-flex items-center min-h-[48px] underline font-semibold ${isDark ? "text-sky-200" : "text-indigo-900"}`}>
              Lire l'article d'origine
            </a>
          )}
        </div>
      )}
    </div>
  );
}

// ───────────── « Creuser » : nuances + « Qu'est-ce que ça change pour moi ? » ─────────────

export function CreuserVolets({ article, texteAffiche, appelIA, isDark }: { article: ArticleSource; texteAffiche: string; appelIA: AppelIA | null; isDark?: boolean }) {
  const [res, setRes] = useState<CreuserResultat | null>(null);
  const [charge, setCharge] = useState(false);
  useEffect(() => { setRes(null); setCharge(false); }, [article.id]);

  const lancer = async () => {
    setCharge(true);
    try {
      setRes(appelIA ? await creuser({ article, articleAffiche: texteAffiche, appelIA }) : creuserExtractif(article, texteAffiche));
    } catch {
      setRes(creuserExtractif(article, texteAffiche));
    } finally { setCharge(false); }
  };
  const carte = `rounded-xl border-2 p-4 space-y-2 ${isDark ? "border-slate-500 bg-slate-900 text-slate-100" : "border-slate-700 bg-white text-slate-900"}`;
  return (
    <section data-testid="creuser-volets" aria-label="Creuser le sujet" className="mt-4 space-y-3">
      <button
        type="button"
        data-testid="creuser-bouton"
        onClick={lancer}
        disabled={charge}
        className="min-h-[48px] px-5 rounded-xl bg-indigo-800 hover:bg-indigo-700 disabled:opacity-60 text-white font-bold text-sm inline-flex items-center gap-2 focus-visible:outline focus-visible:outline-4 focus-visible:outline-offset-2 focus-visible:outline-indigo-600"
      >
        <Search className="w-4 h-4" aria-hidden="true" />
        {charge ? "Je creuse…" : "Creuser"}
      </button>
      {res && (
        <div className="space-y-3">
          <div className={carte} data-testid="creuser-nuances">
            <h4 className="font-bold text-base">Nuances, points de vue et temps long</h4>
            {res.nuances.split(/\n{2,}/).map((p, i) => <p key={i} className="leading-relaxed text-sm sm:text-base">{p}</p>)}
          </div>
          <div className={carte} data-testid="creuser-pour-moi">
            <h4 className="font-bold text-base">Qu'est-ce que ça change pour moi ?</h4>
            {res.pourMoi.length === 0 && <p className="text-sm">Le texte source ne donne pas d'élément pratique supplémentaire.</p>}
            {res.pourMoi.map((qr, i) => (
              <div key={i} className="space-y-1">
                <p className="font-bold text-sm">{qr.question}</p>
                <p className="leading-relaxed text-sm sm:text-base">{qr.reponse}</p>
              </div>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}
