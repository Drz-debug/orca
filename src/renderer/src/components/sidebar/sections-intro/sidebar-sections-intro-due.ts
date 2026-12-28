// Which first-run surfaces the sidebar sections intro waits for, and whether it is itself waiting:
// the bottom-left cards take their turn by these.
import type { AppState } from '@/store/types'
import { sidebarPreviewActive } from '../../../../../shared/settings/sidebar-sections-intro'

export const SIDEBAR_SECTIONS_INTRO_BLOCKERS = [
  'activeContextualTourId',
  'activeModal',
  'appRailIntroStage',
  'worktreeCardsIntroChoice',
  'worktreeCardsMinimalDisplayIntroOpen'
] as const

export function sidebarSectionsIntroBlocked(
  state: Pick<AppState, (typeof SIDEBAR_SECTIONS_INTRO_BLOCKERS)[number]>
): boolean {
  return (
    state.activeContextualTourId !== null ||
    state.activeModal !== 'none' ||
    state.appRailIntroStage !== null ||
    state.worktreeCardsIntroChoice !== null ||
    state.worktreeCardsMinimalDisplayIntroOpen
  )
}

export function sidebarSectionsIntroDue(settings: AppState['settings']): boolean {
  return (
    sidebarPreviewActive(settings?.sidebarSectionsIntro) ||
    (settings?.sidebarSectionsIntro === 'ready' &&
      settings.showProjectsSection === undefined &&
      settings.showBotsSection === undefined &&
      settings.showThreadsSection === undefined)
  )
}
