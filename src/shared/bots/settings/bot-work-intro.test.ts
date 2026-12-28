import { expect, it } from 'vitest'
import { withoutBotWorkSettingsLinks } from './bot-work-intro'

// Every message to a chat app passes here on the main thread; a quadratic pattern froze it for seconds.
it('takes the settings links out of a very long text without freezing', () => {
  const brackets = '['.repeat(150_000)
  expect(withoutBotWorkSettingsLinks(`[Bot settings](bot-settings:questions) ${brackets}`)).toBe(
    `Bot settings ${brackets}`
  )
}, 5_000)
