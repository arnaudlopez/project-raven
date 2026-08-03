---
title: "Copilote de réunion temps réel"
subtitle: "Blueprint produit et technique"
version: "0.4"
date: "2026-08-02"
---

BLUEPRINT PRODUIT & TECHNIQUE

# Copilote de réunion temps réel

_Fork Project Raven macOS + OpenAI Realtime API, Shadow Agent audio-native, brief/RAG, enregistrement local et transcription finale différée_

| Statut | Blueprint consolidé après audit du fork - version 0.4 |
| --- | --- |
| Date | 2 août 2026 |
| Audience | Produit, technique, design, partenaires et décideurs |
| Décision proposée | Construire un copilote généraliste macOS, BYOK et OpenAI-only, avec Enregistrer et Mode Shadow réellement indépendants |

Vision

Un agent privé qui, lorsqu'il est activé, écoute la réunion en temps réel, adopte la position de l'utilisateur et affiche ce qu'il comprend, ce qu'il dirait et ce qu'il ferait, sans parler dans la réunion et sans imposer l'enregistrement.

## 1. Synthèse exécutive

Le produit proposé est un copilote de réunion macOS, privé, généraliste et contextuel. Il ne privilégie ni vente, ni entretien, ni réunion projet : le brief, l'IdentityProfile, l'agenda et les documents adaptent un même moteur à la situation. Il s'appuie sur Project Raven pour la capture audio native et l'overlay, puis ajoute une session vocale OpenAI Realtime qui écoute l'audio lorsqu'elle est explicitement activée. Le modèle `gpt-realtime-2.1` reçoit la réunion comme s'il devait lui-même répondre et avancer la conversation. Au lieu d'émettre sa voix, il produit des réponses texte hors bande, affichées à la personne dans un CoachBoard privé. L'enregistrement constitue un second mode opt-in indépendant. Lorsqu'il est actif, les pistes finalisées alimentent une transcription différée et les artefacts post-meeting.

> **Décision d'architecture recommandée**
>
> Construire le fork open source macOS de Raven à partir du commit `80181435fc5802467bca4346e3f3c5312b2727ed`, stabiliser son build OSS et conserver ses briques de capture et d'overlay. Remplacer son pipeline couplé capture/transcription par des `AudioFrame` horodatées et un `AudioRouter` à routes indépendantes. Pour la première version, utiliser exclusivement une session de conversation OpenAI Realtime BYOK avec `gpt-realtime-2.1`, sortie texte uniquement et réponses hors bande. Séparer ce pipeline du RecordingService local et de la transcription finale différée sur `gpt-transcribe`. Le Mode Shadow ne dépend pas d'un transcript live. Préparer une interface KnowledgeProvider pour brancher SuperMemory ultérieurement sans modifier la boucle Realtime.

### Résultat utilisateur

- Avant : cadrer l'objectif, l'agenda, l'identité opérationnelle de l'utilisateur et les documents utiles.

- Au démarrage : choisir séparément Enregistrer et Activer le Mode Shadow ; les deux sont désactivés par défaut.

- Pendant : voir plusieurs cartes actualisées - phrases à dire, réponses, questions, orientation et points de vigilance.

- Après, si Enregistrer était actif : disposer de l'audio, d'un transcript différé, d'un résumé, des décisions et des actions.

- Dans le temps : réutiliser l'historique des réunions via SuperMemory lorsque cette intégration sera activée.

### Principes non négociables

| Principe | Application | Bénéfice |
| --- | --- | --- |
| Double opt-in | Enregistrer et Mode Shadow sont deux contrôles distincts, visibles et révocables. | Consentement compréhensible et granulaire. |
| Audio-native OpenAI | Une session de conversation `gpt-realtime-2.1` reçoit l'audio sans exiger de transcript live. | Même perception audio que l'agent vocal qui répondrait réellement. |
| Découplage | Enregistrement local, Shadow Agent et transcription différée sont indépendants. | Une panne d'API ne fait jamais perdre un enregistrement. |
| Tableau vivant | Le coach ajoute, met à jour, priorise et retire plusieurs cartes simultanées. | Représentation fidèle d'une pensée en cours. |
| Généraliste contextualisé | Le moteur reste commun ; le brief, le profil, l'agenda et le RAG portent la spécialisation. | Adaptation à plusieurs usages sans multiplier les produits verticaux. |
| OpenAI-only | Le MVP utilise exclusivement les primitives OpenAI : Realtime, function calling et transcription de fichiers. | Compatibilité vérifiée sur la technologie réellement choisie, sans fallback masquant les erreurs. |

## 2. Périmètre et hypothèses

### Périmètre MVP

- Application desktop macOS uniquement pour le MVP.

- Réunions de vente, entretiens, réunions projet ou autres formats, sans vertical prioritaire codé dans le moteur.

- Réunions individuelles ou à faible nombre de participants, avec distinction fiable entre micro et audio système sur macOS.

- Brief manuel, IdentityProfile, agenda, documents de contexte et RAG local.

- Deux contrôles indépendants : Enregistrer et Activer le Mode Shadow.

- Shadow Agent audio-native avec sorties texte uniquement dans un CoachBoard privé.

- Plusieurs cartes simultanées : ce que je dirais, réponse, question, orientation, contexte, risque et prochaine étape.

- Aucune transcription live dans le MVP ; elle n'est pas requise par la boucle de coaching.

- Si Enregistrer est actif : pistes audio locales, transcription différée OpenAI sur `gpt-transcribe` et exports partageables.

### Hors périmètre initial

- Bot participant natif dans Teams, Zoom ou Google Meet.

- Distribution et support Windows ou Linux.

- Identification parfaite de plusieurs interlocuteurs distants à partir d'une seule piste système.

- Mode 100 % offline pour tous les modèles.

- Synchronisation multi-appareils et administration d'entreprise.

- Transcript live et dépendances Deepgram, AssemblyAI, Recall ou autres providers dans le chemin actif.

- Intégration SuperMemory en production, prévue comme extension ultérieure.

