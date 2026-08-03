import { constants as fsConstants } from 'node:fs'
import { access, mkdtemp, readFile, readdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { spawn } from 'node:child_process'

if (process.platform !== 'darwin') {
  throw new Error('The packaged application smoke test only runs on macOS.')
}

const packageJson = JSON.parse(await readFile(resolve('package.json'), 'utf8'))
const releaseRoot = resolve('release', packageJson.version)
const candidates = (await readdir(releaseRoot, { withFileTypes: true }))
  .filter((entry) => entry.isDirectory() && entry.name.startsWith('mac'))
  .map((entry) => join(releaseRoot, entry.name, 'Raven.app', 'Contents', 'MacOS', 'Raven'))

if (candidates.length !== 1) {
  throw new Error(`Expected exactly one packaged Raven executable, found ${candidates.length}.`)
}

const executable = candidates[0]
await access(executable, fsConstants.X_OK)

const appPath = resolve(executable, '..', '..', '..')
const audioCaptureHelper = join(appPath, 'Contents', 'Resources', 'swift', 'audiocapture')
await access(audioCaptureHelper, fsConstants.X_OK)

for (const signedTarget of [appPath, audioCaptureHelper]) {
  const entitlementCheck = await new Promise((resolveCheck, rejectCheck) => {
    const codesign = spawn('/usr/bin/codesign', ['-d', '--entitlements', ':-', signedTarget], {
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    let codesignOutput = ''
    codesign.stdout.on('data', (chunk) => { codesignOutput += chunk.toString() })
    codesign.stderr.on('data', (chunk) => { codesignOutput += chunk.toString() })
    codesign.once('error', rejectCheck)
    codesign.once('exit', (code) => resolveCheck({ code, output: codesignOutput }))
  })

  if (
    entitlementCheck.code !== 0
    || !entitlementCheck.output.includes('com.apple.security.device.audio-input')
  ) {
    throw new Error(`Audio-input entitlement is missing from packaged target: ${signedTarget}`)
  }
}

const userDataDir = await mkdtemp(join(tmpdir(), 'raven-package-smoke-'))
let output = ''
let child

try {
  child = spawn(executable, [`--user-data-dir=${userDataDir}`], {
    env: {
      ...process.env,
      ELECTRON_ENABLE_LOGGING: '1',
      RAVEN_MODE: 'free',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  })

  const appendOutput = (chunk) => {
    output = `${output}${chunk.toString()}`.slice(-8000)
  }
  child.stdout.on('data', appendOutput)
  child.stderr.on('data', appendOutput)

  const earlyExit = new Promise((_, reject) => {
    child.once('exit', (code, signal) => {
      reject(new Error(`Packaged app exited before the smoke window (code=${code}, signal=${signal}).\n${output}`))
    })
    child.once('error', reject)
  })

  await Promise.race([
    new Promise((resolveDelay) => setTimeout(resolveDelay, 5000)),
    earlyExit,
  ])

  console.log(`Packaged app stayed alive for the smoke window: ${executable}`)
} finally {
  if (child && child.exitCode === null) {
    child.kill('SIGTERM')
    await Promise.race([
      new Promise((resolveExit) => child.once('exit', resolveExit)),
      new Promise((resolveDelay) => setTimeout(resolveDelay, 3000)),
    ])
    if (child.exitCode === null) child.kill('SIGKILL')
  }
  await rm(userDataDir, { recursive: true, force: true })
}
