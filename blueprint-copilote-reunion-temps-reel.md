---
title: "Copilote de réunion temps réel"
subtitle: "Blueprint produit et technique"
version: "0.5"
date: "2026-08-03"
---

BLUEPRINT PRODUIT & TECHNIQUE

# Copilote de réunion temps réel

_Fork Project Raven macOS + OpenAI Realtime API, Shadow Agent audio-native, brief/RAG, enregistrement local et transcription finale différée_

| Statut | Blueprint consolidé après audit du fork et cadrage des sessions Shadow configurables - version 0.5 |
| --- | --- |
| Date | 3 août 2026 |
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

- Avant : cliquer sur « Démarrer Shadow », vérifier ou personnaliser un mini-onboarding prérempli avec le brief, les participants, le profil du copilote, les objectifs des cartes et les documents utiles.

- Au démarrage : confirmer séparément Enregistrer et le lancement de la session Shadow ; les deux restent désactivés par défaut et aucun audio ne part vers OpenAI avant la confirmation finale.

- Pendant : voir plusieurs cartes actualisées - phrases à dire, réponses, questions, orientation et points de vigilance.

- Après toute session Shadow dont l'historique local était autorisé : retrouver la chronologie horodatée des cartes, leurs mises à jour et la configuration réellement utilisée.

- Après, si Enregistrer était actif : disposer en plus de l'audio, d'un transcript différé, d'un résumé, des décisions et des actions.

- Dans le temps : réutiliser l'historique des réunions via SuperMemory lorsque cette intégration sera activée.

### Principes non négociables

| Principe | Application | Bénéfice |
| --- | --- | --- |
| Double opt-in | Enregistrer et Mode Shadow sont deux contrôles distincts, visibles et révocables. | Consentement compréhensible et granulaire. |
| Audio-native OpenAI | Une session de conversation `gpt-realtime-2.1` reçoit l'audio sans exiger de transcript live. | Même perception audio que l'agent vocal qui répondrait réellement. |
| Découplage | Enregistrement local, Shadow Agent et transcription différée sont indépendants. | Une panne d'API ne fait jamais perdre un enregistrement. |
| Tableau vivant | Le coach ajoute, met à jour, priorise et retire plusieurs cartes simultanées. | Représentation fidèle d'une pensée en cours. |
| Généraliste contextualisé | Le moteur reste commun ; le brief, le profil, l'agenda et le RAG portent la spécialisation. | Adaptation à plusieurs usages sans multiplier les produits verticaux. |
| Exécution versionnée | Chaque lancement Shadow fige le brief et le profil utilisés, puis journalise explicitement leurs révisions en cours de réunion. | Historique explicable et reproductible sans altérer les sessions passées. |
| OpenAI-only | Le MVP utilise exclusivement les primitives OpenAI : Realtime, function calling et transcription de fichiers. | Compatibilité vérifiée sur la technologie réellement choisie, sans fallback masquant les erreurs. |

## 2. Périmètre et hypothèses

### Périmètre MVP

- Application desktop macOS uniquement pour le MVP.

- Réunions de vente, entretiens, réunions projet ou autres formats, sans vertical prioritaire codé dans le moteur.

- Réunions individuelles ou à faible nombre de participants, avec distinction fiable entre micro et audio système sur macOS.

- Brief narratif et structuré, IdentityProfile, participants, agenda, documents de contexte et propositions issues du RAG local.

- Mini-onboarding Shadow prérempli, profil généraliste par défaut, objectifs de cartes configurables et validation avant envoi audio.

- Deux contrôles indépendants : Enregistrer et Préparer/Démarrer le Mode Shadow.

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

- Intégration SuperMemory en production, prévue comme extension ultérieure derrière `KnowledgeProvider` ; le parcours de génération de brief accepte déjà un provider optionnel.

> **Décision API au 2 août 2026**
>
> Le MVP utilise l'OpenAI Realtime API en mode conversation avec `gpt-realtime-2.1`, et non une session de transcription. Les sorties du Shadow Agent sont textuelles et hors bande. La transcription post-meeting utilise `gpt-transcribe` sur les fichiers finalisés. Une éventuelle transcription live ultérieure utiliserait séparément `gpt-live-transcribe`, mais elle est exclue du MVP. Dans ce document, « ChatGPT Realtime » décrit l'expérience attendue, tandis que le nom technique exact est **OpenAI Realtime API**.

### Décisions consolidées après audit

- **Positionnement** : un moteur généraliste adaptable par le contexte, sans cas d'usage prioritaire imposé.
- **Plateforme** : macOS uniquement jusqu'à validation du MVP ; le code Windows de Raven n'est ni supprimé ni considéré comme supporté.
- **Distribution** : BYOK. Le WebSocket Realtime est ouvert depuis le processus principal Electron avec la clé OpenAI de l'utilisateur.
- **Providers** : OpenAI exclusivement dans les nouveaux parcours. Les providers Raven existants ne servent pas de fallback.
- **Validation** : le spike et les tests d'intégration critiques utilisent la vraie OpenAI Realtime API, en plus des tests locaux déterministes.
- **Contrôles** : l'ancien bouton Raven « Recording » ne conserve pas sa sémantique ; il est remplacé par Enregistrer et Préparer/Démarrer Shadow. Le premier clic ouvre la préparation et ne transmet aucun audio.