> **Décision API au 2 août 2026**
>
> Le MVP utilise l'OpenAI Realtime API en mode conversation avec `gpt-realtime-2.1`, et non une session de transcription. Les sorties du Shadow Agent sont textuelles et hors bande. La transcription post-meeting utilise `gpt-transcribe` sur les fichiers finalisés. Une éventuelle transcription live ultérieure utiliserait séparément `gpt-live-transcribe`, mais elle est exclue du MVP. Dans ce document, « ChatGPT Realtime » décrit l'expérience attendue, tandis que le nom technique exact est **OpenAI Realtime API**.

### Décisions consolidées après audit

- **Positionnement** : un moteur généraliste adaptable par le contexte, sans cas d'usage prioritaire imposé.
- **Plateforme** : macOS uniquement jusqu'à validation du MVP ; le code Windows de Raven n'est ni supprimé ni considéré comme supporté.
- **Distribution** : BYOK. Le WebSocket Realtime est ouvert depuis le processus principal Electron avec la clé OpenAI de l'utilisateur.
- **Providers** : OpenAI exclusivement dans les nouveaux parcours. Les providers Raven existants ne servent pas de fallback.
- **Validation** : le spike et les tests d'intégration critiques utilisent la vraie OpenAI Realtime API, en plus des tests locaux déterministes.
- **Contrôles** : l'ancien bouton Raven « Recording » ne conserve pas sa sémantique ; il est remplacé par Enregistrer et Mode Shadow.

## 3. Parcours utilisateur

| Moment | Action utilisateur | Comportement système | Artefact |
| --- | --- | --- | --- |
| Préparation | Créer la réunion, le brief et son profil. | Indexe les documents, initialise l'agenda et la position de l'utilisateur. | Brief versionné + contexte RAG. |
| Choix | Activer Enregistrer et/ou Mode Shadow. | Affiche deux consentements et deux indicateurs indépendants. | ConsentEvent horodaté. |
| Démarrage | Commencer la réunion. | Route l'audio uniquement vers les pipelines explicitement activés. | Session locale et/ou ShadowSession. |
| Réunion | Conduire la discussion normalement. | Maintient le contexte audio, l'état de réunion et les cartes du coach. | MeetingState + CoachFrames. |
| CoachBoard | Lire, épingler, ignorer ou demander une analyse. | Ajoute, actualise, retire et priorise plusieurs cartes. | CoachCard + feedback. |
| Fin | Arrêter chaque mode ou terminer la réunion. | Ferme le Shadow Agent ; finalise l'audio si Enregistrer était actif. | Audio conditionnel + journal. |
| Suivi | Exporter ou partager. | Transcrit l'audio final puis produit résumé, décisions et actions. | Pack post-meeting conditionnel. |

## 4. Architecture cible

```mermaid
flowchart LR
    Brief["Brief, identité & RAG"] --> Prompt["Prompt Realtime stable"]
    Capture["Capture Raven macOS : micro + système"] --> Frames["AudioFrame PCM 16 kHz horodatée"]
    Frames --> Router["AudioRouter"]
    Router -->|"Opt-in Mode Shadow"| Resample["Mix chronologique & resampling 24 kHz"]
    Resample --> Session["OpenAI Realtime Session"]
    Prompt --> Session
    Session --> VAD["VAD : tour audio validé"]
    VAD --> Orchestrator["Shadow Orchestrator"]
    Orchestrator --> Fast["Réponse OOB ghost_reply"]
    Orchestrator --> Frame["Réponse OOB coach_frame"]
    Fast -->|"text deltas"| Board["CoachBoard privé"]
    Frame -->|"function arguments"| Board
    Router -->|"Opt-in Enregistrer"| Recording["RecordingService local : pistes sources"]
    Recording --> FinalAudio["Audio final"]
    FinalAudio --> Transcript["OpenAI transcription fichier"]
    Transcript --> Post["PostMeetingProcessor"]
    Post --> Artifacts["Artefacts & mémoire"]
```

Figure 1 - Architecture logique et séparation des responsabilités

### Composants réutilisés de Raven

- Capture native micro et audio système sur macOS, avec AEC GStreamer/WebRTC.

- Gestion de session Electron, overlay et communications IPC.

- Stockage chiffré de la clé OpenAI via Electron `safeStorage`, à durcir en mode fail-closed lorsque le coffre macOS est indisponible.

- Provider OpenAI existant uniquement comme référence pour la configuration et les erreurs. Il utilise Chat Completions et n'est pas un client Realtime réutilisable tel quel.

- RAG local, embeddings MiniLM et stockage SQLite.

- Sessions, historique des réponses IA et composants de transcript réutilisables pour les artefacts différés.

### Écarts constatés dans Raven

| Surface Raven actuelle | Écart avec la cible | Correction exigée |
| --- | --- | --- |
| `AudioManager.isRecording` | Couple capture, transcription et état UI ; n'écrit aucun fichier audio. | Extraire un cycle de capture partagé et deux routes Enregistrer/Shadow indépendantes. |
| Callback audio `(buffer, source)` | Perd les timestamps natifs, notamment sur Windows, et ne décrit pas le format. | Introduire `AudioFrame { source, capturedAtMonotonicMs, sequence, format, sampleRate, channels, data }`. |
| PCM Raven | Mono `pcm_s16le` à 16 kHz. | Conserver ce format pour les pistes sources et resampler explicitement la route Realtime à 24 kHz. |
| Bouton « Recording » | Démarre capture et transcription Deepgram sans enregistrement local. | Supprimer cette sémantique et afficher deux contrôles avec effets et consentements distincts. |
| Build OSS | Échoue sur un import dynamique vers `../pro/main/deepLink`. | Rendre les frontières Pro optionnelles au bundling et obtenir un package macOS reproductible. |
| Dépendances | Audit initial : 17 alertes dont 1 critique. | Mise à jour non forcée du lockfile ; conserver zéro vulnérabilité critique et traiter séparément `sharp`. |
| CI | Tests Node 22 sous Ubuntu seulement. | Ajouter build/package macOS, lint et smoke tests Realtime live séparés. |

### Nouveaux composants

