import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { afterEach, describe, expect, it } from 'vitest'
import { RetentionService } from '../privacy/retentionService'

describe('RetentionService', () => {
  const roots: string[] = []
  afterEach(() => roots.splice(0).forEach((root) => rmSync(root, { recursive: true, force: true })))

  it('lists, exports and deletes only an exact confirmed meeting directory', () => {
    const base = mkdtempSync(join(tmpdir(), 'raven-retention-')); roots.push(base)
    const meeting = join(base, 'meeting-1'); mkdirSync(join(meeting, 'transcript'), { recursive: true })
    writeFileSync(join(meeting, 'postmeeting-job.json'), JSON.stringify({ version: 1, meetingId: 'meeting-1', state: 'completed', createdAt: 1, updatedAt: 2, attempts: 1, recording: { meetingId: 'meeting-1', directory: meeting, manifestPath: join(meeting, 'manifest.json'), assets: [], recovered: false, stopReason: 'USER_DISABLED' }, transcriptPath: join(meeting, 'transcript', 'final.json'), packPath: join(meeting, 'pack.json'), lastError: null }))
    writeFileSync(join(meeting, 'artifacts.json'), JSON.stringify({ title: 'Réunion sûre' }))
    writeFileSync(join(meeting, 'pack.json'), '{}'); writeFileSync(join(meeting, 'summary.md'), '# Résumé')
    const service = new RetentionService(base)
    expect(service.list()).toEqual([expect.objectContaining({ meetingId: 'meeting-1', title: 'Réunion sûre' })])
    expect(service.delete('meeting-1', false)).toBe(false)
    expect(service.delete('../meeting-1', true)).toBe(false)
    const exportBase = mkdtempSync(join(tmpdir(), 'raven-export-')); roots.push(exportBase)
    expect(service.export('meeting-1', exportBase)).toBe(join(exportBase, 'Raven-meeting-1'))
    expect(existsSync(join(exportBase, 'Raven-meeting-1', 'summary.md'))).toBe(true)
    expect(service.delete('meeting-1', true)).toBe(true)
    expect(existsSync(meeting)).toBe(false)
  })
})
