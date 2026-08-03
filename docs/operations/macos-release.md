# Raven macOS MVP — procédure de release locale

## Portée de cette release candidate

Cette release est macOS Apple Silicon et destinée au test local. Sur la machine d'Arnaud, electron-builder découvre automatiquement l'identité autosignée `Raven Local Code Signing 2026` dans le trousseau. Cette identité stabilise les autorisations TCC locales, mais n'est ni un certificat Developer ID, ni une notarisation Apple, et ne convient pas à une distribution publique. En CI sans identité disponible, le paquet smoke reste non signé. `SuperMemoryProvider` n'est pas activé dans le MVP ; la frontière `KnowledgeProvider` locale reste l'extension prévue.

## Construire sous Node 22

```bash
npx -y node@22.23.2 --version
npm run build:macos
npm run smoke:aec:packaged
npm run smoke:macos
```

Le build compile le helper ScreenCaptureKit Swift, l'addon AEC, puis embarque les plugins et bibliothèques GStreamer. Le smoke de lancement utilise un profil temporaire et ne lit ni n'efface les données Raven de l'utilisateur.

Pour sélectionner explicitement l'identité locale si plusieurs certificats de signature sont installés :

```bash
CSC_NAME="Raven Local Code Signing 2026" npm run build:macos
```

## Artefact vérifié le 3 août 2026

- DMG : `release/0.1.0/Raven-Mac-0.1.0-Installer.dmg`
- Taille : `232326006` octets
- SHA-256 : `651614292170ec5bc06c62a7381dca28e3e6b3d8988129bc3d251e313ef0d1d6`
- Application : Mach-O arm64, hardened runtime. La signature dépend de l'identité disponible au moment du build ; le paquet local est signé avec `Raven Local Code Signing 2026` et le paquet CI reste non signé.
- Ressources natives : `swift/audiocapture`, `raven-aec.node`, 5 plugins et 13 bibliothèques GStreamer.

Le hash change à chaque reconstruction ; il doit être recalculé avant tout transfert.

## Installation locale

1. Ouvrir le DMG et copier Raven dans Applications.
2. Au premier lancement de cette build non notarized, utiliser clic droit → Ouvrir si Gatekeeper la bloque.
3. Dans l'onboarding, accorder Microphone puis Enregistrement de l'écran et des sons du système uniquement quand la fonction est activée.
4. Si macOS demande une relance après l'autorisation écran, quitter puis relancer Raven.
5. Après la première autorisation accordée à une build signée avec `Raven Local Code Signing 2026`, les reconstructions signées par la même identité conservent une exigence de code stable. Si l'identité ou le bundle ID change, retirer seulement l'ancienne entrée Raven du panneau concerné puis déclencher de nouveau le bouton Autoriser.

## Walkthrough de release

Le contrôle non persistant suivant compte les frames et jette immédiatement les payloads :

```bash
MACOS_AUDIO_WALKTHROUGH=1 npm run walkthrough:macos-audio
```

Preuve actuelle : `micFrames=719`, `systemFrames=388` en huit secondes.

Puis, dans Raven :

1. Vérifier que Enregistrer et Mode Shadow sont désactivés au démarrage.
2. Activer Enregistrer seul, lire une source système non sensible, parler quelques secondes, puis arrêter.
3. Vérifier qu'un compte-rendu apparaît, atteint Prêt et contient transcription, résumé, décisions/actions et l'encart de confidentialité.
4. Exporter le pack vers un dossier de test explicitement choisi.
5. Activer Shadow seul et confirmer qu'aucun nouvel enregistrement/pack n'est créé.
6. Activer les deux, couper Shadow et confirmer qu'Enregistrer reste actif, puis terminer la réunion.
7. Supprimer uniquement le pack de fixture via la confirmation intégrée.

## Résilience et sécurité

- Rotation Realtime préventive à 54 minutes.
- Reconnexion bornée : 5 tentatives, backoff exponentiel avec jitter, maximum 8 secondes.
- Aucun ancien audio n'est mis en file ou rejoué ; la reprise réinjecte seulement brief + agenda/décisions/questions compactes.
- La révocation Shadow annule immédiatement rotation et reconnexion sans toucher Enregistrer.
- Audit attendu : zéro vulnérabilité critique. Les deux `high` actuelles viennent de `sharp/libvips` via `@xenova/transformers`; le correctif automatique propose un downgrade majeur non accepté. `esbuild` conserve une alerte `low` concernant le serveur de développement Windows, hors cible macOS packagée.

## Ce qui nécessite des identifiants Apple

Une distribution à d'autres utilisateurs devra faire l'objet d'un lot séparé avec certificat Developer ID Application, signature reproductible, notarisation Apple, stapling et validation Gatekeeper sur une machine propre. Cette procédure ne doit jamais présenter l'actuel certificat local autosigné comme équivalent.