| Composant | Responsabilité | Entrées | Sorties |
| --- | --- | --- | --- |
| AudioCaptureService + AudioFrame | Possède l'unique cycle de capture et préserve source, ordre, temps et format. | Audio natif Raven | `AudioFrame` 16 kHz mono |
| ConsentState + AudioRouter | Applique séparément les choix Enregistrer et Mode Shadow ; démarre la capture si au moins une route est active. | Contrôles UI + AudioFrame | Routes actives + journal |
| RealtimeAudioAdapter | Réordonne, mélange et resample le PCM 16 kHz vers le PCM 24 kHz attendu par la session. | AudioFrame micro/système | Chunks Realtime chronologiques |
| RecordingService | Écriture locale crash-safe des pistes et du mix. | PCM micro/système | AudioAsset + manifest |
| BriefService | Valide et versionne le cadrage de réunion. | Formulaire + agenda | MeetingBrief |
| KnowledgeProvider | Recherche de contexte avec provider local puis SuperMemory. | Requête + filtres | KnowledgeChunk[] |
| MeetingStateStore | État compact : sujet, positions, agenda, décisions et questions. | Audio events + brief | MeetingState |
| OpenAIRealtimeClient | Maintient la connexion Realtime GA vers `gpt-realtime-2.1` et traite les événements client/serveur. | PCM + configuration | Événements Realtime |
| ShadowOrchestrator | Attend un tour audio validé, lance et annule les réponses hors bande, associe chaque résultat au bon tour. | Événements Realtime + état | GhostReply + CoachFrame |
| CoachBoardStore | Réconcilie plusieurs cartes par identifiant, priorité et durée de vie. | CoachFrame | CoachCard[] |
| OpenAIFileTranscription | Transcrit les fichiers finalisés après la réunion avec `gpt-transcribe`. | AudioAsset[] | FinalTranscript |
| PostMeetingProcessor | Génère le pack final lorsque des pistes enregistrées existent. | Audio + transcript final | Résumé + exports |

## 5. Brief, RAG et mémoire

### Schéma du brief

| Bloc | Champs principaux | Usage par le Shadow Agent |
| --- | --- | --- |
| Objectif | But principal, résultat minimal, définition de succès. | Évalue chaque intervention depuis ce résultat attendu. |
| IdentityProfile | Rôle, autorité, intérêts, contraintes, ton et engagements interdits. | Adopte explicitement la position de l'utilisateur. |
| Agenda | Points ordonnés, durée, décision attendue, statut. | Suit la progression et propose les transitions. |
| Participants | Nom, rôle, relation, sujets et contraintes. | Adapte les réponses, questions et formulations. |
| Questions | À poser, souhaitables, interdites ou sensibles. | Maintient plusieurs pistes de questionnement. |
| Contexte | Documents, notes, réunions précédentes, vocabulaire. | RAG ciblé et réponses métier sourcées. |
| Politique d'affichage | Types de cartes, densité, priorité, style et rétention. | Cadre le CoachBoard sans réduire l'agent à des alertes. |

### Contrat KnowledgeProvider

Le RAG ne doit pas être codé directement dans le coach. Une interface unique permet de combiner le corpus local de Raven avec SuperMemory plus tard, tout en conservant la priorité du brief explicite.

```text
interface KnowledgeProvider {
  search(query, filters?): Promise<KnowledgeChunk[]>;
  ingest?(documents): Promise<void>;
}

LocalRagProvider      // MVP
SuperMemoryProvider   // phase ultérieure
CompositeProvider     // fusion, scoring et déduplication
```

### Règles de récupération

1. Construire la requête à partir de l'interprétation audio courante, de l'agenda et des questions ouvertes.
2. Filtrer par réunion, projet, compte, participant et fraîcheur lorsque les métadonnées existent.
3. Limiter le nombre de fragments et inclure la provenance dans le contexte du coach.
4. Ne jamais laisser un souvenir récupéré contredire le brief explicite sans signaler le conflit.
5. Après le meeting, n'ingérer que les faits consolidés : décisions, actions, résumés validés et liens vers les sources.

## 6. Audio, consentements, enregistrement et transcription

### Combinaisons de modes

| Enregistrer | Mode Shadow | Pendant | Après |
| --- | --- | --- | --- |
| Non | Non | Capture native inactive, aucun fichier et aucun appel Realtime. | Aucun audio ni transcript. |
| Oui | Non | Écriture locale des pistes uniquement. | Audio final, transcription différée et pack. |
| Non | Oui | Audio éphémère vers le Shadow Agent et CoachBoard. | Aucun audio final ; journal selon rétention choisie. |
| Oui | Oui | Enregistrement local et Shadow Agent fonctionnent en parallèle depuis la même capture. | Audio final, transcript différé, pack et éventuel journal Shadow. |

### Remplacement du bouton Raven existant

Le bouton « Recording » de Raven ne répond pas au contrat produit : il démarre la capture et une transcription Deepgram, mais ne persiste aucun audio. Il ne doit donc pas être renommé mécaniquement ni réutilisé comme contrôle unique.

- **Enregistrer** active uniquement la route locale du RecordingService pendant la réunion. Il ne démarre ni Realtime ni transcription live.
- **Mode Shadow** active uniquement la route audio éphémère vers OpenAI Realtime. Il ne crée aucun fichier audio.
- Lorsque les deux sont actifs, un seul cycle de capture alimente les deux routes sans les coupler.
- Lorsque la dernière route est arrêtée, la capture native s'arrête.
- La transcription différée n'est déclenchée qu'après finalisation des pistes autorisées par Enregistrer.
- Les anciens états `isRecording` et `audio:start-recording` doivent être migrés vers des commandes et états non ambigus, sans conserver de dépendance implicite à Deepgram.

### Démarrage et arrêt indépendants

```text
START MEETING
1. Créer MeetingSession + ConsentState
2. Si Enregistrer ou Mode Shadow est actif : démarrer l'unique AudioCaptureService
3. Émettre des AudioFrame 16 kHz horodatées vers l'AudioRouter
4. Si Enregistrer : ouvrir manifest et pistes locales
5. Si Mode Shadow : ouvrir ShadowAgentSession et RealtimeAudioAdapter 24 kHz

STOP MODE SHADOW : fermer Realtime, cesser immédiatement l'envoi audio, figer ou supprimer le CoachBoard
STOP ENREGISTREMENT : finaliser les pistes, puis lancer la transcription différée autorisée
END MEETING : arrêter les modes actifs et publier les artefacts autorisés
```

### Contrat audio et resampling

Raven émet actuellement du PCM signé 16 bits little-endian, mono, à 16 kHz. La configuration Realtime retenue utilise du PCM à 24 kHz. Le changement de fréquence doit être explicite et testable ; envoyer un buffer 16 kHz déclaré comme 24 kHz modifierait la durée, la hauteur et le VAD.

