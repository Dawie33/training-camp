import { buildWodLookupPrompt, buildWodTextPrompt } from './wod-extraction.prompt'

describe('wod-extraction.prompt', () => {
  it('texte libre : transmet le texte et demande une extraction fidèle', () => {
    const { system, user } = buildWodTextPrompt('AMRAP 20 : 5 pull-ups')
    expect(system).toContain('sans inventer')
    expect(user).toContain('---\nAMRAP 20 : 5 pull-ups\n---')
  })

  it('recherche par nom : autorise l’IA à répondre UNKNOWN_WOD', () => {
    const { user } = buildWodLookupPrompt('Fran')
    expect(user).toContain('"Fran"')
    expect(user).toContain('UNKNOWN_WOD')
  })

  it('détails fournis : les transmet sans demander de recherche', () => {
    const { user } = buildWodLookupPrompt('Open 26.1', '3 rounds for time')
    expect(user).toContain('3 rounds for time')
    expect(user).not.toContain('UNKNOWN_WOD')
  })
})
