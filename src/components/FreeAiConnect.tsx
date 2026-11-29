import React, { useEffect, useState } from "react";
import { Zap, CheckCircle2 } from "lucide-react";
import { connecterOpenRouter, enregistrerCleOpenRouter, lireCleOpenRouter } from "../lib/openrouter";

/** Bloc « IA gratuite en 3 clics » (OpenRouter) : à afficher en tête des fenêtres de clés. */
export default function FreeAiConnect({ themeMode = "dark" }: { themeMode?: "light" | "dark" }) {
  const [connecte, setConnecte] = useState(Boolean(lireCleOpenRouter()));
  useEffect(() => {
    const maj = () => setConnecte(Boolean(lireCleOpenRouter()));
    window.addEventListener("infoperso-openrouter", maj);
    return () => window.removeEventListener("infoperso-openrouter", maj);
  }, []);
  const sombre = themeMode === "dark";
  return (
    <div className={`p-4 rounded-xl border space-y-2 text-sm ${sombre ? "bg-emerald-950/30 border-emerald-500/40 text-emerald-100" : "bg-emerald-50 border-emerald-300 text-emerald-950"}`}>
      <div className="font-bold flex items-center gap-2">
        {connecte ? <CheckCircle2 className="w-4 h-4 text-emerald-400" /> : <Zap className="w-4 h-4 text-emerald-400" />}
        {connecte ? "IA gratuite activée" : "IA gratuite en 3 clics"}
      </div>
      <p className="text-xs leading-relaxed opacity-90">
        {connecte
          ? "Les outils d'analyse utilisent l'IA gratuite quand aucune clé n'est renseignée pour le fournisseur choisi."
          : "Sans carte bancaire : créez un compte gratuit chez OpenRouter, autorisez, et c'est prêt. Le modèle est choisi automatiquement. Les modèles gratuits sont parfois plus lents ou limités par jour."}
      </p>
      {connecte ? (
        <button type="button" onClick={() => enregistrerCleOpenRouter("")} className="min-h-[40px] px-3 rounded-lg border border-emerald-500/40 text-xs font-semibold hover:bg-emerald-500/10">
          Désactiver sur cet appareil
        </button>
      ) : (
        <button type="button" onClick={() => { void connecterOpenRouter(); }} className="min-h-[44px] px-4 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-bold flex items-center gap-2">
          <Zap className="w-4 h-4" /> Activer l'IA gratuite
        </button>
      )}
      <p className="text-[11px] opacity-70">Vous pouvez aussi utiliser votre propre clé Gemini ou Claude ci-dessous (avancé).</p>
    </div>
  );
}
