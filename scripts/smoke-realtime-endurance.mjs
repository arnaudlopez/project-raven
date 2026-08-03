#!/usr/bin/env node

import { spawnSync } from 'node:child_process'
import { resolve } from 'node:path'

const projectRoot = resolve(import.meta.dirname, '..')
const result = spawnSync(process.execPath, [
  'node_modules/vitest/vitest.mjs',
  'run',
  'src/main/__tests__/integration/realtimeEndurance.test.ts',
], { cwd: projectRoot, stdio: 'inherit' })

process.exit(result.status ?? 1)
