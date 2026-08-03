export interface ScreenRecordingRequestResult {
  granted: boolean
  status: string
  promptAttempted: boolean
  requiresRelaunch: boolean
  preferencesOpened: boolean
}

interface ScreenRecordingPermissionApi {
  permissionsRequestScreenRecording: () => Promise<ScreenRecordingRequestResult>
}

/**
 * Keep the runtime permission gate on the same request path as onboarding.
 * Opening System Settings alone does not register Raven with macOS TCC: the
 * main process must first touch ScreenCaptureKit through Electron.
 */
export async function requestScreenRecordingFromGate(
  api: ScreenRecordingPermissionApi,
): Promise<ScreenRecordingRequestResult> {
  return api.permissionsRequestScreenRecording()
}
