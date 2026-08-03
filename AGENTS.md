# Project operating context

This repository is the fork of [Laxcorp-Research/project-raven](https://github.com/Laxcorp-Research/project-raven) used to build a private, real-time meeting copilot.

The MVP is macOS-only, BYOK, OpenAI-only, and deliberately general-purpose. Adaptation to sales, interviews, project meetings, and other contexts belongs in the brief and knowledge inputs, not in separate vertical engines.

## Sources of truth

- Product and technical intent: `blueprint-copilote-reunion-temps-reel.md`.
- Verified foundation audit: `docs/research/2026-08-02-foundation-audit.md`.
- Upstream baseline: commit `80181435fc5802467bca4346e3f3c5312b2727ed`.
- `origin` is the `arnaudlopez/project-raven` fork; `upstream` is `Laxcorp-Research/project-raven`.

## Non-negotiable product invariants

- Recording and Shadow Mode are independent, visible, revocable opt-ins and both default to off.
- Shadow Mode must work without live transcription and must never persist audio by implication.
- No audio file or post-meeting transcript may exist unless Recording was enabled.
- OpenAI Realtime model output is text-only. Nothing produced by the model is played into the meeting.
- Coach suggestions use out-of-band responses (`conversation: "none"`) and must not contaminate the conversation made from actually heard audio.
- The OpenAI API key and Realtime WebSocket stay outside the renderer process.
- Persist the BYOK key only through Electron `safeStorage` backed by the macOS Keychain; fail closed rather than storing plaintext.
- Critical Realtime compatibility claims require an opt-in test against the real OpenAI API; mocks remain necessary but are not sufficient.
- Do not fall back to Deepgram, Anthropic, AssemblyAI, Recall, or another provider in MVP paths.
- Recording must remain functional when OpenAI, transcription, or the network fails.
- SuperMemory is a later provider behind `KnowledgeProvider`, not a dependency of the first Realtime loop.

## Architectural direction

- Replace Raven's capture-to-transcription coupling with one capture lifecycle and independently activated routes.
- Carry audio as a timestamped frame containing source, PCM format, sample rate, channels, and buffer.
- Preserve microphone and system tracks. Build the chronological mix explicitly.
- Raven currently emits mono PCM at 16 kHz. Resample the Shadow route to the Realtime session's configured 24 kHz input; do not silently relabel the buffer.
- Add crash-safe local persistence in a dedicated `RecordingService`; Raven's current `isRecording` state does not write audio files.
- Realtime turn correlation must use OpenAI item/response IDs plus a local generation counter. Ignore stale deltas after cancellation or a newer generation.

## Baseline and verification

Use Node 22, matching `.nvmrc`, `.node-version`, and upstream CI.

Before feature work, keep these checks visible:

```text
npm ci
npx tsc --noEmit
npm test
npm run lint
npm audit --audit-level=critical
npm run build
```

At the fork point, type-check and 630 tests pass, while lint and the full OSS build are red. A non-forced lockfile update removed the critical audit finding; three residual findings remain, including `sharp` through `@xenova/transformers`. These baseline facts are documented in the foundation audit; do not misattribute them to later feature work.

## Upstream/open-core boundary

- Never introduce or copy files listed in the first section of `.premium-paths`.
- Treat dynamic imports under `../pro/` as optional boundaries that must still bundle cleanly on the OSS branch.
- Keep upstream syncs explicit and review them for `.premium-paths`, audio changes, migrations, and Electron/native dependency changes.
