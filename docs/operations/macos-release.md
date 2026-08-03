# Raven macOS MVP — procédure de release locale

## Portée de cette release candidate

Cette release est macOS Apple Silicon, signée **ad hoc** et destinée au test local. Elle n'est ni signée avec un certificat Developer ID, ni notarized, ni distribuée publiquement. `SuperMemoryProvider` n'est pas activé dans le MVP ; la frontière `KnowledgeProvider` locale reste l'extension prévue.

## Construire sous Node 22

```bash
npx -y node@22.23.2 --version
npm run build:macos
npm run smoke:aec:packaged
npm run smoke:macos
```

Le build compile le helper ScreenCaptureKit Swift, l'addon AEC, puis embarque les plugins et bibliothèques GStreamer. Le smoke de lancement utilise un profil temporaire et ne lit ni n'efface les données Raven de l'utilisateur.

## Artefact vérifié le 3 août 2026

- DMG : `release/0.1.0/Raven-Mac-0.1.0-Installer.dmg`
- Taille : `231225007` octets
- SHA-256 : `efc5c6334ac4c9b8f724987a3bddef8c66a5d0676e5c41ab29983e9f758df154`
- Application : Mach-O arm64, hardened runtime, signature ad hoc, aucun TeamIdentifier.
- Ressources natives : `swift/audiocapture`, `raven-aec.node`, 5 plugins et 13 bibliothèques GStreamer.

Le hash change à chaque reconstruction ; il doit être recalculé avant tout transfert.

## Installation locale

1. Ouvrir le DMG et copier Raven dans Applications.
2. Au premier lancement de cette build non notarized, utiliser clic droit → Ouvrir si Gatekeeper la bloque.
3. Dans l'onboarding, accorder Microphone puis Enregistrement de l'écran et des sons du système uniquement quand la fonction est activée.
4. Si macOS demande une relance après l'autorisation écran, quitter puis relancer Raven.
5. En cas de changement de build/bundle, retirer seulement l'ancienne entrée Raven du panneau concerné puis déclencher de nouveau le bouton Autoriser. Aucun mot de passe administrateur ou `sudo` n'est requis.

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

Une distribution à d'autres utilisateurs devra faire l'objet d'un lot séparé avec certificat Developer ID Application, signature reproductible, notarisation Apple, stapling et validation Gatekeeper sur une machine propre. Cette procédure ne doit jamais présenter l'actuelle signature ad hoc comme équivalente.
