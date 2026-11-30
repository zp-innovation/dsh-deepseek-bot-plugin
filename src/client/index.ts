import type { Context as ClientContext } from '@deepseek-ai/cordis'
import type { MainPanelId } from '@deepseek-ai/dsh-client-ui-layout/client'
import type {} from '@deepseek-ai/dsh-client-ui-sidebar/client'
import type {} from '@deepseek-ai/dsh-client-locale/client'
import type {} from '@deepseek-ai/dsh-client-ui-workspace/client'
import { BotPanelIcon } from './BotPanelIcon.tsx'
import { BotControlTowerPage, type BotControlTowerInjected } from './BotControlTowerPage.tsx'
import { en, NS, zh, type DeepSeekBotLocaleKey } from './locales.ts'
import { DEEPSEEK_BOT_CSS } from './styles.ts'

declare module '@deepseek-ai/dsh-client-ui-slots' {
  interface LocaleNamespaceMap {
    deepseekBot: DeepSeekBotLocaleKey
  }
}

export const PANEL_ID = 'deepseek-bot' as MainPanelId
export const inject = ['slots', 'locale', 'layout']

export function apply(ctx: ClientContext): void {
  ctx.effect(() => ctx.locale.register(NS, { zh, en }), 'deepseek-bot: locales')

  ctx.effect(() => {
    if (typeof document === 'undefined') return
    const id = 'deepseek-bot-styles'
    let style = document.getElementById(id) as HTMLStyleElement | null
    if (!style) {
      style = document.createElement('style')
      style.id = id
      style.textContent = DEEPSEEK_BOT_CSS
      document.head.appendChild(style)
    }
    return () => {
      document.getElementById(id)?.remove()
    }
  }, 'deepseek-bot: styles')

  const t = ctx.locale.bind(NS)

  ctx.slots.inject('main', () =>
    ctx.slots.register(
      {
        name: 'main',
        key: PANEL_ID,
        locale: NS,
        inject: (): BotControlTowerInjected => ({
          openSession: (sessionId: string) => {
            const ws = ctx.get('uiWorkspace' as never) as { openSession?: (id: string) => void } | undefined
            if (ws && typeof ws.openSession === 'function') {
              ws.openSession(sessionId as never)
              ctx.layout.selectPanel(null)
            }
          },
        }),
      },
      BotControlTowerPage,
    ),
  )

  ctx.slots.inject('sidebar.panellist', () =>
    ctx.slots.register(
      {
        name: 'sidebar.panellist',
        id: PANEL_ID,
        order: 15,
        locale: NS,
        label: () => t('panel'),
      },
      BotPanelIcon,
    ),
  )
}