```text
AudioFrame {
  source: mic | system
  capturedAtMonotonicMs
  sequence
  format: pcm_s16le
  sampleRate: 16000
  channels: 1
  data
}
```

- Les pistes enregistrées conservent les frames sources et leurs timestamps.
- La route Shadow ordonne les frames, gère `micro`, `system` et `overlap`, produit un mix chronologique, puis resample à 24 kHz.
- Les tests vérifient la conservation de durée, l'absence de dérive et le comportement en cas de chunks retardés ou superposés.

### Stratégie d'enregistrement

- Aucun fichier audio n'est créé tant que l'utilisateur n'a pas activé Enregistrer.

- Piste micro séparée, piste audio système séparée et mix final pour lecture simple.

- Écriture progressive par chunks avec manifest et index temporel.

- Format de travail non destructif ; export M4A/AAC ou Opus, avec WAV/FLAC optionnel.

- Reprise après crash : scanner les manifests incomplets et finaliser les fichiers récupérables.

- Le RecordingService reste indépendant du réseau, du Shadow Agent et de toute transcription.

### Transcription différée OpenAI par défaut

Dans ce blueprint, « offline » signifie **différé après le meeting**, et non « sans connexion réseau ». La transcription démarre sur les fichiers audio finalisés et utilise `gpt-transcribe`, modèle de départ recommandé pour la transcription de fichiers. Les pistes micro et système sont transcrites séparément puis réconciliées par timestamps ; le mix reste destiné à l'écoute et au repli. Cette stratégie permet de retraiter et corriger sans bloquer le Shadow Agent. Un modèle local ou un autre fournisseur n'entre pas dans le périmètre de cette première phase.

| Dimension | Live hors MVP | Différé par défaut |
| --- | --- | --- |
| Dépendance du coach | Aucune : le Shadow Agent écoute l'audio natif. | Aucune pendant la réunion. |
| Déclenchement | Aucun dans le MVP. Une phase ultérieure utiliserait `gpt-live-transcribe`. | Après finalisation si Enregistrer était actif. |
| Entrée | Flux audio continu dans une session séparée. | Pistes complètes micro et système ; mix de repli. |
| Sortie | Interims et segments finals. | Transcript réconcilié, ponctué et horodaté. |
| Usage | Accessibilité ou diagnostics futurs. | Résumé, décisions, actions, recherche et partage. |

## 7. Shadow Agent temps réel

### Choix OpenAI exact

Le Shadow Agent utilise une **session de conversation OpenAI Realtime**, car le modèle doit se comporter comme l'agent vocal qui répondrait réellement à la réunion. Il n'utilise pas une session Realtime Transcription : celle-ci sait produire du texte à partir de l'audio, mais n'est pas la boucle cognitive recherchée.

Configuration MVP :

| Élément | Choix |
| --- | --- |
| API | OpenAI Realtime API GA, endpoint `/v1/realtime` |
| Modèle | `gpt-realtime-2.1` |
| Entrée | Audio PCM chronologique provenant du micro et de l'audio système |
| Sortie | Texte uniquement ; aucune piste audio du modèle n'est jouée |
| Découpage des tours | `semantic_vad` avec `eagerness: "high"`, à valider sur de vraies réunions |
| Génération automatique | Désactivée avec `create_response: false` |
| Réponses du coach | `response.create` hors bande avec `conversation: "none"` |
| Raisonnement | `low` par défaut pour privilégier la latence ; `medium` uniquement pour une analyse manuelle approfondie |
| Structure multi-cartes | Function calling vers l'outil interne `publish_coach_frame` |

Le terme « ChatGPT Realtime » décrit l'expérience visée. Dans l'implémentation et les tickets techniques, employer les noms exacts **OpenAI Realtime API** et **`gpt-realtime-2.1`**.

### Transport recommandé

Le MVP adopte définitivement le mode BYOK. Un WebSocket Realtime est ouvert depuis le processus principal Electron, jamais depuis le renderer. La clé OpenAI de l'utilisateur est chiffrée avec Electron `safeStorage`, adossé au trousseau macOS ; si ce coffre est indisponible, l'application refuse de persister la clé en clair. Aucun backend de clés gérées, identifiant éphémère ou transport WebRTC n'est requis dans le MVP.

Le provider OpenAI existant de Raven utilise Chat Completions. Il ne doit pas être présenté comme une compatibilité Realtime : `OpenAIRealtimeClient` est un nouveau composant, avec son propre cycle WebSocket, ses schémas d'événements et ses métriques.

### Configuration initiale de session

```json
{
  "type": "session.update",
  "session": {
    "type": "realtime",
    "model": "gpt-realtime-2.1",
    "output_modalities": ["text"],
    "reasoning": { "effort": "low" },
    "audio": {
      "input": {
        "format": { "type": "audio/pcm", "rate": 24000 },
        "turn_detection": {
          "type": "semantic_vad",
          "eagerness": "high",
          "create_response": false,
          "interrupt_response": false
        }
      }
    },
    "instructions": "<prompt stable + brief + IdentityProfile>"
  }
}
```

`create_response` doit rester à `false`. Sinon, le VAD déclencherait une réponse normale ajoutée à la conversation par défaut. Or une suggestion du Shadow Agent n'a pas été prononcée dans la vraie réunion et ne doit jamais devenir un faux tour de dialogue dans le contexte.

### Validation contre la vraie API

La compatibilité ne peut pas être déclarée à partir de mocks uniquement. Un smoke test opt-in, par exemple `npm run test:realtime:live`, utilise une vraie clé OpenAI et une fixture PCM connue pour vérifier :

1. l'ouverture du WebSocket sur `gpt-realtime-2.1` ;
2. l'acceptation du `session.update` texte-only et du PCM 24 kHz ;
3. la séquence `speech_started`, `speech_stopped`, `committed` et `conversation.item.done` ;
4. une réponse OOB `conversation: "none"` avec premiers deltas texte ;
5. le function calling, la corrélation par metadata et `response.cancel` ;
6. l'absence de sortie audio et de suggestion ajoutée à la conversation par défaut ;
7. les latences, rate limits et usages renvoyés par `response.done`.

