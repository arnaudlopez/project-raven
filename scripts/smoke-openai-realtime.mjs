#!/usr/bin/env node

import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const projectRoot = resolve(import.meta.dirname, '..')
const liveTestArguments = [
  'node_modules/vitest/vitest.mjs',
  'run',
  'src/main/__tests__/openAIRealtimeLive.test.ts',
]

function localKey() {
  const path = join(projectRoot, '.env.local')
  if (!existsSync(path)) return ''
  const mode = statSync(path).mode & 0o777
  if ((mode & 0o077) !== 0) {
    console.error('.env.local is too permissive. Run chmod 600 .env.local before the live smoke.')
    process.exit(2)
  }
  const line = readFileSync(path, 'utf8')
    .split(/\r?\n/)
    .find((entry) => /^\s*OPENAI_API_KEY\s*=/.test(entry))
  if (!line) return ''
  const value = line.slice(line.indexOf('=') + 1).trim()
  if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
    return value.slice(1, -1).trim()
  }
  return value
}

function runLiveTest(apiKey) {
  return spawnSync(process.execPath, liveTestArguments, {
    cwd: projectRoot,
    env: { ...process.env, OPENAI_API_KEY: apiKey, OPENAI_LIVE_TEST: '1' },
    stdio: 'inherit',
  }).status ?? 1
}

function runWithRavenSecureStorage() {
  if (process.platform !== 'darwin') return 2

  const electronExecutable = join(
    projectRoot,
    'node_modules',
    'electron',
    'dist',
    'Electron.app',
    'Contents',
    'MacOS',
    'Electron',
  )
  if (!existsSync(electronExecutable)) return 2

  const temporaryDirectory = mkdtempSync(join(tmpdir(), 'raven-realtime-key-bridge-'))
  const bridgePath = join(temporaryDirectory, 'bridge.cjs')
  const electronStoreUrl = pathToFileURL(join(projectRoot, 'node_modules', 'electron-store', 'index.js')).href

  writeFileSync(bridgePath, `
const electron = require('electron')
const { app } = electron
const { spawnSync } = require('node:child_process')
const { createHash } = require('node:crypto')
const { hostname, userInfo } = require('node:os')
const { join } = require('node:path')

const projectRoot = ${JSON.stringify(projectRoot)}
const nodeExecutable = ${JSON.stringify(process.execPath)}
const testArguments = ${JSON.stringify(liveTestArguments)}
const electronStoreUrl = ${JSON.stringify(electronStoreUrl)}

// safeStorage derives the macOS Keychain service from app.getName(). The
// packaged app's embedded package.json names it "project-raven" (the visible
// productName is still Raven), while this bridge runs via Electron.app. Match
// that internal name before Electron becomes ready so both processes use the
// same Keychain item.
app.setName('project-raven')
app.setPath('userData', join(app.getPath('appData'), 'project-raven'))
// Accessing the safeStorage export initializes its native Keychain backend, so
// do it only after the product name has been set.
const { safeStorage } = electron

app.whenReady().then(async () => {
  let exitCode = 2
  try {
    const { default: Store } = await import(electronStoreUrl)
    const machineId = \`${'${hostname()}-${userInfo().username}-raven-v1'}\`
    const encryptionKey = createHash('sha256').update(machineId).digest('hex').slice(0, 32)
    const store = new Store({ name: 'raven-config', encryptionKey })
    const encryptedKey = store.get('openaiApiKey')

    if (typeof encryptedKey !== 'string' || !encryptedKey || !safeStorage.isEncryptionAvailable()) {
      process.stderr.write('No OpenAI key is configured in Raven secure storage.\\n')
      app.exit(2)
      return
    }

    let apiKey = ''
    try {
      apiKey = safeStorage.decryptString(Buffer.from(encryptedKey, 'base64')).trim()
    } catch {
      process.stderr.write('The OpenAI key in Raven secure storage could not be decrypted.\\n')
      app.exit(2)
      return
    }

    if (!apiKey) {
      process.stderr.write('No OpenAI key is configured in Raven secure storage.\\n')
      app.exit(2)
      return
    }

    const result = spawnSync(nodeExecutable, testArguments, {
      cwd: projectRoot,
      env: { ...process.env, OPENAI_API_KEY: apiKey, OPENAI_LIVE_TEST: '1' },
      stdio: 'inherit',
    })
    apiKey = ''
    exitCode = result.status ?? 1
  } catch (error) {
    process.stderr.write(\`Secure key bridge failed: \${error instanceof Error ? error.message : String(error)}\\n\`)
    exitCode = 1
  }
  app.exit(exitCode)
})
`)

  try {
    const result = spawnSync(electronExecutable, [bridgePath], {
      cwd: projectRoot,
      env: {
        ...process.env,
        OPENAI_API_KEY: '',
        OPENAI_LIVE_TEST: '',
      },
      stdio: 'inherit',
    })
    return result.status ?? 1
  } finally {
    rmSync(temporaryDirectory, { recursive: true, force: true })
  }
}

const apiKey = process.env.OPENAI_API_KEY?.trim() || localKey()
if (apiKey) {
  process.exit(runLiveTest(apiKey))
}

const secureStorageStatus = runWithRavenSecureStorage()
if (secureStorageStatus === 2) {
  console.error('The live smoke was not started. Save the OpenAI key in Raven Settings; never paste it into chat or logs.')
}
process.exit(secureStorageStatus)