## 3. Parcours utilisateur

| Moment | Action utilisateur | Comportement système | Artefact |
| --- | --- | --- | --- |
| Préparation Shadow | Cliquer sur « Démarrer Shadow ». | Ouvre un mini-onboarding prérempli ; propose éventuellement un brief RAG sourcé sans encore capter ni transmettre d'audio. | Brouillon de `ShadowRunConfig`. |
| Validation | Vérifier ou modifier brief, participants, mission du copilote, politiques de cartes et rétention. | Valide les champs, montre les sources et crée une révision immuable de configuration. | `ShadowConfigRevision` + consentement. |
| Démarrage | Confirmer « Lancer Shadow » et/ou activer Enregistrer séparément. | Route l'audio uniquement vers les pipelines explicitement activés. | `ShadowRun` et/ou session d'enregistrement. |
| Réunion | Conduire la discussion normalement. | Maintient le contexte audio, l'état de réunion et les cartes du coach. | MeetingState + CoachFrames. |
| CoachBoard | Lire, épingler, ignorer, demander une analyse ou ajuster le copilote. | Ajoute, actualise, retire et priorise les cartes ; une modification crée une nouvelle révision applicable aux générations suivantes. | `CoachCardEvent` + feedback + révision. |
| Fin Shadow | Cliquer sur « Terminer Shadow ». | Coupe immédiatement l'envoi audio Realtime, clôt le journal et laisse l'enregistrement continuer s'il est actif. | `ShadowRun` terminé + historique textuel. |
| Suivi | Ouvrir la session dans l'historique, exporter ou supprimer. | Affiche brief, profil utilisé et chronologie des cartes ; ajoute transcript et pack seulement si Enregistrer était actif. | Historique Shadow + pack conditionnel. |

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
| BriefComposer | Produit un brouillon sourcé depuis le profil par défaut, une session précédente ou un `KnowledgeProvider`, sans écraser les données explicites. | Intent utilisateur + KnowledgeChunk[] | BriefProposal |
| ShadowProfileService | Valide et versionne les profils réutilisables du copilote et les politiques de cartes. | Paramétrage utilisateur | ShadowProfile |
| ShadowRunService | Pilote le mini-onboarding, les transitions d'état, les snapshots de configuration et la fin indépendante de Shadow. | Brief + profil + consentement | ShadowRun + ShadowConfigRevision |
| KnowledgeProvider | Recherche de contexte avec provider local puis SuperMemory. | Requête + filtres | KnowledgeChunk[] |
| MeetingStateStore | État compact : sujet, positions, agenda, décisions et questions. | Audio events + brief | MeetingState |
| OpenAIRealtimeClient | Maintient la connexion Realtime GA vers `gpt-realtime-2.1` et traite les événements client/serveur. | PCM + configuration | Événements Realtime |
| ShadowOrchestrator | Attend un tour audio validé, lance et annule les réponses hors bande, associe chaque résultat au bon tour. | Événements Realtime + état | GhostReply + CoachFrame |
| CoachBoardStore | Réconcilie plusieurs cartes par identifiant, priorité et durée de vie. | CoachFrame | CoachCard[] |
| CoachJournalRepository | Persiste de façon idempotente les créations, révisions et actions utilisateur sur les cartes. | CoachFrame + feedback | CoachCardEvent[] |
| OpenAIFileTranscription | Transcrit les fichiers finalisés après la réunion avec `gpt-transcribe`. | AudioAsset[] | FinalTranscript |
| PostMeetingProcessor | Génère le pack final lorsque des pistes enregistrées existent. | Audio + transcript final | Résumé + exports |

## 5. Brief, RAG et mémoire

### Schéma du brief

| Bloc | Champs principaux | Usage par le Shadow Agent |
| --- | --- | --- |
| Brief narratif | Situation, interlocuteurs, enjeu, posture attendue et garde-fous en langage naturel. | Donne le cadrage global sans obliger l'utilisateur à le disperser entre les champs structurés. |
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

### Composition automatique du brief

`BriefComposer` peut préremplir le brief à partir du profil généraliste, de la dernière configuration choisie et de résultats `KnowledgeProvider`. Une intégration SuperMemory future utilise ce même contrat et ne change ni l'interface ni le cycle de vie Shadow.

Chaque champ proposé porte `value`, `sources`, `confidence` et `generatedAt`. L'interface distingue visuellement une proposition non confirmée d'une valeur explicite. L'ordre de priorité est immuable : modification manuelle confirmée, configuration de la session précédente explicitement réutilisée, proposition RAG sourcée, valeur généraliste par défaut. Aucune récupération mémoire ne modifie silencieusement une session `RUNNING`.