La clé du test provient du coffre applicatif ou d'une variable d'environnement locale non versionnée. Le test live reste séparé de la suite déterministe et n'enregistre jamais la clé, le contenu audio sensible ni les réponses brutes au-delà de la rétention de diagnostic choisie.

### Boucle événementielle réelle

1. L'AudioRouter envoie les chunks PCM en continu avec `input_audio_buffer.append`.
2. OpenAI signale le début et la fin d'une prise de parole avec `input_audio_buffer.speech_started` et `input_audio_buffer.speech_stopped`.
3. Le VAD valide le tour ; OpenAI émet `input_audio_buffer.committed`, puis crée l'item audio correspondant dans la conversation de session.
4. L'orchestrateur attend `conversation.item.done` afin d'être certain que le nouveau tour est disponible dans le contexte.
5. Il annule les réponses devenues obsolètes avec `response.cancel`, puis lance deux `response.create` hors bande associés au même `turn_id`.
6. La lane `ghost_reply` streame immédiatement une formulation que l'utilisateur pourrait dire, via `response.output_text.delta`.
7. En parallèle, la lane `coach_frame` appelle `publish_coach_frame` ; les arguments sont reçus avec `response.function_call_arguments.delta`, puis validés à la fin de la réponse.
8. Le CoachBoard réconcilie les cartes. Les deux réponses restent hors de la conversation Realtime grâce à `conversation: "none"`.
9. Si une nouvelle prise de parole commence avant la fin des générations, l'orchestrateur annule les réponses périmées et ignore tout événement dont le `turn_id` ou la génération n'est plus courant.

### Deux lanes de réponse hors bande

Une seule réponse structurée serait plus simple, mais retarderait l'affichage jusqu'à la production d'une frame complète. L'API autorisant plusieurs réponses hors bande simultanées, la cible MVP utilise deux lanes complémentaires. Le spike commence néanmoins avec `ghost_reply` seule afin de mesurer la latence, le coût et les rate limits réels ; `coach_frame` est ajoutée après validation de ce chemin.

| Lane | Objectif | Affichage | Configuration |
| --- | --- | --- | --- |
| `ghost_reply` | Donner le plus vite possible ce que l'agent dirait à la place de l'utilisateur. | Le texte apparaît token par token dans la carte principale. | Texte, `reasoning: low`, sortie très courte. |
| `coach_frame` | Mettre à jour l'ensemble de la situation : questions, orientation, risques, contexte et prochaine étape. | Les cartes sont réconciliées dès que leurs arguments sont valides. | Function calling forcé vers `publish_coach_frame`. |

Exemple de lane rapide :

```json
{
  "type": "response.create",
  "response": {
    "conversation": "none",
    "metadata": {
      "lane": "ghost_reply",
      "turn_id": "turn_042",
      "generation": "17"
    },
    "output_modalities": ["text"],
    "reasoning": { "effort": "low" },
    "max_output_tokens": 160,
    "instructions": "Réponds à la place de l'utilisateur. Donne uniquement la formulation prononçable maintenant, à la première personne, sans commentaire méta."
  }
}
```

Pour `coach_frame`, la réponse expose uniquement l'outil `publish_coach_frame` et utilise `tool_choice: "required"`. Le function calling est préféré à un JSON libre : la fiche officielle du modèle annonce le function calling, mais pas les Structured Outputs.

### Ce que « quasiment en temps réel » signifie

L'audio est transmis en continu, mais l'inférence exploitable se déclenche sur un **tour audio validé**. Le modèle ne peut pas répondre à partir d'un fragment encore présent dans le buffer non validé. Par conséquent :

- une question entraîne la lane rapide dès que le tour qui contient cette question est validé par le VAD ;
- les premiers mots de la suggestion sont affichés dès les événements `response.output_text.delta`, sans attendre `response.done` ;
- une courte pause ou une frontière sémantique peut produire un nouveau tour et donc une nouvelle réaction ;
- pendant une prise de parole longue sans pause ni frontière détectée, le CoachBoard conserve ses cartes actuelles jusqu'au prochain commit audio ;
- il n'existe pas de heartbeat natif permettant au modèle de relire toutes les trois à cinq secondes l'audio non validé.

Le découpage forcé de l'audio toutes les trois à cinq secondes n'est donc **pas** retenu pour le MVP : il fabriquerait des tours artificiels, pourrait couper une phrase et dégrader la cohérence. Il pourra être évalué séparément avec VAD désactivé et `input_audio_buffer.commit` manuel, sans être présenté comme le fonctionnement normal de Realtime.

### Budget de latence produit

Les valeurs suivantes sont des objectifs internes à mesurer sur les réseaux et machines cibles, pas des garanties de service OpenAI.

| Mesure | Cible initiale |
| --- | --- |
| Capture locale → envoi du chunk | p95 inférieur à 100 ms |
| `conversation.item.done` → premier delta `ghost_reply` | p50 inférieur à 700 ms ; p95 inférieur à 1,5 s |
| Fin du tour → première formulation réellement lisible | p50 inférieur à 1,2 s ; p95 inférieur à 2,5 s |
| Fin du tour → frame multi-cartes complète | p50 inférieur à 2 s ; p95 inférieur à 4 s |

Si ces objectifs ne sont pas atteints, réduire d'abord la taille du prompt dynamique, `max_output_tokens` et la quantité de RAG, puis comparer `semantic_vad` à `server_vad`. Augmenter le raisonnement ne doit jamais être la première réponse à un problème de qualité en mode live.

### Contexte, brief et RAG dans Realtime

- Le rôle, la position de l'utilisateur, l'objectif et les règles du Shadow Agent forment un préfixe stable dans les instructions de session.
- Le brief et l'IdentityProfile sont injectés à l'ouverture de la session et mis à jour seulement lorsqu'ils changent réellement.
- L'état du CoachBoard et les fragments RAG utiles sont ajoutés aux instructions propres à chaque réponse hors bande, après un préfixe stable afin de favoriser le prompt caching.
- Le contexte RAG doit rester court. Une recherche lente ne bloque pas la lane `ghost_reply` ; elle peut enrichir seulement `coach_frame` ou la frame suivante.
- Les cartes fantômes ne sont jamais ajoutées à la conversation par défaut. Cette conversation doit représenter uniquement ce que la session a réellement entendu.

