import type { RecordingFinalization } from '../postmeeting/types'
import type { ConsentLedgerEntry } from './types'

export class ConsentLedger {
  constructor(private readonly now: () => number = Date.now) {}

  create(recording: RecordingFinalization): ConsentLedgerEntry {
    return {
      version: 1,
      meetingId: recording.meetingId,
      createdAt: this.now(),
      recording: {
        granted: true,
        purpose: 'local_recording_and_postmeeting_pack',
        revokedAt: null,
      },
      shadow: {
        coachFramesPersisted: false,
        separateOptInRequired: true,
      },
      remoteProcessing: {
        provider: 'openai',
        audioTranscription: true,
        transcriptArtifactGeneration: true,
      },
      retention: { policy: 'until_manual_deletion' },
    }
  }
}