## 6. Tranche technique - Session Shadow configurable et historisée

### Objectif et limites de la tranche

Cette tranche remplace le simple interrupteur Shadow par une exécution préparée, versionnée et clôturable. Elle couvre le mini-onboarding, le brief narratif, les profils réutilisables, les objectifs de cartes, les ajustements en direct et l'historique local des recommandations. Elle ne rend pas SuperMemory obligatoire, ne crée pas de transcript live et ne modifie pas l'indépendance entre Shadow et Enregistrer.

Le bouton principal possède deux états utilisateur : « Préparer et démarrer Shadow » lorsque Shadow est inactif, puis « Terminer Shadow » lorsqu'il est actif. Ouvrir ou fermer le mini-onboarding n'est pas un consentement et ne doit ni démarrer la capture pour Shadow, ni ouvrir le WebSocket, ni envoyer d'audio. Seule la confirmation finale crée le `ConsentEvent` et active la route Shadow.

### Parcours du mini-onboarding

Le mini-onboarding est une feuille unique à divulgation progressive plutôt qu'un tunnel obligatoire en plusieurs écrans. Avec le profil généraliste valide, l'utilisateur doit pouvoir lancer Shadow en deux actions au maximum : ouvrir, puis confirmer. Les sections détaillées restent modifiables avant confirmation.

| Section | Contenu | Valeur par défaut |
| --- | --- | --- |
| Brief | Brief narratif, objectif, succès, participants et agenda. | Profil généraliste, dernière session réutilisée sur action explicite ou proposition RAG clairement marquée. |
| Copilote | Mission, style, points à surveiller, interdictions et densité. | Aider l'utilisateur à comprendre, répondre, questionner et avancer sans inventer. |
| Cartes | Types activés, libellé, objectif, déclencheur, priorité, maximum et exemple. | Politique généraliste ci-dessous. |
| Données | Envoi audio OpenAI, conservation locale du journal de cartes et état indépendant d'Enregistrer. | Shadow off jusqu'à confirmation ; historique de cartes local activé et révocable ; aucun audio conservé par implication. |

Les propositions automatiques affichent leur provenance. Une action « Générer depuis mes connaissances » reste disponible même lorsqu'aucun provider externe n'est configuré ; elle utilise alors le corpus local. Une erreur RAG conserve le profil généraliste et ne bloque pas le démarrage.

### États et transitions

```text
IDLE -> DRAFT -> READY -> STARTING -> RUNNING -> ENDING -> ENDED
                   |          |          |          |
                   +-> IDLE   +-> ERROR  +-> INTERRUPTED
```

| État | Signification | Transitions autorisées |
| --- | --- | --- |
| IDLE | Aucun brouillon ni envoi Shadow actif. | Ouvrir la préparation. |
| DRAFT | Le mini-onboarding est ouvert ou sauvegardé sans confirmation. | Modifier, abandonner ou valider. |
| READY | La configuration est valide et prête à être figée. | Confirmer le lancement ou revenir à DRAFT. |
| STARTING | Consentement écrit, configuration figée, connexion Realtime en cours. | RUNNING ou ERROR avec route audio fermée. |
| RUNNING | Audio éphémère routé vers OpenAI et coaching actif. | Réviser la configuration ou terminer Shadow. |
| ENDING | Envoi audio coupé, réponses en vol annulées, journal en cours de flush. | ENDED ou INTERRUPTED si la clôture est incomplète. |
| ENDED | Session immutable consultable dans l'historique. | Suppression ou export ; jamais reprise dans le même run. |
| INTERRUPTED | Crash ou arrêt non propre détecté. | Récupération et clôture au prochain lancement. |

`ERROR` avant `RUNNING` ne doit jamais laisser la route Shadow active. `INTERRUPTED` ne signifie pas que l'enregistrement a échoué : les deux cycles restent indépendants.

### Contrats de données cibles

```text
type CoachCardType =
  SAY_NOW | ANSWER | ASK | STEER | WATCH | CONTEXT | NEXT

ShadowProfile {
  id, version, revision, name, mission, style,
  watchFor[], forbiddenBehaviors[], cardPolicies[],
  isDefault, createdAt, updatedAt
}

CoachCardPolicy {
  id, type, label, enabled, objective, trigger,
  instructions, priority, maxActive, example
}

ShadowRun {
  id, meetingSessionId, status, recordingEnabledAtStart,
  retainCoachHistory, startedAt, endedAt, interruptedAt
}

ShadowConfigRevision {
  id, runId, revision, source,
  meetingBriefSnapshot, shadowProfileSnapshot,
  createdAt, effectiveFromGeneration
}

CoachCardEvent {
  id, runId, configRevision, turnId, generation,
  cardId, cardType, eventType, text, rationale,
  evidence[], priority, confidence,
  generatedAt, displayedAt, userActionAt
}
```

