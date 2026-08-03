# Tranche 2 — moteur produit généraliste

Date : 2026-08-02
Statut : T031 et T032 implémentés et prouvés, y compris sur les API OpenAI réelles.

## Contrat T031 livré

- `RecordingService` reste une route locale sans client réseau.
- Aucun fichier n’est créé avant l’activation explicite d’Enregistrer.
- Chaque frame est écrite dans sa piste source avec un index JSONL contenant source, séquence, timestamp monotone, offset et taille.
- Les pistes PCM et leurs index sont synchronisés par `fsync` à cadence bornée ; le manifest v2 est remplacé atomiquement puis le répertoire est synchronisé lorsque le système de fichiers le permet.
- La finalisation aligne microphone et système sur une même chronologie, insère le silence correspondant aux écarts, produit deux WAV sources et un mix WAV PCM 16 kHz mono, puis calcule leur SHA-256.
- Le scanner de démarrage répare un index tronqué, tronque seulement la queue PCM non indexée et finalise les enregistrements interrompus.
- Le job post-réunion est persisté avant tout appel réseau. Une panne OpenAI produit `retryable_error`, conserve toutes les sources et supprime uniquement les chunks temporaires d’upload.
- La suppression physique refuse les identifiants non canoniques et ne cible qu’un enfant exact du répertoire `recordings`.

## Transcription OpenAI différée

