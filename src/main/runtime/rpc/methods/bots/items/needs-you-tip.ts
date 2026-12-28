// What a Needs you write prints under its item.
import type { BotItemAsk } from '#shared/bots/items/bot-item-ask'
import { botItemAskAdvice } from '#shared/bots/items/bot-item-ask-advice'
import { botWorkChoiceTexts } from '#shared/bots/settings/bot-work-choice-texts'
import type { RpcContext } from '../../../core'
import { prepareBotWorkIntroTip } from '../work-intro'
import type { BotItemWriter } from './items-caller'
import type { writeResult } from './write-support'

type WriteResult = Awaited<ReturnType<typeof writeResult>>

/** Tips back to the bot: its ask may be hard to read (it is already posted as written), and once, that
 *  its owner can have questions in the chat instead. */
export async function withNeedsYouTip(
  { runtime }: Pick<RpcContext, 'runtime'>,
  writer: BotItemWriter,
  result: WriteResult,
  asked: { comment?: string; ask?: BotItemAsk; wrote: boolean }
): Promise<WriteResult> {
  if (result.advice) {
    return result
  }
  const posted = result.eventId !== null && asked.wrote
  const advice = posted ? botItemAskAdvice(asked) : null
  const { questions } = botWorkChoiceTexts(runtime.bots.workChoices(writer.bot))
  const intro = posted
    ? await prepareBotWorkIntroTip(runtime, writer, 'questions').catch((error: unknown) => {
        console.warn('[bots] the questions tip failed', error)
        return null
      })
    : null
  const tip = questions.needsYouTip(advice?.tip ?? null)
  if (intro?.take()) {
    // Without codes: the CLI rewords a tip it has the code of, and would lose this one.
    return { ...result, advice: { codes: [], tip: tip ? `${tip} ${intro.tip}` : intro.tip } }
  }
  return tip ? { ...result, advice: { codes: advice?.codes ?? [], tip } } : result
}
