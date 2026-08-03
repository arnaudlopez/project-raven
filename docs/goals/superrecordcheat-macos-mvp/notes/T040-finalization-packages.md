# T040 — Packages de finalisation

## Décision

La tranche finale reste séquentielle : T041 livre le parcours post-réunion et la confidentialité ; T042 ajoute rotation/reconnexion/endurance puis construit et fume la release candidate macOS. Les deux lots touchent `AudioManager` et ne sont donc pas parallélisables.

SuperMemory reste explicitement hors MVP. T041 ne crée aucun `SuperMemoryProvider` : il conserve seulement la frontière `KnowledgeProvider` déjà livrée. La release candidate est locale et ad hoc ; signature Developer ID, notarisation et distribution externe ne peuvent être revendiquées sans identifiants Apple.

## Worker package T041 — Post-réunion et confidentialité

### Objectif

Livrer un pack post-réunion complet, atomique et réessayable depuis un enregistrement finalisé : manifest/consentements, transcript JSON + Markdown, résumé, décisions et actions. Exposer dans le dashboard la progression, la lecture, l'export et la suppression exacte du pack, avec une politique de rétention explicite. Ne rien produire lorsque Recording est resté désactivé ; un journal Shadow reste désactivé par défaut et ne peut exister que sur opt-in séparé.

### Invariants

- Toutes les générations de contenu utilisent OpenAI ; aucun fallback Anthropic, Deepgram, AssemblyAI ou Recall.
- Le job persistant distingue transcription, génération d'artefacts, terminé et erreur réessayable ; les sources audio survivent à toute panne réseau/API.
- `summary.md`, `actions.json`, `transcript/final.json` et `transcript/final.md` sont remplacés atomiquement avec permissions privées.
- Les actions structurées comportent responsable, échéance éventuelle, statut et provenance vers les segments ; une absence d'information reste `null`, jamais inventée.
- Export = copie vers une destination explicitement choisie. Suppression = enfant exact du répertoire recordings, confirmation UI, audit fichiers et index applicatif ; aucun glob ou chemin fourni librement par le renderer.
- Rétention par défaut : conservation jusqu'à suppression manuelle. CoachFrames persistés : désactivé par défaut. Les contrôles expliquent ce qui quitte la machine.
- Les tests de suppression utilisent uniquement des répertoires temporaires ; aucune donnée Raven réelle n'est effacée pendant le Worker.

### allowed_files

- `package.json`
- `src/main/postmeeting/types.ts`
- `src/main/postmeeting/openAIFileTranscription.ts`
- `src/main/postmeeting/transcriptReconciler.ts`
- `src/main/postmeeting/postMeetingProcessor.ts`
- `src/main/postmeeting/openAIPostMeetingArtifacts.ts`
- `src/main/postmeeting/artifactPackService.ts`
- `src/main/privacy/types.ts`
- `src/main/privacy/consentLedger.ts`
- `src/main/privacy/retentionService.ts`
- `src/main/audioManager.ts`
- `src/main/index.ts`
- `src/preload/index.ts`
- `src/renderer/src/types/global.d.ts`
- `src/renderer/src/components/dashboard/Dashboard.tsx`
- `src/renderer/src/components/dashboard/SessionList.tsx`
- `src/renderer/src/components/dashboard/SessionDetail.tsx`
- `src/renderer/src/components/dashboard/PostMeetingLibrary.tsx`
- `src/renderer/src/components/dashboard/PostMeetingPack.tsx`
- `src/renderer/src/components/dashboard/PrivacyControls.tsx`
- `src/main/__tests__/postMeetingProcessor.test.ts`
- `src/main/__tests__/openAIPostMeetingArtifacts.test.ts`
- `src/main/__tests__/artifactPackService.test.ts`
- `src/main/__tests__/consentLedger.test.ts`
- `src/main/__tests__/retentionService.test.ts`
- `src/main/__tests__/audioManager.test.ts`
- `src/main/__tests__/integration/postMeetingJourney.test.ts`
- `src/main/__tests__/openAIPostMeetingLive.test.ts`
- `scripts/smoke-openai-postmeeting.mjs`
- `docs/research/2026-08-03-tranche3-proof.md`

### verify

- `npx -y node@22.23.2 node_modules/typescript/bin/tsc --noEmit`
- `npx -y node@22.23.2 node_modules/vitest/vitest.mjs run src/main/__tests__/postMeetingProcessor.test.ts src/main/__tests__/openAIPostMeetingArtifacts.test.ts src/main/__tests__/artifactPackService.test.ts src/main/__tests__/consentLedger.test.ts src/main/__tests__/retentionService.test.ts src/main/__tests__/audioManager.test.ts src/main/__tests__/integration/postMeetingJourney.test.ts`
- `npm test`
- `npm run lint`
- `npm run test:postmeeting:live`
- `npm audit --audit-level=critical`
- `git diff --check`
- Démonstration temporaire : Recording-on produit le pack complet, un échec API reste réessayable, export copie le pack, suppression confirmée efface tous ses fichiers ; Shadow-only et 00 ne produisent aucun AudioAsset/transcript/pack.

### stop_if

- Une suppression viserait des données utilisateur réelles sans confirmation explicite.
- Le modèle OpenAI de résumé/actions ou son contrat structuré ne peut pas être validé sur l'API réelle.
- Un provider alternatif devient nécessaire pour masquer une erreur OpenAI.
- Des fichiers hors `allowed_files` sont nécessaires.
- Deux échecs identiques surviennent sans nouvelle hypothèse testable.