La documentation actuelle recommande [`gpt-transcribe` pour les fichiers terminés](https://developers.openai.com/api/docs/guides/speech-to-text). Elle accepte notamment WAV et limite chaque fichier à 25 Mo. Les WAV sources sont donc découpés localement sous 24 Mo ; chaque chunk conserve un offset calculé depuis le flux PCM aligné.

`gpt-transcribe` ne prétend pas fournir les timestamps mot ou segment : la même documentation réserve `timestamp_granularities[]` à `whisper-1`. Le MVP reste OpenAI-only sur le modèle explicitement retenu et produit une chronologie de niveau chunk à partir de ses propres index, sans fallback Whisper ni transcription live. Le contrat multipart et la liste des modèles sont également vérifiés dans la [référence `POST /v1/audio/transcriptions`](https://developers.openai.com/api/reference/resources/audio/subresources/transcriptions/methods/create).

La clé provient de `safeStorage`, reste dans le processus principal et n’apparaît ni dans le job, ni dans le transcript, ni dans la trace de preuve.

Trace réelle expurgée :

```text
[transcription-live-proof] model=gpt-transcribe status=completed textChars=86 languages=1 audioBytes=179372
```

Le contenu audio synthétique, le transcript, les identifiants de requête et la clé sont volontairement absents de cette trace.

## Vérifications T031

- Tests ciblés Recording/PostMeeting : 35 tests verts après intégration AudioManager.
- Suite complète : 634 tests verts, 5 ignorés.
- Smoke réel `gpt-transcribe` : vert en 2,42 s.
- TypeScript strict : vert.
- ESLint : vert, zéro avertissement.
- Audit au seuil critique : vert ; les deux `high` sharp/libvips et le `low` esbuild Windows restent les constats connus de fondation.
- Build Vite renderer/main/preload : vert. Les avertissements historiques de fontes et de taille de chunks restent non bloquants.
- `git diff --check` : vert.

Le package `Raven.app` n’a volontairement pas été reconstruit pendant cette étape : une reconstruction ad hoc changerait son CDHash et invaliderait à nouveau les autorisations TCC alors que l’utilisateur n’est plus disponible pour les confirmer. Le code et les bundles JavaScript sont prouvés ; la prochaine reconstruction packagée attendra une fenêtre de validation macOS ou une identité de signature stable.

## Contrat T032 implémenté

- `MeetingBrief` v1 et son `IdentityProfile` sont génériques, normalisés, versionnés et persistés par remplacement atomique avec permissions `0600`.
- Le prompt stable ne contient aucune branche sectorielle. Les scénarios commercial, entretien et projet ne sont que trois fixtures appliquées au même compilateur de brief.
- `KnowledgeProvider` constitue la frontière d’adaptation. Le MVP instancie uniquement `LocalRagProvider`, qui enveloppe le RAG existant, conserve score et provenance et n’initialise aucun téléchargement de modèle sans contexte local sélectionné. Un éventuel adaptateur SuperMemory reste hors MVP.
- `MeetingStateStore` conserve un état compact du sujet, de l’agenda, des questions, décisions et de la source audio récente.
- Chaque tour confirmé déclenche deux réponses OpenAI `conversation: "none"` corrélées par `turn_id` et `generation` : `ghost_reply` texte et `coach_frame` via l’outil obligatoire `publish_coach_frame`.
- Les deux calculs restent concurrents. Si le frame structuré finit avant le premier delta rapide, il est retenu localement puis publié immédiatement après ce delta (ou après la fin de la voie rapide si elle ne produit aucun texte), ce qui rend l’ordre d’affichage déterministe sans sérialiser les appels.
- Le parser rejette tout frame non corrélé ou mal formé. Il accepte les arguments complets depuis `response.done.response.output[]`, chemin garanti par la [documentation Realtime function calling](https://developers.openai.com/api/docs/guides/realtime-conversations#function-calling), ainsi que les événements incrémentaux lorsqu’ils sont présents.
- `CoachBoardStore` fusionne par identifiant stable, rejette les générations obsolètes, ordonne épinglage puis priorité, expire les cartes non épinglées et permet ignorer/épingler.
- L’éditeur du brief est disponible dans le dashboard et le CoachBoard dans l’overlay. Les types `SAY_NOW`, `ASK` et `WATCH` coexistent sans remplacer la réponse prononçable rapide.

Le choix `conversation: "none"` est conforme au mécanisme officiel des [réponses Realtime hors conversation](https://developers.openai.com/api/docs/guides/realtime-conversations#create-responses-outside-the-default-conversation), lequel autorise aussi plusieurs réponses concurrentes et leur corrélation par métadonnées.

## Vérifications T032

- Tests ciblés T032 : 50 tests verts avant durcissement de l’ordre ; tests du moteur après durcissement : 20 verts.
- Suite complète finale : 645 tests verts, 6 ignorés.
- TypeScript strict : vert.
- ESLint : vert, zéro avertissement.
- Audit au seuil critique : vert ; les constats `sharp/libvips` élevés et `esbuild` faible restent inchangés.
- Build Vite renderer/main/preload : vert après le dernier durcissement. Les avertissements historiques de fontes et de taille de chunks restent non bloquants.
- `git diff --check` : vert.

### Gate réel Realtime coach

Le smoke `test:realtime:coach-live` récupère la clé depuis le stockage sécurisé de Raven, synthétise une phrase locale et attend le premier delta `ghost_reply` puis un `publish_coach_frame`. Le diagnostic a montré que la session et la détection du début de parole fonctionnaient, mais que le VAD sémantique ne fermait pas le fichier audio synthétique. Ce comportement ne correspond pas au flux continu réel de Raven et empêchait seulement le test borné d'atteindre son tour.

Deux écarts locaux ont été corrigés et couverts : lecture des arguments complets dans `response.done`, puis rétention d’un frame qui terminerait avant le premier delta rapide. Le smoke inclut uniquement des compteurs d’événements, lanes et erreurs protocolaires expurgés en cas d’échec. Pour son entrée audio bornée uniquement, il émet maintenant `input_audio_buffer.commit` après la phrase et son silence ; le chemin produit conserve le VAD sémantique pour les flux continus réels.

Trace réelle expurgée :

```text
[realtime-coach-live-proof] model=gpt-realtime-2.1 ghostBeforeCoach=true ghostChars=183 cards=3 protocolErrors=0
```

La preuve confirme deux réponses hors conversation corrélées, l'ordre visible ghost puis frame, trois cartes structurées et zéro erreur protocolaire. Aucun mot de passe administrateur ni reconstruction du package macOS n'a été nécessaire.
