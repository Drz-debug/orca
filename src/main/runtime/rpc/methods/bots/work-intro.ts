// Whether this computer's owner still has to hear that how bots work is theirs to change, and the
// bot's sentence that says so (see bot-work-intro.ts in shared).
import type { Bot } from '#shared/bot-types'
import { isBotGroupMemberSession } from '#shared/bots/groups/bot-group'
import { botWorkChoiceTexts } from '#shared/bots/settings/bot-work-choice-texts'
import type { BotWorkIntro, BotWorkTopic } from '#shared/bots/settings/bot-work-intro'
import type { OrcaRuntimeService } from '../../../orca-runtime'
import { readBotTurn } from '../orchestration/messaging/bot-turn-read'
import type { BotItemWriter } from './items/items-caller'

const readIntro = (runtime: OrcaRuntimeService): BotWorkIntro | undefined =>
  runtime.requireStore().getSettings().botWorkIntro

/** Decided once: the card for an owner whose bot already used a worker or an item. */
export async function decideBotWorkIntro(
  runtime: OrcaRuntimeService,
  bots: readonly Bot[]
): Promise<BotWorkIntro | undefined> {
  try {
    const saved = readIntro(runtime)
    if (saved) {
      return saved
    }
    const started = await Promise.all(bots.map(({ id }) => runtime.botWork.hasStarted(id)))
    const hasItem = bots.length > 0 ? await runtime.botItems.numbers.known() : () => false
    if (!hasItem) {
      return undefined
    }
    // Another call may have decided while this one read.
    if (!readIntro(runtime)) {
      const botWorkIntro = started.includes(true) || hasItem(1) ? 'card' : []
      runtime.requireStore().updateSettings?.({ botWorkIntro }, { notifyListeners: true })
    }
    return readIntro(runtime)
  } catch (error) {
    console.warn('[bots] could not decide the work settings intro', error)
    return undefined
  }
}

/** The sentence `bot` owes about `topic`; `take` wins it for one answer. Null when nothing is owed. */
export async function prepareBotWorkIntroTip(
  runtime: OrcaRuntimeService,
  writer: BotItemWriter,
  topic: BotWorkTopic
): Promise<{ tip: string; take: () => boolean } | null> {
  const tip = botWorkChoiceTexts(runtime.bots.workChoices(writer.bot))[topic].introTip
  if (tip === null) {
    return null
  }
  const owed = (state: BotWorkIntro | undefined): state is BotWorkTopic[] =>
    Array.isArray(state) && !state.includes(topic)
  const intro = await decideBotWorkIntro(runtime, runtime.bots.list())
  if (!owed(intro) || !(await answersOwnerInOrca(runtime, writer))) {
    return null
  }
  const take = () => {
    const now = readIntro(runtime)
    if (!owed(now)) {
      return false
    }
    runtime
      .requireStore()
      .updateSettings?.({ botWorkIntro: [...now, topic] }, { notifyListeners: true })
    return true
  }
  return { tip, take }
}

/** Whether the owner asked the running turn in their own chat in Orca: only there does the
 *  sentence's link open. Each check names what is allowed, so a place Orca can't tell is not. */
async function answersOwnerInOrca(
  runtime: OrcaRuntimeService,
  { sessionId, actor }: BotItemWriter
): Promise<boolean> {
  if ([sessionId, actor.chatId].some(isBotGroupMemberSession)) {
    return false
  }
  const { turn, triggeredBy } = await readBotTurn(runtime, runtime.getOrchestrationDb(), sessionId)
  // No person's message opened the running turn: a chat app may never get its answer.
  if (turn.rootItemId === null || turn.readBack) {
    return false
  }
  if (turn.automationRun || triggeredBy || turn.requestIds.length > 0) {
    return false
  }
  if (turn.typedByAnother || turn.sentByAgentCli) {
    return false
  }
  const link = runtime.getExternalConversationSeam()?.linkForSession(sessionId)
  return (
    turn.askers.length > 0 &&
    turn.askers.every((asker) => asker.kind === 'owner') &&
    // What the owner types into a thread's chat can post to that thread.
    (!link || link.bot?.kind === 'bot-chat')
  )
}
