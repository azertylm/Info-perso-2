/**
 * editionMemory : résumé compact des articles déjà rédigés dans la même édition,
 * transmis à chaque journaliste suivant (sujets/faits à ne pas reprendre, ouvertures déjà utilisées).
 */
import { phrases } from "./guard";

export interface EntreeMemoire {
  titre: string;
  faits: string[];
  ouverture: string;
}

export type EditionMemory = EntreeMemoire[];

export function souvenir(titre: string, texte: string): EntreeMemoire {
  const premiere = phrases(texte)[0] || "";
  const faits = (texte.match(/[^.!?]*\d[^.!?]*[.!?]/g) || []).map((s) => s.trim()).slice(0, 2).map((s) => s.slice(0, 110));
  return {
    titre,
    faits,
    ouverture: premiere.split(/\s+/).slice(0, 6).join(" "),
  };
}

export function memoireEnTexte(m: EditionMemory): string {
  if (!m.length) return "";
  const sujets = m.map((e) => `• ${e.titre}${e.faits.length ? ` — ${e.faits.join(" / ")}` : ""}`).join("\n");
  const ouvertures = m.map((e) => `« ${e.ouverture}… »`).join(", ");
  return `Sujets et faits déjà traités :\n${sujets}\nOuvertures déjà utilisées (interdit de recommencer ainsi) : ${ouvertures}`;
}