### Rôles des interlocuteurs

OpenAI Realtime reçoit un flux audio chronologique ; l'API ne fournit pas à elle seule une garantie de diarisation « moi » contre « les autres ». Raven expose déjà les sources micro et système séparément ; le nouvel AudioRouter préserve cette distinction et le RecordingService en fait des pistes lorsque Enregistrer est actif. Pour chaque tour, l'AudioRouter calcule une source probable (`micro`, `system` ou `overlap`) et l'orchestrateur l'ajoute aux instructions de la réponse hors bande. En cas de chevauchement ou de doute, le modèle doit rester neutre et la carte est marquée comme incertaine. Le MVP ne doit pas promettre une identification parfaite des participants distants.

### Sessions longues et contexte

Une session Realtime est limitée à 60 minutes. L'application prépare donc une rotation avant 55 minutes : elle construit un `MeetingStateSnapshot`, ouvre une nouvelle session, réinjecte le prompt stable, le brief, l'état compact et les derniers tours utiles, puis bascule le flux audio. Pour éviter une troncature silencieuse du contexte, l'application surveille également la consommation de tokens et conserve les décisions, engagements, questions ouvertes et positions dans un état compact indépendant de l'historique brut.

### Types de cartes du CoachBoard

| Type | Intention | Exemple | Comportement UI |
| --- | --- | --- | --- |
| SAY_NOW | Formuler ce que l'utilisateur pourrait dire. | Nous pouvons sécuriser la première phase en deux semaines. | Carte courte et actionnable. |
| ANSWER | Préparer une réponse à la question ou objection. | Réponse proposée avec faits et réserves. | Développable ou copiable. |
| ASK | Maintenir une ou plusieurs questions. | Le délai ou le budget est-il prioritaire ? | Plusieurs cartes autorisées. |
| STEER | Conclure, couper ou changer de sujet. | Clore ce point et passer à la démonstration. | Priorité si agenda bloqué. |
| WATCH | Signaler contradiction, risque ou engagement. | Ne pas confirmer ce délai sans validation. | Persiste jusqu'à résolution. |
| CONTEXT | Remonter un fait du brief ou du RAG. | Le contrat prévoit un préavis de trente jours. | Afficher la provenance. |
| NEXT | Proposer la meilleure suite. | Obtenir l'accord puis attribuer l'action. | Évolue avec le contexte. |

### Contrat de l'outil `publish_coach_frame`

```text
publish_coach_frame({
  turn_id, generation, summary, current_topic, agenda_status,
  cards: [{ id, type, text, priority, confidence,
            evidence, status, expires_at }]
})
```

### Politique de mise à jour

- Identifiants stables pour mettre à jour une carte au lieu de la répéter.

- Plusieurs cartes simultanées et de types différents sont autorisées.

- Une carte peut être ajoutée, révisée, résolue, retirée ou expirée.

- Priorité, fraîcheur et espace disponible déterminent l'ordre, pas l'existence de la pensée.

- Une demande manuelle lance une réponse hors bande prioritaire, peut utiliser `reasoning: medium` et annule une analyse obsolète de la même lane.

- L'interface affiche ce que l'agent répondrait, demanderait ou ferait ainsi que ses conclusions opérationnelles ; elle n'affiche pas une chaîne de pensée interne brute.

- Le feedback porte sur l'utilité, le timing, l'exactitude et la formulation de chaque carte.

## 8. État et modèle de données

| Entité | Champs essentiels | Rôle |
| --- | --- | --- |
| MeetingSession | id, status, recording_enabled, shadow_enabled | Racine et modes actifs. |
| ConsentEvent | mode, enabled, timestamp, disclosure_version | Preuve des choix utilisateur. |
| MeetingBrief | objective, outcomes, participants, identity_profile, version | Cadrage et position utilisateur. |
| AgendaItem | order, title, time_budget, expected_decision, status | Progression et dérive. |
| AudioFrame | source, captured_at_monotonic_ms, sequence, format, sample_rate, channels, data | Unité éphémère de capture et de routage ; non persistée par défaut. |
| AudioAsset | track, path, codec, duration, checksum, consent_event_id | Créé uniquement si Enregistrer est actif. |
| ShadowSession | model, session_id, transport, vad_config, started_at, rotate_at, ended_at | Session OpenAI Realtime et rotation avant 60 minutes. |
| RealtimeTurn | item_id, source_hint, started_at, committed_at, status | Tour audio réellement validé par l'API. |
| ShadowResponse | response_id, turn_id, generation, lane, status, first_delta_at | Corrélation, latence et annulation des réponses hors bande. |
| MeetingStateSnapshot | topic, agenda, positions, decisions, questions, version | Contexte compact du Shadow Agent. |
| CoachFrame | turn_id, generation, summary, topic, agenda_status, created_at | Actualisation cohérente du tableau. |
| CoachCard | id, type, text, priority, evidence, status, expires_at | Élément vivant et traçable. |
| FinalTranscript | openai_model=`gpt-transcribe`, path, timestamps, speakers, created_at | Transcript OpenAI différé issu des pistes finales. |
| MeetingArtifact | kind, path, mime, created_at, version | Exports et livrables. |
| KnowledgeLink | provider, external_id, scope, synced_at | Pont futur vers SuperMemory. |

### Pack de fin de meeting

```text
meeting/
  meeting.json + consents.json
  audio/{microphone,system,mixed}.m4a   # si Enregistrer
  transcript/final.{json,md}            # différé
  shadow/frames.jsonl                   # si rétention autorisée
  summary.md + actions.json
```

## 9. Résilience, sécurité et confidentialité

