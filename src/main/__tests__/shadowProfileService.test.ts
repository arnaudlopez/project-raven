import { mkdtemp, readFile } from 'fs/promises'
import { tmpdir } from 'os'
import { join } from 'path'
import { describe, expect, it } from 'vitest'
import { compileCardPolicyInstructions, ShadowProfileService } from '../meeting/shadowProfileService'

describe('ShadowProfileService', () => {
  it('persists a generalist seven-card profile and versions user edits', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'raven-shadow-profile-'))
    const filePath = join(directory, 'profile.json')
    const service = new ShadowProfileService({ filePath, now: () => new Date('2026-08-03T13:00:00.000Z') })
    const initial = await service.get()
    expect(initial.cardPolicies.map((policy) => policy.type)).toEqual(['SAY_NOW', 'ANSWER', 'ASK', 'STEER', 'WATCH', 'CONTEXT', 'NEXT'])
    expect(initial.cardPolicies.find((policy) => policy.type === 'STEER')?.enabled).toBe(false)

    const saved = await service.save({
      ...initial,
      mission: 'Aider Arnaud pendant son échange avec Samuel.',
      cardPolicies: initial.cardPolicies.map((policy) => policy.type === 'ASK' ? { ...policy, objective: 'Clarifier les critères de succès.' } : policy),
    })
    expect(saved.revision).toBe(2)
    expect(JSON.parse(await readFile(filePath, 'utf8'))).toEqual(saved)
    const instructions = compileCardPolicyInstructions(saved)
    expect(instructions).toContain('Aider Arnaud')
    expect(instructions).toContain('Clarifier les critères de succès')
    expect(instructions).toContain('TYPES DÉSACTIVÉS: STEER')
  })
})
