export function PrivacyControls() {
  return (
    <div className="rounded-xl border border-emerald-100 bg-emerald-50/70 p-4 text-xs text-emerald-950">
      <p className="font-semibold">Confidentialité de ce parcours</p>
      <ul className="mt-2 space-y-1.5 text-emerald-800">
        <li>• Un compte-rendu existe uniquement après activation explicite d’Enregistrer.</li>
        <li>• L’audio et la transcription sont envoyés exclusivement à OpenAI pour ce traitement.</li>
        <li>• L’historique des cartes Shadow n’est conservé que si tu l’actives au démarrage.</li>
        <li>• Les fichiers restent sur ce Mac jusqu’à leur suppression manuelle.</li>
      </ul>
    </div>
  )
}
