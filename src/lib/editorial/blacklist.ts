/**
 * Liste noire anti-clichés « goût IA ».
 * Utilisée à deux endroits : citée dans les prompts ET vérifiée en code (guard.ts).
 */

export const CLICHES_LISTE: string[] = [
  "dans un monde en constante évolution",
  "à l'heure où",
  "il est crucial de noter",
  "il convient de souligner",
  "force est de constater",
  "cet événement souligne que",
  "en somme",
  "en conclusion",
  "en définitive",
  "un tournant majeur",
  "un défi de taille",
  "un enjeu crucial",
  "un enjeu majeur",
  "véritable",
  "paysage médiatique",
  "paysage technologique",
  "plonger au cœur de",
  "plongeons au cœur de",
  "plongeons dans",
  "fascinant",
  "révolutionner",
  "révolutionnaire",
  "inédit",
];

/** Motifs (insensibles à la casse et aux apostrophes/accents typographiques). */
export const CLICHES_MOTIFS: { nom: string; re: RegExp }[] = [
  { nom: "dans un monde en constante évolution", re: /dans un monde (?:en )?constante? (?:évolution|mutation|mouvement)/i },
  { nom: "à l'heure où", re: /\bà l['’]heure où\b/i },
  { nom: "il est crucial de noter", re: /\bil est (?:crucial|essentiel|important) de (?:noter|souligner|rappeler)\b/i },
  { nom: "il convient de souligner", re: /\bil convient (?:de|d['’])(?:\s)?(?:souligner|noter|rappeler|préciser)\b/i },
  { nom: "force est de constater", re: /\bforce est de (?:constater|reconnaître)\b/i },
  { nom: "cet événement souligne que", re: /\bcet? (?:événement|évènement|épisode|affaire|décision) souligne (?:que|bien)\b/i },
  { nom: "en somme", re: /\ben somme\b/i },
  { nom: "en conclusion", re: /\ben conclusion\b/i },
  { nom: "en définitive", re: /\ben définitive\b/i },
  { nom: "un tournant majeur", re: /\bun tournant (?:majeur|décisif|historique)\b/i },
  { nom: "un défi de taille", re: /\bun défi de taille\b/i },
  { nom: "un enjeu crucial/majeur", re: /\bun enjeu (?:crucial|majeur|capital|de taille)\b/i },
  { nom: "véritable", re: /\bvéritables?\b/i },
  { nom: "paysage médiatique/technologique", re: /\bpaysage (?:médiatique|technologique|numérique|politique|économique)\b/i },
  { nom: "plonger au cœur de", re: /\bplong(?:er|eons|e|ent|ée?s?)\s+(?:au cœur|au coeur|dans les coulisses)\b/i },
  { nom: "fascinant", re: /\bfascinant(?:e|es|s)?\b/i },
  { nom: "révolutionner", re: /\brévolutionn(?:er|e|ent|era|erait|aire|aires)\b/i },
  { nom: "pas seulement X, mais aussi Y", re: /\b(?:non seulement|pas seulement|pas uniquement|ne se limite pas à)\b[^.!?]{3,100}\bmais (?:aussi|également|encore)\b/i },
];

const normaliser = (s: string) => s.replace(/[’‘`]/g, "'");

/** Renvoie les clichés présents. « inédit » n'est toléré que si le texte source le dit lui-même. */
export function trouverCliches(texte: string, sourceTexte = ""): string[] {
  const t = normaliser(texte);
  const src = normaliser(sourceTexte);
  const trouves: string[] = [];
  for (const { nom, re } of CLICHES_MOTIFS) if (re.test(t)) trouves.push(nom);
  if (/\binédit(?:e|es|s)?\b/i.test(t) && !/\binédit(?:e|es|s)?\b/i.test(src)) trouves.push("inédit");
  return trouves;
}

/** Texte de la liste noire pour les prompts (court, lisible par un petit modèle). */
export const CLICHES_POUR_PROMPT =
  "« dans un monde en constante évolution », « à l'heure où », « il est crucial de noter », « il convient de souligner », " +
  "« force est de constater », « cet événement souligne que », « en somme », « en conclusion », « en définitive », " +
  "« un tournant majeur », « un défi de taille », « un enjeu crucial », « véritable », « paysage médiatique », " +
  "« plonger au cœur de », « fascinant », « révolutionner », « inédit », et la tournure « pas seulement X, mais aussi Y ».";
