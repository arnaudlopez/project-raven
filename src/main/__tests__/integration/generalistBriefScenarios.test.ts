import { describe, expect, it } from 'vitest'
import { compileStableMeetingInstructions } from '../../meeting/briefService'
import { createDefaultMeetingBrief } from '../../meeting/types'

describe('generalist brief scenarios', () => {
  for (const fixture of [
    { name: 'commercial', objective: 'Comprendre les besoins et convenir de la suite', role: 'Conseiller' },
    { name: 'entretien', objective: 'Évaluer mutuellement l’adéquation', role: 'Candidat' },
    { name: 'projet', objective: 'Arbitrer les dépendances et prochaines actions', role: 'Responsable de projet' },
  ]) {
    it(`uses the same engine contract for the ${fixture.name} fixture`, () => {
      const brief = createDefaultMeetingBrief('2026-08-02T20:00:00.000Z')
      brief.objective = fixture.objective
      brief.identity.role = fixture.role
      const prompt = compileStableMeetingInstructions(brief)
      expect(prompt).toContain(fixture.objective)
      expect(prompt).toContain(`rôle=${fixture.role}`)
      expect(prompt).toContain('Adapte-toi exclusivement au brief')
      expect(prompt).not.toMatch(/if.*commercial|switch.*entretien|case.*projet/i)
    })
  }
})