`eventType` accepte `CREATED`, `UPDATED`, `RESOLVED`, `REMOVED`, `EXPIRED`, `PINNED`, `UNPINNED` et `IGNORED`. Les identifiants machine et les types restent stables même si l'utilisateur personnalise le libellé affiché. Toute révision en cours de réunion reçoit un nouveau numéro et ne s'applique qu'à partir de `effectiveFromGeneration`; elle ne réécrit jamais les événements passés.

`MeetingBrief` passe en version 2 avec un champ `narrative`. La migration v1 vers v2 initialise `narrative` à partir des champs existants sans inventer de participants. Les briefs v1 restent lisibles ; toute sauvegarde ultérieure produit une v2.

### Politique généraliste par défaut

Le plafond global reste fixé à sept cartes actives. Les maxima par type sont des contraintes secondaires : le coach priorise les cartes les plus utiles lorsque leur somme dépasse ce plafond.

| Type | Actif par défaut | Objectif généraliste |
| --- | --- | --- |
| SAY_NOW | Oui | Fournir une formulation courte immédiatement prononçable par l'utilisateur. |
| ANSWER | Oui | Préparer une réponse factuelle et prudente à une question ou objection entendue. |
| ASK | Oui | Faire émerger besoin, critères de succès, contraintes et décision. |
| STEER | Non | Proposer une transition ou une clôture lorsque l'utilisateur l'active. |
| WATCH | Oui | Signaler risque, contradiction, ambiguïté ou engagement hors mandat. |
| CONTEXT | Conditionnel | Rappeler uniquement un fait sourcé du brief ou du RAG. |
| NEXT | Oui | Proposer la prochaine action utile pour faire avancer la réunion. |

Une politique désactivée ne doit produire aucune carte correspondante. Une politique personnalisée est compilée comme instruction de coaching ; elle ne modifie pas le schéma JSON de `publish_coach_frame`. Les textes libres sont bornés, normalisés et validés dans le processus principal avant toute injection dans la session Realtime.

### Compilation et mise à jour Realtime

`compileStableMeetingInstructions` devient un compilateur pur recevant `MeetingBrief`, `ShadowProfile` et la révision active des `CoachCardPolicy`. Il assemble dans cet ordre : invariants de sécurité, brief narratif explicite, identité et participants, mission du copilote, politiques de cartes actives, contexte RAG sourcé. Les garde-fous système ne sont jamais remplaçables par un champ utilisateur ou un souvenir.

Au lancement, la révision 1 est stockée avant l'ouverture du WebSocket. En cours de réunion, une modification validée crée d'abord une `ShadowConfigRevision` candidate, puis envoie `session.update` avec un `event_id` unique et les nouvelles instructions. La révision ne devient active qu'après `session.updated` ; `effectiveFromGeneration` désigne alors la prochaine génération créée. Les cartes déjà visibles restent inchangées jusqu'à la prochaine `CoachFrame`. Si un événement `error` corrélé au même `event_id` est reçu ou si l'acquittement expire, la révision est marquée non appliquée et l'interface conserve la dernière révision active.

### IPC et frontière de confiance

Le renderer ne reçoit jamais la clé OpenAI et ne pilote pas directement `OpenAIRealtimeClient`. Les handlers principaux sont validés et exposent une surface étroite :

```text
shadowProfiles:list|get|save|duplicate
shadowPreparation:createDraft|composeBrief|validate|discard
shadowRuns:start|updateConfig|end|get|getEvents
shadowRuns:delete|export
```

Les événements renderer sont `shadow:run-state`, `shadow:config-applied`, `shadow:coach-frame` et `shadow:history-degraded`. Les payloads inconnus, types de cartes invalides, chaînes hors limites, révisions incohérentes et transitions d'état illégales sont rejetés dans le processus principal.

### Persistance et historique des sessions

La base SQLite existante reste l'index de l'historique. Une migration additive crée `shadow_profiles`, `shadow_runs`, `shadow_config_revisions` et `coach_card_events`, avec clés étrangères vers `sessions`, suppression en cascade et index sur `(run_id, generated_at)` et `(run_id, generation)`. Le journal est append-only et les insertions sont idempotentes afin qu'un événement Realtime rejoué ne crée pas de doublon.

La page de session ajoute un onglet « Coaching » contenant la chronologie exacte des cartes et actions utilisateur, puis des onglets « Brief utilisé » et « Configuration du copilote ». Chaque ligne montre au minimum l'heure locale, le type, le texte généré, la justification ou provenance disponible, l'état et la révision de configuration. Les filtres portent sur type, état et plage horaire.

Lorsque `retainCoachHistory=false`, seuls le consentement, les temps de début/fin, l'état et les métriques non textuelles sont conservés. Lorsque Shadow est actif sans Enregistrer, l'historique peut contenir les sorties textuelles du coach, mais aucun `AudioAsset`, transcript ou contenu textuel des paroles entendues. `turnId` et `source_hint` permettent la corrélation technique sans conserver l'énoncé. Associer une carte à la citation exacte d'un interlocuteur exige un consentement de conservation textuelle distinct, hors de cette tranche.