| Risque | Prévention | Comportement de repli | Signal utilisateur |
| --- | --- | --- | --- |
| Perte réseau | Buffers bornés et timeouts. | L'enregistrement continue s'il est actif ; Shadow suspendu. | Badge Shadow hors ligne. |
| Enregistrement désactivé | État explicite et rappel à la fin. | Aucune transcription finale possible. | Badge Non enregistré. |
| Realtime lent | Deux lanes courtes, métriques par événement, annulation par `response_id`. | Conserver les cartes précédentes et ignorer les générations obsolètes. | Aucun blocage de l'UI. |
| VAD trop lent ou trop agressif | Tests `semantic_vad`/`server_vad` sur corpus réel. | Ajuster l'eagerness ou le silence sans découpage périodique arbitraire. | Indicateur de latence interne. |
| Confusion des rôles | Source probable micro/système calculée localement et passée dans les instructions. | Rester neutre en cas d'overlap. | Carte marquée incertaine. |
| Session proche de 60 min | Rotation préparée avant 55 min avec snapshot compact. | Nouvelle session et reprise contrôlée. | Aucun changement visible attendu. |
| Crash application | Chunks, manifest et fsync. | Récupération au prochain lancement. | Session récupérée. |
| Prompt injection | Audio et contenus RAG traités comme données, outils limités. | Rejeter les appels invalides. | Journal d'incident interne. |
| Données sensibles | Deux consentements, chiffrement et rétention explicite. | Couper séparément Enregistrer ou Shadow. | Deux indicateurs visibles. |
| Coffre macOS indisponible | Vérification `safeStorage` avant sauvegarde BYOK. | Refuser la persistance et demander une clé de session non stockée. | Erreur explicite, jamais de fallback en clair. |
| Régression de dépendances | Audit du lockfile et mises à jour non forcées vérifiées. | Bloquer le packaging sur toute vulnérabilité critique. | Rapport de sécurité CI. |

### Exigences de confidentialité

- Deux contrôles et deux indicateurs distincts : Enregistrer et Mode Shadow.

- Les deux modes sont désactivés par défaut et peuvent être arrêtés indépendamment.

- Expliquer clairement que le Mode Shadow transmet de l'audio à l'OpenAI Realtime API.

- Consentement conforme aux règles applicables avant tout enregistrement persistant.

- Aucun AudioAsset ni transcript final n'est créé lorsque Enregistrer est resté désactivé.

- Clé OpenAI stockée hors renderer, protégée par `safeStorage`/Trousseau macOS et jamais renvoyée par une API IPC générique.

- Aucune clé Deepgram, Anthropic, AssemblyAI ou Recall n'est requise par les parcours MVP.

- Configuration claire de rétention, suppression et export des CoachFrames et artefacts.

- Journal des sessions OpenAI ayant reçu de l'audio, du texte ou des documents, selon la politique choisie.

- Possibilité de désactiver captures d'écran, RAG externe et ingestion mémoire.

## 10. Plan de réalisation

| Lot | Objectif | Livrables | Critère de sortie |
| --- | --- | --- | --- |
| WP0 - Fondation macOS | Rendre le fork OSS reproductible et sûr. | Frontière OSS/Pro, Node 22, lint, dépendances, CI et package macOS. | Build/package macOS démarrable et audit critique à zéro. |
| WP1 - AudioCore & consent | Découpler la capture des consommateurs et remplacer le bouton Raven. | AudioCaptureService, AudioFrame horodatée, AudioRouter, ConsentState, deux contrôles UI. | Les quatre combinaisons de modes ont les bons effets fichier/réseau. |
| WP2 - Spike OpenAI Realtime live | Prouver la compatibilité réelle et la latence de la lane rapide. | Resampling 24 kHz, WebSocket BYOK, `gpt-realtime-2.1`, VAD, `ghost_reply` OOB, test live et métriques. | Réponse texte réelle streamée sans sortie audio ni pollution de conversation. |
| WP3 - RecordingService | Ajouter le véritable enregistrement local indépendant. | Pistes micro/système, mix, manifest, fsync, récupération et suppression. | Audio récupérable malgré panne réseau ou Shadow. |
| WP4 - Brief & RAG | Cadrer l'adaptation généraliste de l'agent. | IdentityProfile, agenda, UI, LocalRagProvider et scénarios multi-usages. | Le même moteur adopte correctement plusieurs contextes sans logique verticale. |
| WP5 - CoachBoard | Afficher plusieurs réponses et pensées actualisables. | Lane `coach_frame`, function calling, cartes, réconciliation et feedback. | Réponse principale immédiate puis frame complète démontrées sur API réelle. |
| WP6 - Post-meeting OpenAI | Produire un pack final depuis l'audio enregistré. | `gpt-transcribe`, réconciliation des pistes, résumé, actions et exports. | Pack créé uniquement si Enregistrer était actif. |
| WP7 - SuperMemory | Créer la continuité inter-réunions. | Provider search/ingest, scopes, consentement et sync. | Rappel utile sans fuite entre espaces. |

## 11. Critères d'acceptation du MVP

