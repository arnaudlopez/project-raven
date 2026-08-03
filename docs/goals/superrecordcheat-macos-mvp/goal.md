# Livrer le MVP macOS du copilote de réunion en temps réel

## Objective

Livrer, à partir du fork actuel et du blueprint v0.4, une application macOS générale et démontrable qui couvre le cycle de réunion complet : capture audio, enregistrement local optionnel, Shadow Mode avec OpenAI Realtime, préparation contextuelle, coaching textuel, transcription et livrables post-réunion.

## Original Request

Programmer les différentes tranches pour qu'elles s'enchaînent avec des niveaux de raisonnement évolutifs, puis démarrer.

## Intake Summary

- Input shape: `existing_plan`
- Audience: Arnaud, premier utilisateur et validateur du MVP macOS
- Authority: `approved`
- Proof type: `demo`
- Completion proof: une application macOS lançable satisfait le blueprint v0.4, les contrôles automatisés applicables, les scénarios manuels macOS et le smoke test opt-in contre la véritable API OpenAI.
- Goal oracle: une démonstration reproductible prouve le cycle complet et les invariants de consentement, de confidentialité et d'isolation Realtime.
- Likely misfire: déclarer le projet terminé après le scaffolding, des mocks ou une seule tranche sans preuve macOS réelle ni appel API réel.
- Blind spots considered: permissions micro/système macOS, disponibilité de la clé BYOK, dépendances natives Electron, frontière open-core `../pro`, signature/notarisation, stabilité longue durée, coût et latence Realtime, conflits entre workers parallèles.
- Existing plan facts: `blueprint-copilote-reunion-temps-reel.md` v0.4, `docs/research/2026-08-02-foundation-audit.md`, branche `codex/foundation-research`, macOS-only, OpenAI-only, BYOK via Keychain, `gpt-realtime-2.1`, deux commandes indépendantes Enregistrer/Mode Shadow, aucune sortie audio modèle, aucun fallback fournisseur.

## Goal Oracle

The oracle for this goal is:

`Une build macOS lançable passe les contrôles automatisés applicables et une démonstration documentée couvre les quatre combinaisons Enregistrer/Shadow, la continuité de l'enregistrement hors ligne, un échange réel gpt-realtime-2.1 en texte uniquement, la transcription, le coaching contextuel et les livrables post-réunion, sans régression critique de sécurité.`

The PM must keep comparing task receipts to this oracle. Planning, discovery, a passing tiny slice, or a clean-looking board is not enough. The goal finishes only when a final Judge/PM audit maps receipts and verification back to this oracle and records `full_outcome_complete: true`.

## Goal Kind

`existing_plan`

## Current Tranche

Le programme comporte quatre tranches séquentielles : fondation, Audio/Realtime, moteur produit, puis finalisation/release. La tranche 0 est active. Chaque tranche doit être implémentée, vérifiée et auditée avant activation de la suivante. En cas d'échec, le PM crée la plus grande tâche de récupération sûre et reste dans la tranche courante.

## Reasoning And Parallelism Policy

- Le PM utilise un raisonnement `high` pour l'orchestration générale et réserve `xhigh` aux frontières Audio/Realtime, sécurité, architecture irréversible et audit final.
- Scout travaille en `low`, Worker en `medium` par défaut, et Judge en `high`; le champ `reasoning_hint` peut relever une tâche risquée à `high` ou `xhigh`.
- Ultra n'est utilisé que lorsque le plan parallèle prouve des périmètres de lecture indépendants ou des périmètres d'écriture explicitement disjoints.
- Un seul Worker capable d'écrire reste actif par défaut. Le cœur audio, le processus Electron principal et les contrats IPC ne sont jamais modifiés par deux Workers en parallèle.
- `gpt-realtime-2.1` est le modèle de l'application testée, distinct du modèle Codex utilisé pour développer.

## Non-Negotiable Constraints

- Le blueprint v0.4 et `AGENTS.md` sont les sources de vérité produit et d'exploitation.
- Le MVP est macOS-only, généraliste, BYOK et OpenAI-only.
- Enregistrer et Mode Shadow sont deux opt-ins visibles, indépendants, révocables et désactivés par défaut.
- Shadow doit fonctionner sans transcription live et ne doit jamais impliquer la persistance de l'audio.
- Aucun fichier audio ou transcript post-réunion n'existe si Enregistrer n'a pas été activé.
- La sortie du modèle Realtime est uniquement textuelle et n'est jamais rejouée dans la réunion.
- Les réponses de coaching sont hors conversation et ne contaminent pas le flux représentant l'audio entendu.
- La clé API et le WebSocket Realtime restent hors du renderer; la clé est stockée via `safeStorage`/Keychain, jamais en clair.
- L'enregistrement continue de fonctionner si OpenAI, la transcription ou le réseau échoue.
- Les mocks sont nécessaires mais ne remplacent pas le test opt-in contre la véritable API OpenAI.
- Ne jamais introduire de fichier premium listé dans `.premium-paths` et préserver une frontière OSS propre.
- Ne pas attribuer aux nouvelles tranches les défauts rouges déjà documentés dans l'audit de fondation.
- Ne pas utiliser d'autre fournisseur IA dans les chemins MVP.

## Stop Rule

Stop only when a final audit proves the full original outcome is complete.

Do not stop after planning, discovery, or Judge selection if the user asked for working software or automation and a safe Worker task can be activated.

Do not stop after a single verified Worker package when the broader owner outcome still has safe local follow-up work. Advance the board to the next highest-leverage safe Worker package and continue unless a phase, risk, rejected-verification, ambiguity, or final-completion review is due.

Do not create one Worker/Judge pair per repeated file, table, route, or helper. Put repeated same-shape work into one Worker package and review the package as a whole.

## Slice Sizing

Safe means bounded, explicit, verified, and reversible. It does not mean tiny.

A good task is the largest safe useful slice. A Worker finishes the whole assigned slice. A Judge judges the whole slice. The PM reorients the board whenever work is technically safe but no longer advances the oracle.

Do not stop because a slice needs owner input, credentials, production access, destructive operations, or policy decisions. Block that exact slice with a receipt, then continue every safe local task that advances the full outcome.

## Board Health

The PM owns board health. If the board looks stale, misleading, offline, or inconsistent, run:

```bash
node /Users/arnaud/.codex/plugins/cache/goalbuddy/goalbuddy/0.4.2/skills/goal-prep/scripts/check-goal-state.mjs docs/goals/superrecordcheat-macos-mvp
```

## Canonical Board

Machine truth lives at:

`docs/goals/superrecordcheat-macos-mvp/state.yaml`

If this charter and `state.yaml` disagree, `state.yaml` wins for task status, active task, receipts, verification freshness, and completion truth.

## Run Command

```text
/goal Follow docs/goals/superrecordcheat-macos-mvp/goal.md.
```

## PM Loop

On every `/goal` continuation:

1. Read this charter and the GoalBuddy execution contract.
2. Read `state.yaml`; work only on the active task.
3. Preserve the tranche gates and the reasoning policy above.
4. Assign the exact GoalBuddy Scout, Worker or Judge role required by the task.
5. Record a compact receipt and update board truth atomically when possible.
6. Run the task verification, then the complete tranche oracle at every phase gate.
7. If the gate fails, remain in the current tranche and create a recovery task.
8. If the gate passes, activate immédiatement the next tranche.
9. Before ending, run `check-can-stop.mjs`; continue while it reports safe required work.
