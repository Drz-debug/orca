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
  const tip = questions.needsYouTip(advice?.tip ?? null)
  const codes = advice?.codes ?? []
  const asks = posted && !codes.some((code) => code === 'no_ask' || code === 'no_question')
  const intro = asks ? await prepareBotWorkIntroTip(runtime, writer, 'questions') : null
  return {
    ...result,
    // The CLI drops or swaps a tip by its code, so one that isn't the advice's own names none.
    ...(tip ? { advice: { codes: tip === advice?.tip ? codes : [], tip } } : {}),
    ...(intro?.take() ? { intro: intro.tip } : {})
  }
}
