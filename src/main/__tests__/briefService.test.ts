import { mkdtemp, readFile } from 'fs/promises'
import { tmpdir } from 'os'
import { join } from 'path'
import { describe, expect, it } from 'vitest'
import { BriefService, compileStableMeetingInstructions } from '../meeting/briefService'

describe('BriefService', () => {
  it('creates, normalizes and atomically versions the general meeting brief', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'raven-brief-'))
    const filePath = join(directory, 'brief.json')
    const service = new BriefService({ filePath, now: () => new Date('2026-08-02T20:00:00.000Z') })
    const initial = await service.get()
    expect(initial).toMatchObject({ version: 2, revision: 1, narrative: expect.any(String), objective: expect.any(String) })

    const saved = await service.save({
      ...initial,
      objective: 'Décider de la prochaine étape',
      expectedOutcomes: ['Une décision'],
      identity: { ...initial.identity, role: 'Décideur', constraints: ['Budget inconnu'] },
    })
    expect(saved).toMatchObject({ revision: 2, objective: 'Décider de la prochaine étape' })
    expect(JSON.parse(await readFile(filePath, 'utf8'))).toEqual(saved)
    expect(compileStableMeetingInstructions(saved)).toContain('Décider de la prochaine étape')
    expect(compileStableMeetingInstructions(saved)).toContain('Budget inconnu')
  })
})