Terminer Shadow coupe d'abord la route audio et ferme le WebSocket, puis flush le journal. Une erreur de persistance signale « historique dégradé » sans réactiver l'audio ni arrêter une éventuelle route Enregistrer. Au redémarrage, tout run `STARTING`, `RUNNING` ou `ENDING` orphelin passe à `INTERRUPTED`, reçoit un `endedAt` de récupération et devient consultable.

### Plan de migration fonctionnelle

1. Introduire les types versionnés, validateurs et migrations SQLite sans modifier le bouton actuel.
2. Migrer `MeetingBrief` v1 vers v2 et ajouter le brief narratif au formulaire existant.
3. Ajouter le profil généraliste et l'éditeur de politiques de cartes.
4. Remplacer l'activation immédiate par le mini-onboarding ; conserver un démarrage en deux actions avec les valeurs par défaut.
5. Compiler brief et politiques dans les instructions Realtime, puis permettre les révisions en cours de run.
6. Journaliser les événements et ajouter l'onglet Coaching à l'historique des sessions.
7. Ajouter `BriefComposer` sur `LocalRagProvider`, puis brancher ultérieurement `SuperMemoryProvider` sans changer les contrats UI.

Chaque étape doit être livrable derrière un flag local jusqu'au gate d'intégration. Le format actuel de `meeting-brief.json` doit être sauvegardé ou migré atomiquement ; aucune donnée utilisateur existante ne peut être perdue.

### Plan de tests de la tranche

| ID | Niveau | Vérification attendue |
| --- | --- | --- |
| ST-01 | Unitaire | Le profil généraliste est valide, respecte le plafond de sept cartes et permet un démarrage sans saisie. |
| ST-02 | Unitaire | La migration MeetingBrief v1 vers v2 préserve tous les champs et initialise le narratif sans inventer de faits. |
| ST-03 | Unitaire | Le compilateur inclut brief, participants et politiques actives, exclut les politiques désactivées et place les garde-fous en priorité. |
| ST-04 | Unitaire | Une valeur manuelle confirmée gagne sur session précédente, RAG et défaut ; chaque proposition conserve sa provenance. |
| ST-05 | Unitaire | La machine d'état rejette les transitions illégales et ferme la route audio sur toute erreur avant RUNNING. |
| ST-06 | Unitaire | Une révision live ne devient active qu'après `session.updated`, reçoit le bon `effectiveFromGeneration` et ne modifie aucun événement historique antérieur. |
| ST-07 | Unitaire | Le journal déduplique un événement rejoué et conserve l'ordre CREATED, UPDATED, puis RESOLVED ou REMOVED. |
| ST-08 | Intégration IPC | Ouvrir, modifier ou abandonner le mini-onboarding ne démarre ni capture Shadow, ni WebSocket, ni trafic OpenAI. |
| ST-09 | Intégration Realtime mock | Confirmer crée consentement, run et révision avant l'envoi du premier chunk audio. |
| ST-10 | Intégration Realtime mock | Une politique désactivée n'apparaît pas ; une modification d'objectif acquittée affecte les générations suivantes sans effacer immédiatement le tableau, tandis qu'une erreur corrélée conserve l'ancienne révision. |
| ST-11 | Intégration modes | Terminer Shadow coupe l'envoi OpenAI immédiatement mais laisse RecordingService actif et son fichier lisible. |
| ST-12 | Intégration confidentialité | Un run Shadow-only historisé ne crée aucun audio, transcript ou texte des paroles ; un run éphémère ne persiste aucun texte de carte. |
| ST-13 | Base de données | Migration additive, round-trip, index, reprise après crash, idempotence et suppression en cascade d'une session complète. |
| ST-14 | UI composant | Le mini-onboarding se lance en deux actions avec les défauts, reste navigable au clavier et annonce erreurs et provenance aux technologies d'assistance. |
| ST-15 | UI composant | L'éditeur permet activer, désactiver, renommer et orienter chaque carte, avec validation des maxima et aperçu. |
| ST-16 | UI intégrée | L'historique restitue tous les événements dans l'ordre, avec timestamp, texte, état et révision ; filtres et suppression fonctionnent. |
| ST-17 | RAG déterministe | Le corpus local produit un brouillon sourcé ; une erreur provider conserve les valeurs par défaut et n'empêche pas le lancement. |
| ST-18 | Live opt-in OpenAI | Sur un extrait audio non sensible, la vraie API respecte brief et politiques actives, reste OOB texte-only et publie au plus sept cartes. |
| ST-19 | Performance | La compilation et la persistance n'ajoutent pas plus de 100 ms au démarrage local ni de régression mesurable au premier delta et à la frame complète. |
| ST-20 | Package macOS | Le package signé conserve les autorisations, récupère un run interrompu et affiche son historique après relance. |

