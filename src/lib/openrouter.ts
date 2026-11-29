/**
 * IA gratuite d'Info Perso : connexion OpenRouter en 3 clics (OAuth PKCE, 100 % dans le navigateur).
 * La clé reste dans CE navigateur et ne sert qu'à appeler openrouter.ai. Aucun modèle à choisir :
 * le routeur gratuit « openrouter/free » (et, en secours, les modèles « :free » du moment) sont utilisés.
 */

const CLE = 'infoperso_openrouter_key';
const VERIFICATEUR = 'infoperso_openrouter_verifier';

export function lireCleOpenRouter(): string {
  try { return (localStorage.getItem(CLE) || '').trim(); } catch { return ''; }
}

export function enregistrerCleOpenRouter(cle: string) {
  try { cle ? localStorage.setItem(CLE, cle) : localStorage.removeItem(CLE); } catch { /* stockage indisponible */ }
  window.dispatchEvent(new Event('infoperso-openrouter'));
}

const b64url = (buf: ArrayBuffer | Uint8Array) =>
  btoa(String.fromCharCode(...new Uint8Array(buf as ArrayBuffer))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

export async function connecterOpenRouter() {
  const verificateur = b64url(crypto.getRandomValues(new Uint8Array(32)));
  sessionStorage.setItem(VERIFICATEUR, verificateur);
  const defi = b64url(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verificateur)));
  const p = new URLSearchParams({
    callback_url: window.location.origin + window.location.pathname,
    code_challenge: defi,
    code_challenge_method: 'S256',
    key_label: 'Info Perso (Alphabette)',
  });
  window.location.href = `https://openrouter.ai/auth?${p.toString()}`;
}

/** Au retour d'OpenRouter (?code=…) : échange le code contre la clé. */
export async function terminerConnexionOpenRouter(): Promise<{ ok: boolean; erreur?: string } | null> {
  const params = new URLSearchParams(window.location.search);
  const code = params.get('code');
  const verificateur = sessionStorage.getItem(VERIFICATEUR);
  if (!code || !verificateur) return null;
  params.delete('code');
  const reste = params.toString();
  history.replaceState(null, '', window.location.pathname + (reste ? `?${reste}` : '') + window.location.hash);
  sessionStorage.removeItem(VERIFICATEUR);
  try {
    const r = await fetch('https://openrouter.ai/api/v1/auth/keys', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code, code_verifier: verificateur, code_challenge_method: 'S256' }),
    });
    const d = await r.json().catch(() => ({}));
    if (!r.ok || !d?.key) return { ok: false, erreur: d?.error?.message || `OpenRouter a refusé la connexion (${r.status}).` };
    enregistrerCleOpenRouter(d.key);
    return { ok: true };
  } catch {
    return { ok: false, erreur: "Impossible de joindre OpenRouter. Réessayez." };
  }
}

let modelesLibres: string[] | null = null;
async function modelesGratuits(natif: typeof fetch): Promise<string[]> {
  if (modelesLibres) return modelesLibres;
  try {
    const d = await (await natif('https://openrouter.ai/api/v1/models')).json();
    modelesLibres = (d.data || [])
      .filter((m: any) => /:free$/.test(m.id) && (m.architecture?.output_modalities || ['text']).join() === 'text' && !/image|audio|vision|embed|guard|moderat/i.test(m.id))
      .map((m: any) => m.id)
      .slice(0, 6);
  } catch { modelesLibres = []; }
  return modelesLibres!;
}

/** Appelle l'IA gratuite d'OpenRouter ; renvoie le texte. */
export async function appelerOpenRouterGratuit(natif: typeof fetch, cle: string, messages: { role: string; content: string }[], maxTokens?: number): Promise<string> {
  let derniere = '';
  for (const model of ['openrouter/free', ...(await modelesGratuits(natif))]) {
    const res = await natif('https://openrouter.ai/api/v1/chat/completions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${cle}`, 'X-Title': 'Info Perso (Alphabette)' },
      body: JSON.stringify({ model, messages, max_tokens: Math.min(maxTokens || 4000, 4000) }),
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok) {
      const txt = data?.choices?.[0]?.message?.content;
      if (txt) return txt;
      derniere = 'réponse vide';
      continue;
    }
    if (res.status === 401) throw new Error("Connexion OpenRouter expirée : réactivez l'IA gratuite dans le Trousseau de clés.");
    derniere = data?.error?.message || `erreur ${res.status}`;
  }
  throw new Error(`Les IA gratuites sont saturées ou limitées aujourd'hui, réessayez dans un moment (${derniere}).`);
}
