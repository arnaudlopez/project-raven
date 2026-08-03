#!/usr/bin/env node

import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

if (process.platform !== 'darwin') {
  console.error('Packaged AEC smoke is macOS-only.')
  process.exit(2)
}

const projectRoot = resolve(import.meta.dirname, '..')
const packageJson = JSON.parse(readFileSync(join(projectRoot, 'package.json'), 'utf8'))
const appPath = join(projectRoot, 'release', packageJson.version, 'mac-arm64', 'Raven.app')
const executable = join(appPath, 'Contents', 'MacOS', 'Raven')
const resources = join(appPath, 'Contents', 'Resources')
const addon = join(resources, 'raven-aec.node')
const pluginDirectory = join(resources, 'gstreamer-1.0')
const libraryDirectory = join(resources, 'lib')

for (const requiredPath of [executable, addon, pluginDirectory, libraryDirectory]) {
  if (!existsSync(requiredPath)) {
    console.error(`Packaged AEC smoke prerequisite is missing: ${requiredPath}`)
    process.exit(1)
  }
}

const forbiddenLink = /\/(?:opt\/homebrew|usr\/local|Library\/Frameworks\/GStreamer\.framework)/
const binaries = [
  addon,
  ...execFileSync('/usr/bin/find', [pluginDirectory, libraryDirectory, '-type', 'f'], { encoding: 'utf8' })
    .split('\n')
    .filter(Boolean),
]

for (const binary of binaries) {
  const links = execFileSync('/usr/bin/otool', ['-L', binary], { encoding: 'utf8' })
  const loadCommands = execFileSync('/usr/bin/otool', ['-l', binary], { encoding: 'utf8' })
  if (forbiddenLink.test(`${links}\n${loadCommands}`)) {
    console.error(`Packaged native binary retains a machine-local link: ${binary}`)
    process.exit(1)
  }
}

const temporaryDirectory = mkdtempSync(join(tmpdir(), 'raven-aec-smoke-'))
const probeScript = join(temporaryDirectory, 'probe.cjs')
const registryPath = join(temporaryDirectory, 'registry.bin')

writeFileSync(probeScript, `
const { join } = require('node:path')
const resources = process.argv[2]
const addon = require(join(resources, 'raven-aec.node'))
addon.init(join(resources, 'gstreamer-1.0'))
const stats = addon.getStats()
if (!stats || typeof stats.driftMs !== 'number') {
  throw new Error('AEC initialized without exposing health statistics')
}
addon.destroy()
process.stdout.write(JSON.stringify({ initialized: true, outputAudio: false }))
`)

try {
  const result = spawnSync(executable, [probeScript, resources], {
    cwd: temporaryDirectory,
    encoding: 'utf8',
    timeout: 30_000,
    env: {
      ...process.env,
      ELECTRON_RUN_AS_NODE: '1',
      GST_PLUGIN_SYSTEM_PATH_1_0: pluginDirectory,
      GST_PLUGIN_PATH_1_0: pluginDirectory,
      GST_REGISTRY_1_0: registryPath,
    },
  })

  if (result.error) throw result.error
  if (result.status !== 0) {
    throw new Error(`Packaged AEC probe exited ${result.status}: ${(result.stderr || '').trim().slice(-2000)}`)
  }

  const proof = JSON.parse(result.stdout)
  if (proof.initialized !== true || proof.outputAudio !== false) {
    throw new Error('Packaged AEC probe returned an invalid proof')
  }

  console.log('Packaged AEC smoke passed: addon and webrtcdsp initialized from Raven.app resources.')
} finally {
  rmSync(temporaryDirectory, { recursive: true, force: true })
}
