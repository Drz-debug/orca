// Telling a person once that how bots work is theirs to change: a card for who already used workers or
// items when the choices came, else a sentence from the bot at the first of each. Kept per computer.
import * as z from 'zod'
import { lazyZodSchema } from '../../schema/lazy-zod-schema'
import type { BotWorkChoices } from './bot-work-choices'

export type BotWorkTopic = keyof BotWorkChoices
export const BOT_WORK_TOPICS = ['codeWork', 'questions'] as const satisfies readonly BotWorkTopic[]

/** `card`: owed the card. A list: the topics already told. Absent until the computer decides. */
export const BotWorkIntroSchema = lazyZodSchema(() =>
  z.union([z.literal('card'), z.array(z.enum(BOT_WORK_TOPICS))])
)
export type BotWorkIntro = z.infer<typeof BotWorkIntroSchema>

/** One person's computers together: whether the card is due, and what each has yet to hear was told. */
export function mergeBotWorkIntros<K>(hosts: ReadonlyMap<K, BotWorkIntro>): {
  card: boolean
  owed: Map<K, BotWorkTopic[]>
} {
  const states = [...hosts.values()]
  const told = BOT_WORK_TOPICS.filter((topic) =>
    states.some((state) => state !== 'card' && state.includes(topic))
  )
  const owed = new Map<K, BotWorkTopic[]>()
  for (const [host, state] of hosts) {
    if (told.length > 0 && (state === 'card' || state.length < told.length)) {
      owed.set(host, told)
    }
  }
  return { card: told.length === 0 && states.includes('card'), owed }
}

const LINKS: Readonly<Record<BotWorkTopic, string>> = {
  codeWork: 'bot-settings:code-work',
  questions: 'bot-settings:questions'
}

/** The link a bot gives to one of the settings; the only targets `botWorkTopicOfLink` knows. */
export const botWorkSettingsLink = (topic: BotWorkTopic): string =>
  `[Bot settings](${LINKS[topic]})`

export const botWorkTopicOfLink = (target: string | null | undefined): BotWorkTopic | null =>
  BOT_WORK_TOPICS.find((topic) => LINKS[topic] === target) ?? null

/** `text` for a place where these links can't open: their words alone. */
export const withoutBotWorkSettingsLinks = (text: string): string =>
  text.replace(/\[([^\]]+)\]\(bot-settings:(?:code-work|questions)\)/g, '$1')
