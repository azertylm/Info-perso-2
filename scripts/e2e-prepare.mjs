// Prépare dist/api/* avec 3 articles à texte intégral pour les tests Playwright (aucun réseau).
import { mkdir, writeFile } from "node:fs/promises";
const texte =
  "Pour un T2 de 45 m² à Lille, la hausse représente 21 euros de plus par mois dès janvier 2027, selon les chiffres de l'observatoire local des loyers. " +
  "Le syndicat des locataires conteste le calcul, qui exclut selon lui les charges : « On ne comprend pas la méthode », a dénoncé sa porte-parole Claire Morel mardi devant la préfecture.\n\n" +
  "La ville compte 62 000 ménages locataires, soit 58 % des habitants. Les propriétaires estiment que la hausse reste inférieure à l'inflation de 4,1 % constatée en 2026, et rappellent que les travaux de rénovation énergétique ont coûté 1 200 euros en moyenne par logement.\n\n" +
  "Le préfet doit rendre un arbitrage d'ici le 15 décembre. On ne sait pas encore si le plafonnement sera étendu aux communes voisines de Roubaix et Tourcoing, où la hausse atteint 2,9 %. Une mission d'information présentera ses conclusions au conseil municipal en février.";
const now = Date.now();
const titres = [["Les loyers grimpent de 3,5 % à Lille", "Économie"], ["Un télescope repère une étoile qui clignote toutes les 7 heures", "Science"], ["Le musée rouvre ses salles après deux ans de travaux", "Culture"]];
const articles = titres.map(([title, category], i) => ({
  id: 1000 + i, title, source: "France Info", category, time: "Il y a 2 h", score: 95, emoji: "📻", tags: ["Direct Live"],
  summary: "Chapô RSS court.", content: texte, featured: i === 0, originalUrl: `https://www.francetvinfo.fr/exemple-${i}.html`, isLive: true, createdAt: now - i * 3600000,
  fullText: texte, mainSource: { name: "France Info", url: `https://www.francetvinfo.fr/exemple-${i}.html`, date: "2026-12-02T08:00:00.000Z" },
  contextFacts: ["Roubaix a enregistré une hausse de 2,9 % sur la même période."], mergedFrom: [],
}));
for (const d of ["dist/api/rss", "dist/api/ai", "dist/api/alphabette"]) await mkdir(d, { recursive: true });
await writeFile("dist/api/rss/live.json", JSON.stringify({ success: true, count: 3, articles }));
await writeFile("dist/api/ai/status.json", JSON.stringify({ configured: false }));
await writeFile("dist/api/alphabette/config.json", "{}");
