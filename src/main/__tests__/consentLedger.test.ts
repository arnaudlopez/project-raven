import { describe, expect, it } from 'vitest'
import { ConsentLedger } from '../privacy/consentLedger'

describe('ConsentLedger', () => {
  it('records Recording consent without silently persisting Shadow frames', () => {
    const ledger = new ConsentLedger(() => 123).create({
      meetingId: 'meeting-1', directory: '/tmp/meeting-1', manifestPath: '/tmp/meeting-1/manifest.json', assets: [], recovered: false, stopReason: 'USER_DISABLED',
    })
    expect(ledger.recording.granted).toBe(true)
    expect(ledger.shadow).toEqual({ coachFramesPersisted: false, separateOptInRequired: true })
    expect(ledger.remoteProcessing.provider).toBe('openai')
    expect(ledger.retention.policy).toBe('until_manual_deletion')
  })
})
