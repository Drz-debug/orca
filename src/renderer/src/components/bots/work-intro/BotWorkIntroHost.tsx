import { Suspense, useEffect, useState } from 'react'
import { isPairedWebClientWindow } from '@/app-shell/chrome/desktop-window-chrome'
import { lazyWithRetry as lazy } from '@/app-shell/startup/lazy-with-retry'
import {
  sidebarSectionsIntroBlocked,
  SIDEBAR_SECTIONS_INTRO_BLOCKERS,
  sidebarSectionsIntroDue
} from '@/components/sidebar/sections-intro/sidebar-sections-intro-due'
import { useBotsEnabled, useBotWorkIntros } from '@/lib/bot-catalog'
import { botHostTarget } from '@/lib/bot-hosts'
import { openBotWorkSettings } from '@/lib/bots/settings/bot-settings-open'
import { useNotificationCardStackOccupied } from '@/lib/notifications/notification-card-layout-vars'
import { callRuntimeRpc } from '@/runtime/rpc/calls/runtime-rpc-call'
import { useAppStoreFields } from '@/store/use-app-store-keys'
import {
  BOT_WORK_TOPICS,
  mergeBotWorkIntros,
  type BotWorkTopic
} from '../../../../../shared/bots/settings/bot-work-intro'
import {
  LOCAL_EXECUTION_HOST_ID,
  type ExecutionHostId
} from '../../../../../shared/execution-host/execution-host'

const BotWorkIntroCard = lazy(() =>
  import('./BotWorkIntroCard').then((module) => ({ default: module.BotWorkIntroCard }))
)

// A failed write leaves the card owed, so it is offered again at the next start.
function saveTold(hostId: ExecutionHostId, told: readonly BotWorkTopic[]): void {
  void callRuntimeRpc(botHostTarget(hostId), 'settings.update', { botWorkIntro: told }).catch(
    (error: unknown) => console.warn('Failed to save what was told of bot work settings:', error)
  )
}

/** The one-time card on how bots work, after every other notice; mounted once in the main window. */
export function BotWorkIntroHost({ onboarded }: { onboarded: boolean }): React.JSX.Element | null {
  const intros = useBotWorkIntros()
  const [closed, setClosed] = useState(false)
  const stackOccupied = useNotificationCardStackOccupied()
  const blocked = useAppStoreFields(
    [...SIDEBAR_SECTIONS_INTRO_BLOCKERS, 'settings'],
    (state) => sidebarSectionsIntroBlocked(state) || sidebarSectionsIntroDue(state.settings)
  )
  const botsEnabled = useBotsEnabled()
  // Said on one computer, a sentence isn't said again on the person's others.
  useEffect(() => {
    for (const [hostId, told] of mergeBotWorkIntros(intros).owed) {
      saveTold(hostId, told)
    }
  }, [intros])
  const due = mergeBotWorkIntros(intros).card && botsEnabled && !isPairedWebClientWindow()
  if (!due || closed || !onboarded || blocked || stackOccupied) {
    return null
  }
  const close = (): void => {
    setClosed(true)
    for (const hostId of intros.keys()) {
      saveTold(hostId, BOT_WORK_TOPICS)
    }
  }
  return (
    <Suspense fallback={null}>
      <BotWorkIntroCard
        onKeep={close}
        onOpenSettings={() => {
          close()
          const used = [...intros].find(([, intro]) => intro === 'card')
          openBotWorkSettings(
            intros.get(LOCAL_EXECUTION_HOST_ID) === 'card' || !used
              ? LOCAL_EXECUTION_HOST_ID
              : used[0]
          )
        }}
      />
    </Suspense>
  )
}