Le gate de sortie exige TypeScript, lint, tests complets, migrations sur base vide et base existante, build/package macOS, smoke AEC, test de confidentialité Shadow-only et test Realtime live opt-in. Aucun test mock ne peut à lui seul valider la compatibilité des politiques de cartes avec `gpt-realtime-2.1`.

## 7. Audio, consentements, enregistrement et transcription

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

## 8. Shadow Agent temps réel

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
5. Il invalide uniquement une formulation `ghost_reply` encore incomplète et devenue imprononçable, puis lance deux `response.create` hors bande associés au même `turn_id`. Une `coach_frame` déjà demandée continue jusqu'à son update afin de ne pas affamer le CoachBoard lors d'un échange rapide.
6. La lane `ghost_reply` streame immédiatement une formulation que l'utilisateur pourrait dire, via `response.output_text.delta`.
7. En parallèle, la lane `coach_frame` appelle `publish_coach_frame` ; les arguments sont reçus avec `response.function_call_arguments.delta`, puis validés à la fin de la réponse.
8. Le CoachBoard réconcilie les cartes. Les deux réponses restent hors de la conversation Realtime grâce à `conversation: "none"`.
9. Si une nouvelle prise de parole commence, l'ancien CoachBoard reste affiché. Les `coach_frame` en vol peuvent terminer ; une frame arrivée après une génération déjà publiée plus récente est ignorée par le store. Seule la lane rapide devenue obsolète est annulée, et le prochain tour produit une mise à jour par identifiants de cartes stables.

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

- Chaque `CoachFrame` constitue le snapshot complet des recommandations actuelles : l'ancien tableau reste affiché pendant le calcul, puis les cartes non épinglées absentes de la nouvelle frame sont retirées atomiquement. Les cartes épinglées survivent par choix explicite de l'utilisateur.

- Plusieurs cartes simultanées et de types différents sont autorisées.

- Une carte peut être ajoutée, révisée, résolue, retirée ou expirée.

- Priorité, fraîcheur et espace disponible déterminent l'ordre, pas l'existence de la pensée.

- Le moteur peut produire jusqu'à sept cartes utiles. L'overlay utilise l'espace disponible, affiche les textes sans troncature et adopte une grille adaptative ; le défilement reste seulement un repli lorsque la totalité des cartes dépasse la hauteur de l'écran.

- Une demande manuelle lance une réponse hors bande prioritaire, peut utiliser `reasoning: medium` et annule une analyse obsolète de la même lane.

- L'interface affiche ce que l'agent répondrait, demanderait ou ferait ainsi que ses conclusions opérationnelles ; elle n'affiche pas une chaîne de pensée interne brute.

- Le feedback porte sur l'utilité, le timing, l'exactitude et la formulation de chaque carte.

## 9. État et modèle de données

| Entité | Champs essentiels | Rôle |
| --- | --- | --- |
| MeetingSession | id, status, recording_enabled, shadow_enabled | Racine et modes actifs. |
| ConsentEvent | mode, enabled, timestamp, disclosure_version | Preuve des choix utilisateur. |
| MeetingBrief | narrative, objective, outcomes, participants, identity_profile, version | Cadrage narratif et structuré de la réunion. |
| BriefProposal | fields, sources, confidence, generated_at, status | Brouillon RAG révisable, jamais prioritaire sur une valeur confirmée. |
| ShadowProfile | mission, style, watch_for, forbidden_behaviors, card_policies, revision | Configuration réutilisable du comportement du copilote. |
| CoachCardPolicy | type, label, objective, trigger, instructions, priority, max_active, enabled | Objectif configurable d'une famille de cartes. |
| AgendaItem | order, title, time_budget, expected_decision, status | Progression et dérive. |
| AudioFrame | source, captured_at_monotonic_ms, sequence, format, sample_rate, channels, data | Unité éphémère de capture et de routage ; non persistée par défaut. |
| AudioAsset | track, path, codec, duration, checksum, consent_event_id | Créé uniquement si Enregistrer est actif. |
| ShadowSession | model, session_id, transport, vad_config, started_at, rotate_at, ended_at | Session OpenAI Realtime et rotation avant 60 minutes. |
| ShadowRun | meeting_session_id, status, retain_coach_history, started_at, ended_at | Exécution utilisateur englobant préparation, connexion(s) Realtime et historique. |
| ShadowConfigRevision | run_id, revision, brief_snapshot, profile_snapshot, effective_from_generation | Configuration exacte appliquée à une portion du run. |
| RealtimeTurn | item_id, source_hint, started_at, committed_at, status | Tour audio réellement validé par l'API. |
| ShadowResponse | response_id, turn_id, generation, lane, status, first_delta_at | Corrélation, latence et annulation des réponses hors bande. |
| MeetingStateSnapshot | topic, agenda, positions, decisions, questions, version | Contexte compact du Shadow Agent. |
| CoachFrame | turn_id, generation, summary, topic, agenda_status, created_at | Actualisation cohérente du tableau. |
| CoachCard | id, type, text, priority, evidence, status, expires_at | Élément vivant et traçable. |
| CoachCardEvent | run_id, card_id, event_type, generation, config_revision, generated_at, displayed_at | Journal append-only des recommandations et actions utilisateur. |
| FinalTranscript | openai_model=`gpt-transcribe`, path, timestamps, speakers, created_at | Transcript OpenAI différé issu des pistes finales. |
| MeetingArtifact | kind, path, mime, created_at, version | Exports et livrables. |
| KnowledgeLink | provider, external_id, scope, synced_at | Pont futur vers SuperMemory. |

