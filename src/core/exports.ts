import type { CardStateLike } from '../domain/card'
import type { Handoff, Snapshot } from './types'
import { meta } from './workspace'

export function exportHandoff(run: Snapshot, handoff?: Handoff | null, card?: CardStateLike | null) {
  const text = JSON.stringify({
    workspace: meta.title,
    exportedAt: new Date().toISOString(),
    run,
    handoff: handoff ?? null,
    // 排台实装台账与最近一次各缝塞法方案随凭证一起导出，便于锁版工位核对。
    card: card ?? null,
  }, null, 2)
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json;charset=utf-8' }))
  const anchor = Object.assign(document.createElement('a'), {
    href: url,
    download: meta.slug + '-' + run.id.slice(0, 8) + '.json',
  })
  document.body.append(anchor)
  anchor.click()
  anchor.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
