#!/usr/bin/env node

import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const projectRoot = resolve(import.meta.dirname, '..')
const liveTestFile = process.env.RAVEN_LIVE_TEST_FILE?.trim() || 'src/main/__tests__/openAIRealtimeCoachLive.test.ts'
const testArguments = ['node_modules/vitest/vitest.mjs', 'run', liveTestFile]

function localKey() {
  const path = join(projectRoot, '.env.local')
  if (!existsSync(path)) return ''
  if ((statSync(path).mode & 0o077) !== 0) {
    console.error('.env.local is too permissive. Run chmod 600 .env.local before the live smoke.')
    process.exit(2)
  }
  const line = readFileSync(path, 'utf8').split(/\r?\n/).find((entry) => /^\s*OPENAI_API_KEY\s*=/.test(entry))
  if (!line) return ''
  const value = line.slice(line.indexOf('=') + 1).trim()
  return ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'")))
    ? value.slice(1, -1).trim()
    : value
}

function run(apiKey) {
  return spawnSync(process.execPath, testArguments, {
    cwd: projectRoot,
    env: { ...process.env, OPENAI_API_KEY: apiKey, OPENAI_LIVE_TEST: '1' },
    stdio: 'inherit',
  }).status ?? 1
}

function runWithSecureStorage() {
  if (process.platform !== 'darwin') return 2
  const electron = join(projectRoot, 'node_modules/electron/dist/Electron.app/Contents/MacOS/Electron')
  if (!existsSync(electron)) return 2
  const temporaryDirectory = mkdtempSync(join(tmpdir(), 'raven-coach-key-bridge-'))
  const bridgePath = join(temporaryDirectory, 'bridge.cjs')
  const electronStoreUrl = pathToFileURL(join(projectRoot, 'node_modules/electron-store/index.js')).href
  writeFileSync(bridgePath, `
const { app } = require('electron')
const { spawnSync } = require('node:child_process')
const { createHash } = require('node:crypto')
const { hostname, userInfo } = require('node:os')
const { join } = require('node:path')
const projectRoot = ${JSON.stringify(projectRoot)}
const testArguments = ${JSON.stringify(testArguments)}
app.setName('project-raven')
app.setPath('userData', join(app.getPath('appData'), 'project-raven'))
const { safeStorage } = require('electron')
app.whenReady().then(async () => {
  let code = 2
  try {
    const { default: Store } = await import(${JSON.stringify(electronStoreUrl)})
    const key = createHash('sha256').update(hostname() + '-' + userInfo().username + '-raven-v1').digest('hex').slice(0, 32)
    const encrypted = new Store({ name: 'raven-config', encryptionKey: key }).get('openaiApiKey')
    if (typeof encrypted !== 'string' || !encrypted || !safeStorage.isEncryptionAvailable()) return app.exit(2)
    let apiKey = safeStorage.decryptString(Buffer.from(encrypted, 'base64')).trim()
    const result = spawnSync(${JSON.stringify(process.execPath)}, testArguments, {
      cwd: projectRoot,
      env: { ...process.env, OPENAI_API_KEY: apiKey, OPENAI_LIVE_TEST: '1' },
      stdio: 'inherit',
    })
    apiKey = ''
    code = result.status ?? 1
  } catch (error) {
    process.stderr.write('Secure key bridge failed: ' + (error instanceof Error ? error.message : String(error)) + '\\n')
    code = 1
  }
  app.exit(code)
})
`)
  try {
    return spawnSync(electron, [bridgePath], {
      cwd: projectRoot,
      env: { ...process.env, OPENAI_API_KEY: '', OPENAI_LIVE_TEST: '' },
      stdio: 'inherit',
    }).status ?? 1
  } finally {
    rmSync(temporaryDirectory, { recursive: true, force: true })
  }
}

const apiKey = process.env.OPENAI_API_KEY?.trim() || localKey()
if (apiKey) process.exit(run(apiKey))
const status = runWithSecureStorage()
if (status === 2) console.error('The coach live smoke was not started. Save the OpenAI key in Raven Settings; never paste it into chat or logs.')
process.exit(status)
