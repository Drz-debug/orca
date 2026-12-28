// Where a bot's settings view stands in each of its two hosts: the bot's right panel and Settings › Bots.
import { useEffect, useSyncExternalStore } from 'react'
import { translate } from '@/i18n/i18n'
import type { BotRef } from '@/lib/bot-hosts'
import type { BotWorkTopic } from '#shared/bots/settings/bot-work-intro'
import { LOCAL_EXECUTION_HOST_ID } from '#shared/execution-host/execution-host'
import { createListenerSet } from '../../../../../shared/collections/listener-set'

/** One drill-in of the view; the root has none. */
export type BotSettingsPage =
  | 'agent'
  | 'permissions'
  | 'computer'
  | 'look-around'
  | 'tidy-up'
  | 'soul'
  | 'memory'
  | 'connectors'
  | 'who-can-ask'
  | 'tools'
  | 'skills'
  | 'sharing'

export type BotSettingsHost = 'panel' | 'page'

/**
 * The bot a settings view names. Ids are random per host but can match across two, so a paired
 * server's bot carries its host; this computer's stays its bare id.
 */
export function botSettingsKey(bot: BotRef): string {
  return bot.hostId === LOCAL_EXECUTION_HOST_ID ? bot.id : `${bot.id}@${bot.hostId}`
}

/** The bot the host shows; `page` null is the root. `memoryTab` opens Memory on its History. */
export type BotSettingsPlace = {
  botKey: string
  page: BotSettingsPage | null
  memoryTab?: 'history'
  /** The root's row on how the bot works to light up, as a link named it. */
  lit?: BotWorkTopic
}

// As long as settings-target-highlight fades.
const LIT_MS = 3_000

let places: Record<BotSettingsHost, BotSettingsPlace | null> = { panel: null, page: null }
const listeners = createListenerSet()

/** Shows `place` in `host`; null closes the panel's view, or returns Settings to the Bots list. */
export function setBotSettingsPlace(host: BotSettingsHost, place: BotSettingsPlace | null): void {
  places = { ...places, [host]: place }
  listeners.notify()
}

export function readBotSettingsPlace(host: BotSettingsHost): BotSettingsPlace | null {
  return places[host]
}

/** The place `host` shows for this bot; null when it shows another bot or none. */
export function useBotSettingsPlace(host: BotSettingsHost, bot: BotRef): BotSettingsPlace | null {
  const place = useSyncExternalStore(listeners.subscribe, () => places[host])
  return place?.botKey === botSettingsKey(bot) ? place : null
}

/** The row lit in either host, and what puts it out again. */
export function useLitBotWorkTopic(bot: BotRef): BotWorkTopic | undefined {
  const panel = useBotSettingsPlace('panel', bot)
  const page = useBotSettingsPlace('page', bot)
  const lit = panel?.lit ?? page?.lit
  useEffect(() => {
    const timer = lit
      ? setTimeout(() => {
          places = {
            panel: places.panel && { ...places.panel, lit: undefined },
            page: places.page && { ...places.page, lit: undefined }
          }
          listeners.notify()
        }, LIT_MS)
      : undefined
    return () => clearTimeout(timer)
  }, [lit])
  return lit
}

export function botSettingsPageTitle(page: BotSettingsPage): string {
  switch (page) {
    case 'agent':
      return translate('bots.settingsView.agent', 'Agent and model')
    case 'permissions':
      return translate('settings.bots.permissions', 'Permissions')
    case 'computer':
      return translate('bots.settingsView.computer', 'Computer')
    case 'look-around':
      return translate('settings.bots.lookAround.title', 'Look around')
    case 'tidy-up':
      return translate('settings.bots.tidyUp.title', 'Memory upkeep')
    case 'soul':
      return translate('settings.bots.soul', 'Soul')
    case 'memory':
      return translate('settings.bots.memory', 'Memory')
    case 'connectors':
      return translate('settings.bots.connectors', 'Connectors')
    case 'who-can-ask':
      return translate('bots.settingsView.whoCanAsk', 'Who can ask')
    case 'tools':
      return translate('settings.bots.tools.title', 'Tools')
    case 'skills':
      return translate('settings.bots.skills.title', 'Skills')
    case 'sharing':
      return translate('bots.settingsView.sharing', 'Sharing')
  }
}
