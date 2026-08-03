#!/usr/bin/env node
import { constants, accessSync, existsSync } from 'node:fs'
import { spawn } from 'node:child_process'
import { join } from 'node:path'

if (process.platform !== 'darwin') {
  console.error('The audio walkthrough is macOS-only.')
  process.exit(1)
}

const binary = join(
  process.cwd(),
  'src',
  'native',
  'swift',
  'AudioCapture',
  '.build',
  'release',
  'audiocapture',
)

if (!existsSync(binary)) {
  console.error('Swift audio helper absent. Run npm run build:swift first.')
  process.exit(1)
}
accessSync(binary, constants.X_OK)

if (process.env.MACOS_AUDIO_WALKTHROUGH !== '1') {
  console.log('Audio preflight passed: the Swift helper exists and is executable.')
  console.log('Set MACOS_AUDIO_WALKTHROUGH=1 to perform an 8-second, non-persistent frame-count walkthrough.')
  process.exit(0)
}

const child = spawn(binary, [], { stdio: ['ignore', 'pipe', 'pipe'] })
let parseBuffer = Buffer.alloc(0)
let microphoneFrames = 0
let systemFrames = 0
let malformed = false
let stderrTail = ''

child.stdout.on('data', (chunk) => {
  parseBuffer = Buffer.concat([parseBuffer, chunk])
  if (parseBuffer.byteLength > 10 * 1024 * 1024) {
    malformed = true
    parseBuffer = Buffer.alloc(0)
    return
  }
  while (parseBuffer.byteLength >= 5) {
    const source = parseBuffer[0]
    const length = parseBuffer.readUInt32LE(1)
    if (length > 2 * 1024 * 1024) {
      malformed = true
      parseBuffer = Buffer.alloc(0)
      return
    }
    if (parseBuffer.byteLength < 5 + length) return
    if (source === 0) systemFrames++
    else if (source === 1) microphoneFrames++
    else malformed = true
    // Payload bytes are discarded immediately and are never logged or stored.
    parseBuffer = parseBuffer.subarray(5 + length)
  }
})

child.stderr.on('data', (chunk) => {
  stderrTail = `${stderrTail}${chunk.toString('utf8')}`.slice(-2000)
})

const timeout = setTimeout(() => child.kill('SIGTERM'), 8000)
const exit = await new Promise((resolve) => child.once('exit', (code, signal) => resolve({ code, signal })))
clearTimeout(timeout)

if (malformed || microphoneFrames === 0 || systemFrames === 0) {
  const diagnostic = stderrTail.trim().replace(/[\r\n]+/g, ' | ')
  console.error(`Audio walkthrough failed: micFrames=${microphoneFrames}, systemFrames=${systemFrames}, malformed=${malformed}, exit=${JSON.stringify(exit)}${diagnostic ? `, diagnostic=${diagnostic}` : ''}`)
  process.exit(1)
}

console.log(`Audio walkthrough passed without persistence: micFrames=${microphoneFrames}, systemFrames=${systemFrames}.`)
