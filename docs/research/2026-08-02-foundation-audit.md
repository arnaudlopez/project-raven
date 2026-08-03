# Foundation audit — Raven fork and OpenAI Realtime

Date: 2026-08-02
Status: verified onboarding record
Fork: [arnaudlopez/project-raven](https://github.com/arnaudlopez/project-raven)
Upstream: [Laxcorp-Research/project-raven](https://github.com/Laxcorp-Research/project-raven)
Pinned baseline: [`80181435`](https://github.com/Laxcorp-Research/project-raven/commit/80181435fc5802467bca4346e3f3c5312b2727ed)

## Decision

Use Raven as the base project.

Raven is not a clean or release-ready foundation, but it is still the shortest route to the intended MVP because it already combines Electron, native microphone and system-audio capture on macOS and Windows, WebRTC/GStreamer AEC, a private overlay, IPC, SQLite session state, local MiniLM embeddings, and OpenAI/Anthropic providers. The alternatives inspected are stronger as note takers, local transcription systems, or continuous capture platforms, but would require rebuilding more of the private coaching surface and desktop audio path.

The fork was created on the user's GitHub account. The local repository uses:

```text
origin    https://github.com/arnaudlopez/project-raven.git
upstream  https://github.com/Laxcorp-Research/project-raven.git
branch    codex/foundation-research
```

Product decisions confirmed after the initial audit:

- keep one general-purpose engine and adapt it through brief, identity, agenda, and knowledge rather than choosing a vertical;
- support macOS only for the MVP;
- use the user's OpenAI key through a local main-process Realtime WebSocket;
- validate against the real `gpt-realtime-2.1` API and do not hide incompatibilities behind provider fallbacks;
- replace Raven's current Recording control with independent Enregistrer and Mode Shadow controls.

## Repository reality

At the time of inspection, upstream was a public MIT repository created on 2026-02-07, with one `main` branch, no tags, no releases, 179 commits, and a last push on 2026-07-08. The last commit message is a production-to-OSS sync. This means the commit hash, not `0.1.0` from `package.json`, is the reproducible baseline.

The repository is explicitly open-core. [`.premium-paths`](https://github.com/Laxcorp-Research/project-raven/blob/80181435fc5802467bca4346e3f3c5312b2727ed/.premium-paths) excludes `src/pro`, backend/infra, release workflows, and many internal engineering documents. This boundary is acceptable under the MIT fork, but it currently leaks into OSS bundling through unresolved dynamic imports.

One open upstream issue reports zero audio chunks on Windows 11: [issue #11](https://github.com/Laxcorp-Research/project-raven/issues/11). Windows capture must therefore be treated as a high-risk verification lane, not as a solved capability.

### Baseline checks

Executed on macOS 26.5.1 arm64. The installed shell runtime was Node 25.6.1; tests and type-check were then repeated with Node 22.23.2 to match `.nvmrc`, `.node-version`, and CI.

| Check | Result | Evidence / consequence |
| --- | --- | --- |
| `npm ci` | Pass | 862 packages installed; Electron rebuild of `better-sqlite3` passed. |
| `npx tsc --noEmit` | Pass | TypeScript baseline is green, including under Node 22.23.2. |
| `npm test` | Pass | 31 files passed, 1 skipped; 630 tests passed, 3 skipped, including under Node 22.23.2. |
| `npm run lint` | Fail | 2 errors and 2 warnings, including a constant condition and React hook dependency issues. |
| `npm audit --audit-level=critical` | Pass after remediation | Initial state: 17 findings including 1 critical. A non-forced `npm audit fix` updated the lockfile, including `tar` 7.5.16→7.5.22, Electron Builder 26.7.0→26.15.3 and Electron Updater 6.7.3→6.8.9. Current state: 3 findings, no critical. |
| `npm run build` | Fail | Renderer builds, then the Electron main bundle cannot resolve `../pro/main/deepLink` from `src/main/index.ts`. Packaging is not reached. |
| Native prerequisites | Partial | Swift 6.3.3 and CMake 4.2.3 exist; GStreamer is absent; native/package resources are not built. |

Upstream CI is insufficient for WP0: it runs install, critical audit, type-check, and Vitest only on Ubuntu. It does not lint, bundle the Electron main process, build native capture/AEC, package macOS/Windows, or exercise a real audio path. The current critical audit also implies the upstream CI gate is red with today's advisory database.

Do not run `npm audit fix --force`. The remaining high finding in `sharp` comes through `@xenova/transformers`; npm proposes a breaking downgrade to resolve it. Treat migration of the local embedding stack as a separate verified change. The remaining `esbuild` finding is low severity and Windows-specific, outside the current MVP platform.

## What Raven actually provides

### Audio path

Raven's current main-process path is:

```text
native mic + system capture
  -> GStreamer/WebRTC AEC
  -> setProcessedAudioCallback(buffer, source)
  -> AudioManager
  -> two Deepgram WebSockets (mic and system)
  -> transcript/session state
```

Important implementation facts:

- `AUDIO_SAMPLE_RATE` is 16,000 Hz and `AUDIO_CHANNELS` is 1.
- macOS capture resamples to 16 kHz; Windows native callbacks contain timestamps.
- `startWindowsCapture` discards those timestamps before forwarding buffers.
- `setProcessedAudioCallback` exposes only `buffer` and `source`.
- `AudioManager.isRecording` gates capture-to-transcription routing, but there is no local audio writer, manifest, `fsync`, or finalized audio asset.
- Raven's current word “Recording” means an active capture/transcription session, not persistent audio recording.
- Free mode requires Deepgram for live transcription. The blueprint's Shadow Mode explicitly must not.

This means the new code should not attach Realtime directly to `activeProvider`. Introduce a timestamp-preserving frame boundary and independently controlled consumers.

Recommended capture contract:

```ts
type AudioSource = "mic" | "system";

interface AudioFrame {
  source: AudioSource;
  capturedAtMonotonicMs: number;
  sequence: number;
  format: "pcm_s16le";
  sampleRate: 16000;
  channels: 1;
  data: Buffer;
}
```

The Shadow route should produce its own chronological 24 kHz mono stream. The Recording route should preserve separate 16 kHz source tracks first, then create a mix from timestamps. The live transcription route, if retained, remains a third optional consumer.

### Reusable product surface

The following Raven pieces are genuinely useful:

- Electron main/preload/renderer split and IPC surface.
- Always-on-top private overlay and global shortcuts.
- macOS Swift and Windows Rust native capture implementations.
- GStreamer/WebRTC AEC addon and bypass/health logic.
- SQLite session and context storage.
- Local `Xenova/all-MiniLM-L6-v2` embeddings and cosine retrieval.
- Tests around audio coordination, providers, database, sessions, RAG, IPC, overlay, and Windows native integration boundaries.

The following should be refactored or isolated early:

- `AudioManager`, because it conflates capture, “recording,” provider startup, transcript state, Pro fallbacks, and UI state.
- optional `../pro/` imports, because the OSS bundle currently resolves at least one missing module.
- product naming/settings that imply recording when only transcription is occurring.
- renderer and main-process provider assumptions tied to Deepgram/Anthropic-first behavior.

## OpenAI Realtime verification

The blueprint's central Realtime architecture is supported by the current official API surface.

| Blueprint claim | Verification | Implementation note |
| --- | --- | --- |
| Use `gpt-realtime-2.1` | Confirmed. The model accepts text/audio/image input, emits text/audio, supports function calling and prompt caching, and exposes configurable reasoning effort. | Text-only output is valid. Structured Outputs are not listed as a supported feature, so function calling is the safer frame contract. |
| Conversation session, not transcription session | Confirmed. Conversation sessions use the Response lifecycle; transcription sessions are for text-only speech recognition. | Shadow Mode should keep the conversation made only of actually heard input items. |
| `semantic_vad` with high eagerness | Confirmed. `high` chunks as soon as possible. `create_response` and `interrupt_response` are valid conversation-mode controls. | Keep both false so the orchestrator, not VAD, owns coach generation and cancellation. Measure against `server_vad`; do not assume high is always better. |
| OOB responses | Confirmed. `conversation: "none"` prevents output from entering the default conversation. | Add lane, turn, and generation metadata to every response. |
| Parallel ghost/frame lanes | Confirmed. Multiple responses may run in parallel when they are not writing to the default conversation. | Two Responses also mean two inference/cost paths. Start the spike with one lane, measure, then add the frame lane. |
| Streaming text | Confirmed through `response.output_text.delta`. | The fast lane can render before `response.done`. |
| Function calling and required tool | Confirmed. Response-level `tools`, `tool_choice`, and `parallel_tool_calls` are available. | Validate accumulated arguments at completion; never trust partial JSON as final state. |
| Response-level reasoning | Confirmed. `reasoning.effort` is valid in session and `response.create`; documented efforts are `minimal`, `low`, `medium`, `high`, and `xhigh`. | Use `low` only after latency/cost measurement; `minimal` is also worth testing for the ghost lane. |
| Targeted cancellation | Confirmed. `response.cancel` accepts `response_id`; completion arrives as `response.done` with cancelled status. | Cancellation is not enough: reject late/stale events with local generation checks. |
| 60-minute session limit | Confirmed. | Rotate before the limit with a compact `MeetingStateSnapshot`; test reconnection rather than relying on timers alone. |
| File transcription default | Current recommended starting model is `gpt-transcribe`; current live model is `gpt-live-transcribe`. | With separate mic/system files, transcribe and align both tracks before reaching for mixed-track diarization. Use `gpt-4o-transcribe-diarize` only when speaker labels on a mixed file are required. |

Primary OpenAI references:

- [GPT-Realtime-2.1](https://developers.openai.com/api/docs/models/gpt-realtime-2.1)
- [Realtime conversations](https://developers.openai.com/api/docs/guides/realtime-conversations)
- [Out-of-band responses](https://developers.openai.com/api/docs/guides/realtime-conversations#create-responses-outside-the-default-conversation)
- [Voice activity detection](https://developers.openai.com/api/docs/guides/realtime-vad)
- [Realtime WebSocket](https://developers.openai.com/api/docs/guides/realtime-websocket)
- [Realtime client events](https://developers.openai.com/api/reference/resources/realtime/client-events)
- [Managing Realtime costs](https://developers.openai.com/api/docs/guides/realtime-costs)
- [Choosing a transcription workflow](https://developers.openai.com/api/docs/guides/transcription#choose-a-transcription-workflow)

## Risks that change the plan

1. **WP0 is real work, not setup.** The OSS main bundle is currently broken and native packaging is unverified on both target platforms.
2. **Audio chronology is not preserved end-to-end.** A mix built from callback arrival order alone will be fragile under scheduling jitter and overlap.
3. **16→24 kHz conversion is required for the proposed Realtime configuration.** This needs an explicit, streaming resampler with tests for duration/drift.
4. **Two OOB lanes double inference requests.** Validate latency, rate limits, and cost with one `ghost_reply` lane first.
5. **Long sessions accumulate context and cost.** Keep stable prefixes cacheable; compact state outside the raw conversation; record `response.done.usage`.
6. **The native supply chain needs review.** Raven packages Electron native addons and GStreamer components; distribution must include license notices and reproducible builds for those artifacts.
7. **Consent semantics require code-level separation.** Renaming the existing `isRecording` flag is not enough; routes, persistence, network transmission, retention, and UI indicators must be independently testable.

## Recommended first execution tranche

1. **Foundation repair:** run under Node 22, remove OSS bundle dependence on absent Pro files, clear or formally baseline lint, preserve zero critical dependency findings, and add a macOS build/package smoke job.
2. **Audio-frame extraction:** introduce timestamped `AudioFrame`, preserve native timestamps, keep one capture lifecycle, and prove the four Recording/Shadow combinations without network or file side effects.
3. **Single-lane Realtime spike:** resample a chronological stream to 24 kHz, open a BYOK WebSocket from the main process, use text-only OOB `ghost_reply`, and capture event-level latency plus usage against the real API.
4. **Recording service:** write separate crash-safe tracks and a manifest independently of Realtime; verify recovery and “no opt-in, no file.”
5. **Coach frame lane and UI:** add function calling and card reconciliation only after the fast-lane latency is acceptable.

## Product decisions still required

- Default retention for audio and Shadow frames.
- Required first export formats.
- Product name and exact consent copy.
- VAD choice and latency budgets after the real Realtime spike.
