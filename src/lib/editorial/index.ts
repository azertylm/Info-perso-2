export * from "./pipeline";
export * from "./prompts";
export * from "./guard";
export * from "./blacklist";
export * from "./memoire";
import { articleExtractif, ArticleSource, lireCache, Longueur } from "./pipeline";

/** Texte immédiatement disponible (cache IA sinon extractif) : pour l'audio et la copie. */
export function texteSynchrone(a: ArticleSource, longueur: Longueur): string {
  const cache = lireCache(`${a.id}|${longueur}|ia`);
  if (cache) return cache.texte;
  return articleExtractif(a, longueur).texte;
}
