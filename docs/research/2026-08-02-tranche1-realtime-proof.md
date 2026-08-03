# Tranche 1 — preuves AudioCore et OpenAI Realtime

Date : 2026-08-02
Statut : tranche AudioCore/Realtime entièrement prouvée localement, nativement et contre la vraie API `gpt-realtime-2.1`.

## Contrat vérifié

- macOS uniquement pour le MVP.
- `Enregistrer` et `Mode Shadow` sont deux consentements indépendants.
- Une capture native unique alimente zéro, une ou deux routes.
- La route Enregistrer écrit deux pistes PCM locales progressives et n’effectue aucun accès réseau.
- La route Shadow mélange la chronologie micro/système, rééchantillonne 16 kHz → 24 kHz et n’écrit aucun audio.
- Le WebSocket, l’en-tête Bearer et la clé restent dans le processus principal.
- La session demande `gpt-realtime-2.1`, une sortie texte uniquement et `semantic_vad` sans création automatique de réponse.
- Le coaching utilise `response.create` avec `conversation: "none"`, une génération corrélée et une annulation ciblée par `response_id`.
- Une désactivation bloque les nouvelles trames dans le même tour d’événement, avant le teardown asynchrone.

Références officielles utilisées :

- [Realtime API avec WebSocket](https://developers.openai.com/api/docs/guides/realtime-websocket)
- [Conversations Realtime et réponses hors bande](https://developers.openai.com/api/docs/guides/realtime-conversations)
- [Détection vocale Realtime](https://developers.openai.com/api/docs/guides/realtime-vad)
- [Modèle gpt-realtime-2.1](https://developers.openai.com/api/docs/models/gpt-realtime-2.1)
- [Plugin GStreamer webrtcdsp](https://gstreamer.freedesktop.org/documentation/webrtcdsp/)
- [Runtime macOS officiel GStreamer](https://gstreamer.freedesktop.org/download/)
- [Electron desktopCapturer](https://www.electronjs.org/docs/latest/api/desktop-capturer)
- [Apple — Capturing screen content in macOS](https://developer.apple.com/documentation/screencapturekit/capturing-screen-content-in-macos)
- [Apple TN3127 — Inside Code Signing: Requirements](https://developer.apple.com/documentation/technotes/tn3127-inside-code-signing-requirements)
- [electron-builder — Code Signing for macOS](https://www.electron.build/docs/features/code-signing/code-signing-mac/)

## Matrice de consentement

| Enregistrer | Shadow | Capture | Artefact local | Audio réseau |
|---|---|---|---|---|
| off | off | non | non | non |
| on | off | oui | oui, pistes micro/système | non |
| off | on | oui | non | oui, PCM 24 kHz borné |
| on | on | une seule | oui | oui |

La matrice est exécutable avec `npm run test:audio-matrix`. Elle vérifie également l’arrêt indépendant et la révocation synchrone.

## Preuves obtenues

- TypeScript strict : vert.
- 125 tests ciblés T022 : verts.
- Suite complète après récupération de l’autorisation : 623 tests verts, 4 ignorés.
- Matrice explicite 00/10/01/11 : 4 scénarios verts.
- Lint : vert, zéro avertissement.
- Audit `critical` : zéro vulnérabilité critique.
- Build renderer/main/preload et DMG arm64 : verts.
- Smoke de lancement de l’app packagée : vert.
- Helper Swift `audiocapture` : build release vert et binaire exécutable présent.
- Addon AEC : build Electron arm64 vert avec GStreamer 1.28.5 et audit npm natif sans vulnérabilité.
- Bundle AEC autonome : le plugin officiel universel `webrtcdsp` 1.28.5 est vérifié par SHA-256, puis empaqueté avec 5 plugins et la fermeture de 13 bibliothèques.
- Portabilité Mach-O : aucune dépendance ni RPATH du bundle ne pointe vers Homebrew, `/usr/local` ou `/Library/Frameworks/GStreamer.framework`.
- Smoke AEC packagé : `raven-aec.node` initialise `webrtcdsp` et `webrtcechoprobe` depuis les seules ressources de `Raven.app`, sans `DYLD_LIBRARY_PATH` et sans sortie audio.
- Walkthrough audio macOS réel : 710 trames micro et 385 trames système reçues en huit secondes, octets immédiatement détruits, zéro artefact audio créé.
- Le bridge du smoke lit la clé chiffrée sous le nom interne macOS `project-raven`, la déchiffre uniquement dans un processus Electron enfant et ne la renvoie jamais au parent. La clé n’est ni écrite, ni passée en argument, ni affichée.

## Récupération ScreenCaptureKit et identité TCC

La capture utilisateur montrait Raven absent de **Confidentialité et sécurité → Enregistrement de l’écran et des sons du système**. Le bouton de l’onboarding appelait seulement le lien vers Réglages Système : aucune API de capture n’était touchée, donc macOS ne pouvait pas enregistrer Raven dans TCC.

La récupération apporte quatre garanties :

- `permissions:request-screen-recording` appelle `desktopCapturer.getSources` dans le processus principal avec une unique vignette 1×1 ; la source est immédiatement jetée et aucun contenu n’est persisté, rendu, journalisé ou transmis ;
- si l’accès reste refusé, l’application ouvre ensuite le panneau macOS précis et propose une relance, conformément au cycle documenté par Apple ;
- le bundle local est signé ad hoc par electron-builder avec l’identifiant `com.laxcorpresearch.raven`, Hardened Runtime et les entitlements Electron requis ; cette preuve locale ne vaut ni Developer ID ni notarisation ;
- `NSScreenCaptureUsageDescription`, `NSAudioCaptureUsageDescription` et `NSMicrophoneUsageDescription` sont présents dans le `Info.plist` final.

Preuves : 36 tests permissions verts, TypeScript et lint verts, build DMG vert, `codesign --verify --deep --strict` vert, identifiant signé `com.laxcorpresearch.raven`, smoke de lancement vert. Le bundler GStreamer a aussi été rendu idempotent : ses tests `grep` consomment désormais toute la sortie `otool` sous `pipefail`, évitant les faux négatifs de RPATH sur les binaires universels.

### Récupération Microphone et limite de la signature ad hoc

La build packagée courante a une signature ad hoc sans Team ID. Sa designated requirement est donc limitée à son CDHash exact. Apple documente que macOS enregistre cette exigence pour reconnaître une application autorisée à accéder au microphone : après un rebuild, le commutateur « Raven » peut encore représenter l’ancienne identité alors que la nouvelle build reçoit un statut non accordé.

Avec le consentement explicite de l’utilisateur, seule l’entrée Microphone de `com.laxcorpresearch.raven` a été réinitialisée ; ni ScreenCapture ni aucune autre application n’ont été touchés. La même build a ensuite été relancée, l’utilisateur a accepté la nouvelle demande macOS et a terminé l’onboarding. Une sonde expurgée exécutée directement dans le renderer packagé a renvoyé :

```text
microphone=granted screen=granted accessibility=granted
```

Le contrôle visuel a atteint l’étape 4 « Prêt pour une première réunion », puis la sortie de l’onboarding a créé le mode généraliste par défaut. Aucun secret, contenu audio ou mot de passe n’a été lu ni affiché pendant cette récupération.

Cette récupération prouve le parcours local courant, pas la stabilité entre deux builds : tant que Raven reste signé ad hoc, chaque reconstruction peut changer le CDHash et provoquer une nouvelle autorisation TCC ou Trousseau. Une identité Apple Development pour les builds de développement et Developer ID pour la distribution rendront l’identité stable ; aucune de ces identités n’est actuellement installée sur ce Mac. Une designated requirement locale basée seulement sur le bundle ID a été explicitement écartée, car elle serait falsifiable par une autre application.

## Smoke réel GPT Realtime

Commande :

```sh
npm run test:realtime:live
```

La commande récupère par défaut la clé depuis le stockage sécurisé Raven. Elle peut aussi recevoir `OPENAI_API_KEY` explicitement dans un environnement contrôlé, sans jamais l’imprimer. Le test génère localement une courte phrase avec la voix système macOS, l’envoie en PCM16 mono 24 kHz, attend un tour VAD puis une réponse ghost OOB. Il exige un delta texte, zéro événement de sortie audio, zéro chunk perdu et une réponse terminée.

Trace expurgée du 2026-08-02 :

```text
[realtime-live-proof] model=gpt-realtime-2.1 status=completed firstTextDeltaMs=1810 textChars=104 audioOutputEvents=0 audioChunksDropped=0 protocolErrors=0
```

Le contenu du prompt audio, de la réponse, les identifiants de requête et la clé sont volontairement absents de la trace. Vitest : 1 test réel passé en 4,32 s lors de la vérification finale après récupération TCC.
