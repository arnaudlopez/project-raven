import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { requestScreenRecordingFromGate } from '../../renderer/src/lib/macosPermissionRequests'

describe('packaged macOS permissions', () => {
  it('signs the app and inherited helper binaries with audio-input access', () => {
    const entitlements = readFileSync(
      resolve(process.cwd(), 'build/entitlements.raven.mac.plist'),
      'utf8',
    )

    expect(entitlements).toContain('<key>com.apple.security.device.audio-input</key>')
    expect(entitlements).toMatch(
      /<key>com\.apple\.security\.device\.audio-input<\/key>\s*<true\/>/,
    )
  })

  it('crosses the real ScreenCaptureKit request path from the runtime gate', async () => {
    const result = {
      granted: false,
      status: 'denied',
      promptAttempted: true,
      requiresRelaunch: true,
      preferencesOpened: true,
    }
    const permissionsRequestScreenRecording = vi.fn().mockResolvedValue(result)

    await expect(
      requestScreenRecordingFromGate({ permissionsRequestScreenRecording }),
    ).resolves.toEqual(result)
    expect(permissionsRequestScreenRecording).toHaveBeenCalledOnce()
  })
})