### Pack de fin de meeting

```text
meeting/
  meeting.json + consents.json
  audio/{microphone,system,mixed}.m4a   # si Enregistrer
  transcript/final.{json,md}            # différé
  shadow/run.json                       # snapshot et révisions si Shadow
  shadow/events.jsonl                   # si historique textuel autorisé
  summary.md + actions.json             # seulement lorsque les sources nécessaires existent
```

## 10. Résilience, sécurité et confidentialité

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
| Historique Shadow indisponible | Écritures SQLite idempotentes et état de santé du journal. | Continuer le coaching sans prétendre que les cartes seront conservées. | Badge Historique dégradé. |
| Brief RAG erroné | Provenance par champ et validation humaine. | Revenir au profil généraliste ou aux valeurs confirmées. | Brouillon marqué À vérifier. |
| Coffre macOS indisponible | Vérification `safeStorage` avant sauvegarde BYOK. | Refuser la persistance et demander une clé de session non stockée. | Erreur explicite, jamais de fallback en clair. |
| Régression de dépendances | Audit du lockfile et mises à jour non forcées vérifiées. | Bloquer le packaging sur toute vulnérabilité critique. | Rapport de sécurité CI. |

### Exigences de confidentialité

- Deux contrôles et deux indicateurs distincts : Enregistrer et Mode Shadow.

- Les deux modes sont désactivés par défaut et peuvent être arrêtés indépendamment.

- Expliquer clairement que le Mode Shadow transmet de l'audio à l'OpenAI Realtime API.

- Expliquer séparément que la conservation du journal stocke les sorties textuelles du coach, même lorsque l'audio n'est pas enregistré.

- Consentement conforme aux règles applicables avant tout enregistrement persistant.

- Aucun AudioAsset ni transcript final n'est créé lorsque Enregistrer est resté désactivé.

- Clé OpenAI stockée hors renderer, protégée par `safeStorage`/Trousseau macOS et jamais renvoyée par une API IPC générique.

- Aucune clé Deepgram, Anthropic, AssemblyAI ou Recall n'est requise par les parcours MVP.

- Configuration claire de rétention, suppression et export des CoachFrames et artefacts.

- Suppression en cascade du run, de ses révisions et de tous les événements de cartes depuis l'historique de la session.

- Journal des sessions OpenAI ayant reçu de l'audio, du texte ou des documents, selon la politique choisie.

- Possibilité de désactiver captures d'écran, RAG externe et ingestion mémoire.

## 11. Plan de réalisation

| Lot | Objectif | Livrables | Critère de sortie |
| --- | --- | --- | --- |
| WP0 - Fondation macOS | Rendre le fork OSS reproductible et sûr. | Frontière OSS/Pro, Node 22, lint, dépendances, CI et package macOS. | Build/package macOS démarrable et audit critique à zéro. |
| WP1 - AudioCore & consent | Découpler la capture des consommateurs et remplacer le bouton Raven. | AudioCaptureService, AudioFrame horodatée, AudioRouter, ConsentState, deux contrôles UI. | Les quatre combinaisons de modes ont les bons effets fichier/réseau. |
| WP2 - Spike OpenAI Realtime live | Prouver la compatibilité réelle et la latence de la lane rapide. | Resampling 24 kHz, WebSocket BYOK, `gpt-realtime-2.1`, VAD, `ghost_reply` OOB, test live et métriques. | Réponse texte réelle streamée sans sortie audio ni pollution de conversation. |
| WP3 - RecordingService | Ajouter le véritable enregistrement local indépendant. | Pistes micro/système, mix, manifest, fsync, récupération et suppression. | Audio récupérable malgré panne réseau ou Shadow. |
| WP4 - Brief & RAG | Cadrer l'adaptation généraliste de l'agent. | IdentityProfile, agenda, UI, LocalRagProvider et scénarios multi-usages. | Le même moteur adopte correctement plusieurs contextes sans logique verticale. |
| WP5 - CoachBoard | Afficher plusieurs réponses et pensées actualisables. | Lane `coach_frame`, function calling, cartes, réconciliation et feedback. | Réponse principale immédiate puis frame complète démontrées sur API réelle. |
| WP5A - Shadow Run configurable | Transformer le toggle en session préparée, versionnée et historisée. | Mini-onboarding, brief narratif, ShadowProfile, politiques de cartes, révisions live, journal SQLite et onglet Coaching. | Gate ST-01 à ST-20 vert, dont confidentialité Shadow-only, package macOS et Realtime live. |
| WP6 - Post-meeting OpenAI | Produire un pack final depuis l'audio enregistré. | `gpt-transcribe`, réconciliation des pistes, résumé, actions et exports. | Pack créé uniquement si Enregistrer était actif. |
| WP7 - SuperMemory | Créer la continuité inter-réunions. | Provider search/ingest, scopes, consentement et sync. | Rappel utile sans fuite entre espaces. |

