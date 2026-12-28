// A worker start's own part of telling an owner that who does code work is theirs to change.
import { BotItemError } from '../../../../../../bots/items/bot-item-error'
import { sessionCallerOf } from '../../../../../orchestration/addressing/orchestration-caller-identity'
import type { RpcContext } from '../../../../core'
import { itemsWriter } from '../../../bots/items/items-caller'
import { prepareBotWorkIntroTip } from '../../../bots/work-intro'
import { withCodeWorkTipNext } from '../../receipt-next'

type TipContext = Pick<RpcContext, 'runtime' | 'orchestrationCaller'>

/** Call before the start, whose own work record would read as an earlier one. */
export async function prepareCodeWorkTip({
  runtime,
  orchestrationCaller
}: TipContext): Promise<(receipt: unknown) => unknown> {
  const sessionId = sessionCallerOf(orchestrationCaller)?.sessionId
  const writer = sessionId ? ownChat(runtime, sessionId) : null
  const intro = writer
    ? await prepareBotWorkIntroTip(runtime, writer, 'codeWork').catch((error: unknown) => {
        console.warn('[bots] the code work tip failed', error)
        return null
      })
    : null
  return (receipt) => (intro ? withCodeWorkTipNext(receipt, intro.tip, intro.take) : receipt)
}

/** Null for a worker, a background run and anyone's own agent. */
function ownChat(runtime: TipContext['runtime'], sessionId: string) {
  try {
    return itemsWriter(sessionId, { runtime, pairedDeviceId: undefined })
  } catch (error) {
    if (error instanceof BotItemError) {
      return null
    }
    throw error
  }
}