| ID | Critère | Vérification |
| --- | --- | --- |
| AC-01 | Enregistrer et Mode Shadow sont désactivés par défaut. | Test d'état initial et redémarrage application. |
| AC-02 | Les deux modes peuvent être activés et arrêtés indépendamment. | Matrice des quatre combinaisons. |
| AC-03 | Le Shadow Agent fonctionne sans transcription live. | Session de conversation `gpt-realtime-2.1` sans session Transcription. |
| AC-04 | Le CoachBoard peut afficher plusieurs cartes simultanées. | Frame contenant SAY_NOW, ASK et WATCH via `publish_coach_frame`. |
| AC-05 | Une carte existante peut être mise à jour ou retirée. | Test d'identifiant stable et expiration. |
| AC-06 | Le Shadow Agent n'émet aucune sortie audio. | `output_modalities: ["text"]` et absence de lecture distante. |
| AC-07 | Le brief et l'IdentityProfile modifient les formulations. | Scénarios contrôlés avec deux profils. |
| AC-08 | La source micro ou système influence la position du coach. | Jeu audio avec rôles inversés. |
| AC-09 | Enregistrer écrit progressivement en local indépendamment de tout appel réseau. | Instrumentation et panne réseau au démarrage. |
| AC-10 | Une panne du Shadow Agent n'interrompt pas l'enregistrement. | Chaos test OpenAI et lecture de l'audio final. |
| AC-11 | Si Enregistrer est actif, l'audio final déclenche la transcription différée. | Audit du job post-meeting et du transcript final. |
| AC-12 | Si Enregistrer est inactif, aucun audio ni transcript final n'est créé. | Audit fichiers et base après réunion Shadow-only. |
| AC-13 | Un arrêt du Mode Shadow coupe immédiatement l'envoi audio. | Inspection réseau et événement de consentement. |
| AC-14 | Les données d'une réunion peuvent être supprimées complètement. | Audit fichiers, DB et futurs liens mémoire. |
| AC-15 | Une suggestion fantôme n'entre jamais dans la conversation entendue par Realtime. | Toutes les générations coach utilisent `conversation: "none"`. |
| AC-16 | La formulation principale commence à s'afficher avant la frame complète. | Observation de `response.output_text.delta` puis du function call. |
| AC-17 | Un nouveau tour annule ou invalide les générations obsolètes. | Test `response.cancel`, `turn_id` et compteur `generation`. |
| AC-18 | Aucun heartbeat ne prétend analyser de l'audio non validé. | Test d'un monologue sans pause puis d'un tour validé. |
| AC-19 | Une réunion de plus de 60 minutes survit à la rotation de session. | Test accéléré avec snapshot et reconnexion. |
| AC-20 | Les budgets de latence sont mesurés par événement Realtime. | Dashboard de `committed`, `item.done`, premier delta et `response.done`. |
| AC-21 | L'ancien bouton Raven ne déclenche plus capture + Deepgram sous le nom Recording. | Audit IPC/UI et absence de connexion Deepgram. |
| AC-22 | Chaque AudioFrame conserve source, séquence, timestamp monotone et format 16 kHz mono. | Tests d'ordre, overlap et chunks retardés. |
| AC-23 | La route Shadow resample réellement de 16 à 24 kHz sans dérive de durée. | Fixture PCM et comparaison de durée/échantillons. |
| AC-24 | Un test opt-in passe contre la vraie OpenAI Realtime API. | `test:realtime:live` avec fixture non sensible et clé non versionnée. |
| AC-25 | Le fork produit un package macOS démarrable sous Node 22. | Job macOS de build/package et smoke launch. |
| AC-26 | L'audit de dépendances ne contient aucune vulnérabilité critique. | `npm audit --audit-level=critical`. |
| AC-27 | Aucun provider alternatif ne masque une erreur OpenAI dans le MVP. | Test de panne OpenAI et inspection des connexions sortantes. |
| AC-28 | Le même moteur s'adapte à plusieurs formats de réunion. | Scénarios contrôlés vente, entretien et projet via des briefs distincts. |

## 12. Décisions actées et points à confirmer

### Décisions actées

- Aucun cas d'usage vertical prioritaire : le produit reste généraliste et s'adapte par le brief et le contexte.

- macOS uniquement pour le MVP ; Windows et Linux sont reportés.

- Distribution BYOK avec WebSocket Realtime local dans le processus principal Electron.

- Tests critiques contre la vraie OpenAI Realtime API, sans fallback vers une autre technologie.

- OpenAI-only : `gpt-realtime-2.1` pour le Shadow Agent et `gpt-transcribe` pour les fichiers finalisés.

- Pas de transcription live dans le MVP ; `gpt-live-transcribe` reste une extension possible.

- Remplacement du bouton Raven existant par deux contrôles indépendants Enregistrer et Mode Shadow.

### Points à confirmer

- Nom produit à valider : Shadow Agent, Mode Shadow, Copilote fantôme ou autre.

- État par défaut et formulation UX des deux consentements Enregistrer et Mode Shadow.

- Politique de conservation par défaut des pistes audio.

- Politique de conservation des CoachFrames lorsque Enregistrer est désactivé.

- Formats d'export requis dès le MVP : Markdown, PDF, DOCX, JSON ou intégrations tierces.

- VAD initial : `semantic_vad` high ou `server_vad` réglé sur les données de test.

- Budgets de latence à retenir après mesure sur un prototype OpenAI Realtime.

- Conditions et calendrier d'intégration de SuperMemory.

> **Prochaine décision recommandée**
>
> Terminer WP0 sur macOS, puis construire un spike OpenAI Realtime minimal sur la vraie API : AudioFrame Raven horodatées, mix et resampling 24 kHz, `semantic_vad`, lane `ghost_reply` textuelle hors bande et mesure du premier delta. Ajouter ensuite `coach_frame`. Ce test doit valider la sensation de quasi temps réel avant d'élargir le produit.

## 13. Références

Sources vérifiées lors du cadrage. État des informations externes : 2 août 2026.

- [Project Raven - dépôt GitHub](https://github.com/Laxcorp-Research/project-raven)

- [Project Raven - licence MIT](https://github.com/Laxcorp-Research/project-raven/blob/main/LICENSE)

- [Project Raven - frontière open-core](https://github.com/Laxcorp-Research/project-raven/blob/main/.premium-paths)

- [Audit local du fork Raven au 2 août 2026](docs/research/2026-08-02-foundation-audit.md)

- [OpenAI - Introducing GPT-Live](https://openai.com/index/introducing-gpt-live/)

- [OpenAI - Realtime and audio](https://developers.openai.com/api/docs/guides/realtime)

- [OpenAI - GPT-Realtime-2.1](https://developers.openai.com/api/docs/models/gpt-realtime-2.1)

- [OpenAI - Realtime conversations](https://developers.openai.com/api/docs/guides/realtime-conversations)

- [OpenAI - Réponses hors de la conversation par défaut](https://developers.openai.com/api/docs/guides/realtime-conversations#create-responses-outside-the-default-conversation)

- [OpenAI - Realtime API avec WebSocket](https://developers.openai.com/api/docs/guides/realtime-websocket)

- [OpenAI - Realtime API avec WebRTC](https://developers.openai.com/api/docs/guides/realtime-webrtc)

- [OpenAI - Realtime transcription](https://developers.openai.com/api/docs/guides/realtime-transcription)

- [OpenAI - Choose a transcription workflow](https://developers.openai.com/api/docs/guides/transcription#choose-a-transcription-workflow)

- [OpenAI - GPT-Transcribe](https://developers.openai.com/api/docs/models/gpt-transcribe)

- [OpenAI - Voice activity detection](https://developers.openai.com/api/docs/guides/realtime-vad)

- [OpenAI - Realtime client events](https://developers.openai.com/api/reference/resources/realtime/client-events)

- [OpenAI - Realtime server events](https://developers.openai.com/api/reference/resources/realtime/server-events)

- [OpenAI - Using realtime models](https://developers.openai.com/api/docs/guides/realtime-models-prompting)

- [OpenAI - Managing Realtime costs and truncation](https://developers.openai.com/api/docs/guides/realtime-costs)