## 12. Critères d'acceptation du MVP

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
| AC-29 | Cliquer sur Démarrer Shadow ouvre la préparation sans capter ni transmettre d'audio. | Test IPC, capture et inspection réseau avant confirmation. |
| AC-30 | Le profil généraliste permet de lancer Shadow en deux actions sans saisie obligatoire. | Test UI sur installation neuve et profil intact. |
| AC-31 | Le brief narratif, les participants et la mission du copilote sont visibles, modifiables et figés dans la première révision du run. | Round-trip UI, IPC et base de données. |
| AC-32 | Chaque type de carte peut être activé, désactivé et orienté par un objectif explicite. | Scénarios prompts et frames avec deux politiques opposées. |
| AC-33 | Une modification live ne s'applique qu'aux générations suivantes et ne supprime pas le tableau courant pendant le calcul. | Test de révision et de génération corrélées. |
| AC-34 | Terminer Shadow clôt son flux et son historique sans arrêter un enregistrement actif. | Test intégré des cycles indépendants. |
| AC-35 | L'historique restitue les créations, mises à jour et actions de cartes avec timestamp et révision exacts. | Test round-trip puis relance de l'application. |
| AC-36 | Un run Shadow-only ne conserve ni audio, ni transcript, ni paroles entendues ; le journal de cartes respecte son option de rétention. | Audit DB, fichiers et contenu après les deux politiques. |
| AC-37 | Un brief proposé par le RAG affiche ses sources et ne remplace jamais une valeur manuelle confirmée. | Provider déterministe avec conflit explicite. |
| AC-38 | La suppression d'une session efface run, révisions, événements et liens mémoire associés. | Test de cascade SQLite et audit filesystem. |
| AC-39 | La migration du brief v1 et de la base existante est sans perte et réexécutable. | Fixtures de versions précédentes et double exécution de migration. |

## 13. Décisions actées et points à confirmer

### Décisions actées

- Aucun cas d'usage vertical prioritaire : le produit reste généraliste et s'adapte par le brief et le contexte.

- macOS uniquement pour le MVP ; Windows et Linux sont reportés.

- Distribution BYOK avec WebSocket Realtime local dans le processus principal Electron.

- Tests critiques contre la vraie OpenAI Realtime API, sans fallback vers une autre technologie.

- OpenAI-only : `gpt-realtime-2.1` pour le Shadow Agent et `gpt-transcribe` pour les fichiers finalisés.

- Pas de transcription live dans le MVP ; `gpt-live-transcribe` reste une extension possible.

- Remplacement du bouton Raven existant par deux contrôles indépendants Enregistrer et Préparer/Démarrer Shadow.

- Shadow est une exécution versionnée : mini-onboarding prérempli, confirmation explicite, révisions live et clôture indépendante.

- Le brief narratif complète les champs structurés et peut être proposé par `KnowledgeProvider`, mais les valeurs manuelles confirmées restent prioritaires.

- Les objectifs et libellés de cartes sont configurables dans un `ShadowProfile` sans rendre arbitraire le contrat machine `publish_coach_frame`.

- L'historique textuel des cartes est local, visible dans chaque session, désactivable et distinct de l'enregistrement audio ou de la transcription.

### Points à confirmer

- Nom produit à valider : Shadow Agent, Mode Shadow, Copilote fantôme ou autre.

- Copie exacte des libellés de consentement et de rétention dans le mini-onboarding.

- Politique de conservation par défaut des pistes audio.

- Durée de conservation par défaut du journal de cartes local lorsqu'il est activé.

- Formats d'export requis dès le MVP : Markdown, PDF, DOCX, JSON ou intégrations tierces.

- VAD initial : `semantic_vad` high ou `server_vad` réglé sur les données de test.

- Budgets de latence à retenir après mesure sur un prototype OpenAI Realtime.

- Conditions et calendrier d'intégration de SuperMemory.

> **Prochaine décision recommandée**
>
> Implémenter WP5A dans l'ordre du plan de migration de la section 6. Le premier gate porte sur les contrats, migrations et invariants « aucun audio avant confirmation » ; le dernier gate exige le parcours packagé complet et un test Realtime live montrant qu'une politique de carte personnalisée modifie réellement les recommandations sans dépasser sept cartes.

## 14. Références

Sources vérifiées lors du cadrage, avec contrôle du cycle `session.update`/`session.updated` le 3 août 2026.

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
