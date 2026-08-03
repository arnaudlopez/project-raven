import { existsSync, mkdtempSync, readFileSync, rmSync, statSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { afterEach, describe, expect, it } from 'vitest'
import { ArtifactPackService } from '../postmeeting/artifactPackService'

describe('ArtifactPackService', () => {
  const roots: string[] = []
  afterEach(() => roots.splice(0).forEach((root) => rmSync(root, { recursive: true, force: true })))

  it('writes a complete private pack atomically with provenance', () => {
    const directory = mkdtempSync(join(tmpdir(), 'raven-pack-')); roots.push(directory)
    const service = new ArtifactPackService(() => 50)
    const path = service.write({
      recording: { meetingId: 'meeting-1', directory, manifestPath: join(directory, 'manifest.json'), assets: [], recovered: false, stopReason: 'USER_DISABLED' },
      transcript: { version: 1, meetingId: 'meeting-1', model: 'gpt-transcribe', createdAt: 10, segments: [{ source: 'system', startMs: 0, endMs: 1000, text: 'Décision.', languages: ['fr'] }], text: 'Décision.' },
      artifacts: { version: 1, model: 'test-model', createdAt: 20, title: 'Titre', summary: 'Résumé', keyPoints: ['Point'], decisions: [{ id: 'decision-1', text: 'Décision.', sourceSegmentIndexes: [0] }], actions: [{ id: 'action-1', text: 'Agir.', owner: null, dueDate: null, status: 'open', sourceSegmentIndexes: [0] }] },
      consent: { version: 1, meetingId: 'meeting-1', createdAt: 1, recording: { granted: true, purpose: 'local_recording_and_postmeeting_pack', revokedAt: null }, shadow: { coachFramesPersisted: false, separateOptInRequired: true }, remoteProcessing: { provider: 'openai', audioTranscription: true, transcriptArtifactGeneration: true }, retention: { policy: 'until_manual_deletion' } },
    })
    expect(path).toBe(join(directory, 'pack.json'))
    for (const file of ['pack.json', 'consent.json', 'summary.md', 'actions.json', 'decisions.json', 'transcript/final.json', 'transcript/final.md']) expect(existsSync(join(directory, file))).toBe(true)
    expect(readFileSync(join(directory, 'summary.md'), 'utf8')).toContain('segments 0')
    expect(statSync(join(directory, 'pack.json')).mode & 0o777).toBe(0o600)
    expect(service.read(directory).manifest?.privacy.coachFramesPersisted).toBe(false)
  })
})
