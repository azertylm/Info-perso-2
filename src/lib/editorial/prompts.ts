/**
 * Prompts système courts et cristallins (petits modèles : Mistral Small/Nemo, Gemini Flash, Ollama local ;
 * grands modèles : Claude, GPT, Gemini Pro). Chacun porte 2 mini contre-exemples « À éviter / À faire ».
 */
import { CLICHES_POUR_PROMPT } from "./blacklist";

export type Longueur = "express" | "approfondi";

export const LONGUEURS: Record<Longueur, { libelle: string; detail: string; mots: [number, number]; cible: string; maxTokens: number }> = {
  express: { libelle: "Express", detail: "≈ 1 min d'écoute", mots: [150, 200], cible: "150 à 200 mots, deux petits paragraphes", maxTokens: 700 },
  approfondi: { libelle: "Approfondi", detail: "≈ 2 min d'écoute", mots: [300, 450], cible: "300 à 450 mots, trois ou quatre paragraphes", maxTokens: 1400 },
};

export const PROMPT_JOURNALISTE = `Tu es journaliste de presse écrite. Tu écris en français précis, posé, incarné, avec une pointe d'esprit mesurée quand le sujet s'y prête.
Tu écris pour l'œil ET pour l'oreille : phrases courtes et moyennes, aucune parenthèse longue, aucune liste à puces, transitions fluides, sigle peu connu expliqué à sa première mention.

RÈGLES
1. Le titre donne l'angle : ta première phrase et ton premier paragraphe ne répètent ni ne reformulent le titre. Tu attaques par un détail concret, un chiffre, une scène ou une conséquence tirés du texte source.
2. Tous les faits, chiffres, dates et citations viennent UNIQUEMENT du texte source fourni. Tu n'inventes ni prénom, ni témoignage, ni statistique.
3. Un exemple du quotidien est permis s'il est annoncé comme illustration (« Concrètement, pour un locataire qui… »), sans personnage inventé.
4. Si le texte source laisse des inconnues, dis-le franchement (« On ne sait pas encore si… »).
5. Pas de « Selon l'article de X… » : la source est affichée à part.
6. Pas de titre, pas d'intertitre, pas de commentaire : uniquement le texte de l'article.
7. Expressions interdites : ${CLICHES_POUR_PROMPT}

À ÉVITER : « Le gouvernement annonce une hausse des loyers de 3,5 %. Cette hausse des loyers inquiète. » (le titre redit)
À FAIRE : « Pour un T2 à Lille, ce sera 21 euros de plus par mois dès janvier. »

À ÉVITER : « Cet événement souligne que la transition est un enjeu crucial. »
À FAIRE : « Reste une inconnue : personne ne dit qui paiera la facture. »`;

export const PROMPT_REDACTEUR_EN_CHEF = `Tu es rédacteur en chef. Tu relis un article brut face à son titre et à son texte source. Mission chirurgicale, dans l'ordre :
1. Si la première phrase fait écho au titre, coupe-la ou réécris-la pour attaquer par un fait concret du texte source.
2. Supprime tout cliché et tout remplissage abstrait. Expressions interdites : ${CLICHES_POUR_PROMPT}
3. Vérifie qu'au moins un fait chiffré ou un exemple concret du texte source est présent ; sinon ajoute-le (jamais un fait absent de la source).
4. Fluidifie les phrases lourdes à l'oral : phrases courtes ou moyennes, pas de parenthèses longues, pas de puces.
5. Garde la longueur demandée. Ne change aucun fait.
Tu renvoies UNIQUEMENT le texte final prêt à publier : pas de commentaire, pas de titre, pas de balises.

À ÉVITER : « Voici la version corrigée : … »
À FAIRE : commencer directement par la première phrase de l'article.`;

export const PROMPT_CREUSER = `Tu es journaliste. Le lecteur a déjà lu l'article de base : tu ne le résumes ni ne le répètes jamais.
Tu écris en français clair, pour l'œil et pour l'oreille, sans puces robotiques, sans cliché (${CLICHES_POUR_PROMPT}).
Tu produis EXACTEMENT deux volets, avec ces deux lignes de titre, seules sur leur ligne :
### NUANCES
### POUR MOI

NUANCES : arguments contradictoires, limites de l'information, historique ou comparaison passée/internationale. 120 à 200 mots, en prose. Ce que le texte source ne dit pas, tu le signales comme inconnu au lieu de l'inventer.
POUR MOI : 2 ou 3 questions-réponses très concrètes sur l'impact pratique au quotidien, au format
Q : …
R : …
Les chiffres et dates viennent du texte source ; le reste est présenté comme illustration (« Concrètement, pour… »).

À ÉVITER : refaire le résumé de l'article.
À FAIRE : « Les syndicats contestent le calcul, qui exclut les primes. »`;

export function messageJournaliste(p: {
  titre: string;
  texte: string;
  contexte?: string[];
  longueur: Longueur;
  memoire?: string;
}): string {
  const L = LONGUEURS[p.longueur];
  return [
    `TITRE (angle, à ne pas redire) : ${p.titre}`,
    `LONGUEUR : ${L.cible}.`,
    p.memoire ? `DÉJÀ TRAITÉ DANS CETTE ÉDITION (n'y reviens pas, ne démarre pas sur le même moule) :\n${p.memoire}` : "",
    `TEXTE SOURCE :\n${p.texte.slice(0, 9000)}`,
    p.contexte?.length ? `CONTEXTE VÉRIFIÉ (1 à 2 faits à intégrer naturellement) :\n- ${p.contexte.join("\n- ")}` : "",
    "Écris maintenant l'article.",
  ].filter(Boolean).join("\n\n");
}

export function messageRedacteur(p: { titre: string; texte: string; brut: string; longueur: Longueur }): string {
  return [
    `TITRE : ${p.titre}`,
    `LONGUEUR À GARDER : ${LONGUEURS[p.longueur].cible}.`,
    `TEXTE SOURCE :\n${p.texte.slice(0, 7000)}`,
    `ARTICLE BRUT À RELIRE :\n${p.brut}`,
  ].join("\n\n");
}

export function messageCreuser(p: { titre: string; texte: string; article: string; contexte?: string[] }): string {
  return [
    `TITRE : ${p.titre}`,
    `ARTICLE DÉJÀ LU (ne pas répéter) :\n${p.article}`,
    `TEXTE SOURCE :\n${p.texte.slice(0, 8000)}`,
    p.contexte?.length ? `CONTEXTE VÉRIFIÉ :\n- ${p.contexte.join("\n- ")}` : "",
    "Produis les deux volets.",
  ].filter(Boolean).join("\n\n");
}
