# Tranche 3 — preuve post-réunion et release candidate

## T041 — parcours post-réunion et confidentialité

Statut : implémenté, vérifications finales en cours.

### Contrat OpenAI

- Transcription différée : `gpt-transcribe`, fichiers WAV finalisés uniquement.
- Artefacts : Responses API, `gpt-5.6-terra`, Structured Outputs stricts, `store: false`, raisonnement `low`.
- Le schéma rend tous les champs obligatoires, utilise `null` pour responsable/échéance inconnus et interdit les propriétés supplémentaires.
- La validation applicative rejette une réponse incomplète ou mal formée et borne toute provenance aux segments existants.
- Aucun fallback provider n'est présent sur ce chemin.

Documentation officielle consultée le 3 août 2026 : guide Structured Outputs, spécification `POST /v1/responses`, guide de migration et de prompting GPT-5.6. La sélection Terra conserve le rôle équilibré coût/latence d'un traitement asynchrone ; Realtime reste épinglé indépendamment à `gpt-realtime-2.1`.

### Durabilité et reprise

1. `postmeeting-job.json` est écrit avant toute requête réseau.
2. Les pistes audio sources restent locales en cas d'échec.
3. La transcription intermédiaire `transcript.json` est atomique et réutilisée lors d'une nouvelle tentative de génération.
4. Le pack final écrit avec permissions privées : `consent.json`, `transcript/final.json`, `transcript/final.md`, `summary.md`, `decisions.json`, `actions.json`, `artifacts.json`, puis `pack.json` en dernier.
5. La suppression exige un booléen de confirmation provenant de l'UI et un identifiant enfant exact du répertoire `recordings`. Les tests n'utilisent que des répertoires temporaires.

### Confidentialité visible

- Rétention par défaut : jusqu'à suppression manuelle.
- Les CoachFrames ne sont pas persistées et nécessiteraient un opt-in séparé.
- Un pack ne peut provenir que de la finalisation de la route Enregistrer ; Shadow seul et le mode 00 ne déclenchent pas le processeur.
- L'export copie seulement les fichiers du pack vers le dossier choisi explicitement via le dialogue macOS.

### Preuve API réelle expurgée

```text
[postmeeting-live-proof] model=gpt-5.6-terra status=completed titleChars=33 summaryChars=149 decisions=1 actions=1 invalidProvenance=0
```

La fixture est synthétique et non sensible. La clé `ShadowAgent` a été lue depuis le stockage sécurisé Raven et n'a été ni affichée ni écrite dans les artefacts de preuve.

## T042 — endurance et packaging

### Continuité Realtime

- Rotation préventive à 54 minutes, avant la limite de 55 minutes fixée par le blueprint.
- Reconnexion bornée à cinq tentatives avec backoff exponentiel, jitter injectable et plafond de huit secondes.
- La révocation Shadow annule immédiatement les timers.
- Chaque nouvelle session reçoit le brief stable et un snapshot compact de l'agenda, des décisions et questions ; aucun transcript live n'est ajouté.
- L'adaptateur est vidé à la coupure et le client ne possède aucune file de replay audio.

```text
[realtime-endurance-proof] equivalentMinutes=65 rotations=3 recordingRestarts=0 oldAudioReplayed=0
```

### Capture macOS non persistante

```text
Audio walkthrough passed without persistence: micFrames=719, systemFrames=388.
```

### Package ad hoc

- `npm run build:macos` : succès sous la toolchain Node 22 du projet.
- `npm run smoke:aec:packaged` : addon et `webrtcdsp` initialisés depuis les ressources du bundle.
- `npm run smoke:macos` : Raven.app est restée vivante pendant la fenêtre de smoke avec un profil temporaire.
- DMG arm64 construit sous Node 22.23.2 : 231225007 octets, SHA-256 `efc5c6334ac4c9b8f724987a3bddef8c66a5d0676e5c41ab29983e9f758df154`.
- Codesign : flags `adhoc,runtime`, aucun TeamIdentifier. Notarisation explicitement ignorée.
- Zéro vulnérabilité critique ; deux `high` héritées de `sharp/libvips` et une `low` `esbuild` restent documentées sans downgrade forcé.

Voir `docs/operations/macos-release.md` pour la procédure opérateur et les limites de distribution.
