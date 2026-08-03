export interface ConsentLedgerEntry {
  version: 1
  meetingId: string
  createdAt: number
  recording: {
    granted: true
    purpose: 'local_recording_and_postmeeting_pack'
    revokedAt: number | null
  }
  shadow: {
    coachFramesPersisted: false
    separateOptInRequired: true
  }
  remoteProcessing: {
    provider: 'openai'
    audioTranscription: true
    transcriptArtifactGeneration: true
  }
  retention: {
    policy: 'until_manual_deletion'
  }
}