## Worker package T042 — Résilience et release candidate macOS

### Objectif

Ajouter rotation préventive de la session Realtime avant 55 minutes, reconnexion bornée et reprise par snapshot compact sans interrompre Recording ; exécuter des tests accélérés d'endurance/confidentialité ; construire sous Node 22 un DMG macOS ad hoc contenant les helpers natifs et prouver que l'application packagée démarre. Produire la documentation opérateur et la matrice de release sans prétendre à la notarisation.

### Invariants

- Rotation/reconnexion n'envoie jamais de vieux audio, n'active aucun consentement et ne redémarre pas Recording.
- Backoff borné avec jitter injectable, annulation immédiate quand Shadow est coupé, diagnostic sans clé/contenu.
- Le snapshot compact du brief/agenda/décisions/questions est réinjecté ; aucun transcript live n'est introduit.
- Test accéléré équivalent à >60 minutes, chaos réseau et capture persistante ; pas d'attente réelle d'une heure en CI.
- Build ad hoc local distinct de Developer ID/notarisation. Toute demande Apple reste un blocage externe documenté, pas un faux succès.
- Le package contient `audiocapture`, `raven-aec.node`, plugins et bibliothèques GStreamer ; le smoke utilise un profil temporaire et ne touche pas les données de l'utilisateur.
- Zéro vulnérabilité critique. Les vulnérabilités high résiduelles sont évaluées et ne sont pas corrigées par downgrade forcé non vérifié.

### allowed_files

- `package.json`
- `electron-builder.json5`
- `build/entitlements.raven.mac.plist`
- `.github/workflows/ci.yml`
- `vite.config.ts`
- `src/main/realtime/openAIRealtimeClient.ts`
- `src/main/realtime/shadowOrchestrator.ts`
- `src/main/realtime/shadowSession.ts`
- `src/main/realtime/sessionRotation.ts`
- `src/main/realtime/reconnectPolicy.ts`
- `src/main/meeting/meetingStateStore.ts`
- `src/main/audio/audioRouter.ts`
- `src/main/audioManager.ts`
- `src/main/index.ts`
- `src/main/systemAudioNative.ts`
- `src/main/permissions.ts`
- `src/native/swift/AudioCapture/Sources/AudioCapture/main.swift`
- `scripts/bundle-gstreamer-mac.sh`
- `scripts/smoke-macos-app.mjs`
- `scripts/smoke-packaged-aec.mjs`
- `scripts/walkthrough-macos-audio.mjs`
- `scripts/smoke-realtime-endurance.mjs`
- `src/main/__tests__/openAIRealtimeClient.test.ts`
- `src/main/__tests__/shadowOrchestrator.test.ts`
- `src/main/__tests__/shadowSession.test.ts`
- `src/main/__tests__/sessionRotation.test.ts`
- `src/main/__tests__/reconnectPolicy.test.ts`
- `src/main/__tests__/audioRouter.test.ts`
- `src/main/__tests__/audioManager.test.ts`
- `src/main/__tests__/integration/realtimeEndurance.test.ts`
- `docs/research/2026-08-03-tranche3-proof.md`
- `docs/operations/macos-release.md`

### verify

- `npx -y node@22.23.2 node_modules/typescript/bin/tsc --noEmit`
- `npx -y node@22.23.2 node_modules/vitest/vitest.mjs run src/main/__tests__/openAIRealtimeClient.test.ts src/main/__tests__/shadowOrchestrator.test.ts src/main/__tests__/shadowSession.test.ts src/main/__tests__/sessionRotation.test.ts src/main/__tests__/reconnectPolicy.test.ts src/main/__tests__/audioRouter.test.ts src/main/__tests__/audioManager.test.ts src/main/__tests__/integration/realtimeEndurance.test.ts`
- `npm test`
- `npm run lint`
- `npm run test:realtime:endurance`
- `npm audit --audit-level=critical`
- `npm run build:macos`
- `npm run smoke:aec:packaged`
- `npm run smoke:macos`
- `git diff --check`
- Walkthrough release : package lancé, deux contrôles visibles, capture/Recording/Shadow testés après éventuelle réautorisation TCC, pack post-réunion lisible et suppression sur fixture dédiée.

### stop_if

- Une opération demande les identifiants Apple, une signature Developer ID, une notarisation ou une distribution externe non autorisée.
- Une réautorisation TCC est nécessaire et l'utilisateur n'est pas disponible.
- Une commande destructive viserait une application ou des données utilisateur réelles.
- Des fichiers hors `allowed_files` sont nécessaires.
- Deux échecs identiques surviennent sans nouvelle hypothèse testable.

## Critères de release candidate

1. AC-01 à AC-28 ont une preuve actuelle dans les receipts et la matrice finale.
2. Les smokes OpenAI réels Realtime, coach, transcription et post-meeting sont verts avec traces expurgées.
3. Suite complète, lint, TypeScript et audit critique sont verts sous Node 22.
4. Le test accéléré de rotation/reconnexion prouve la continuité équivalente à plus de 60 minutes.
5. Le DMG ad hoc contient les helpers attendus et Raven.app reste vivant pendant le smoke.
6. Le walkthrough macOS confirme les consentements et le cycle Enregistrer/Shadow/post-réunion sur une fixture non sensible.
7. La documentation dit explicitement : non notarized, non distribué, SuperMemory non activé, macOS-only MVP.
