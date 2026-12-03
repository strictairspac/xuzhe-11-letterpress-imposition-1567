import { fields, seedRecords } from '../domain/records'
import { controls, scenarios } from '../domain/controls'
import {
  buildLines,
  comboWidth,
  defaultCardState,
  normalizeCard,
  planCard,
  type CardStateLike,
  type Combo,
  type InstalledGap,
} from '../domain/card'
import { readState, writeState } from './storage'
import { createSnapshot } from './snapshots'
import { validateFields } from './validation'
import type { Item, Parameters, Role, State } from './types'

export type CardOutcome = { ok: true; message: string } | { ok: false; error: string }
type InstallResult = { ok: true; message: string; card: CardStateLike } | { ok: false; error: string }

const ok = (message: string): CardOutcome => ({ ok: true, message })
const fail = (error: string): CardOutcome => ({ ok: false, error })

function freshState(): State {
  return {
    items: structuredClone(seedRecords),
    runs: [],
    handoffs: [],
    role: 'operator',
    card: defaultCardState(),
  }
}

function integerCount(value: unknown): number {
  return Math.max(0, Math.round(Number(value) || 0))
}

export function createWorkspace() {
  const restored = readState()
  let current: State = restored
    ? { ...restored, card: normalizeCard((restored as State).card) }
    : freshState()
  const observers = new Set<() => void>()

  function commit(next: State): string {
    const error = writeState(next)
    if (!error) {
      current = next
      for (const refresh of observers) refresh()
    }
    return error
  }

  /** 用当前记录与排台状态重新演算一张卡的各缝塞法（纯规划，不动实装）。 */
  function rebuildPlan(card: CardStateLike, at = new Date().toISOString()) {
    const setup = { frame: card.frame, minGap: card.minGap, tray: [...card.tray] as Combo }
    const lines = buildLines(current.items, card.minGap, card.anchorOverrides)
    return planCard({
      lines,
      setup,
      installs: card.installs,
      manualCombos: card.manualCombos,
      at,
      signature: current.items
        .map(item => [item.id, item.name, item.values.order, item.values.widths, item.values.spaces].join('|'))
        .join('//'),
    })
  }

  function findGapView(card: CardStateLike, gapId: string) {
    for (const line of card.plan?.lines ?? []) {
      const gap = line.gaps.find(entry => entry.gapId === gapId)
      if (gap) return { line, gap }
    }
    return undefined
  }

  function installedUseOf(installs: Record<string, InstalledGap>): Combo {
    const use: Combo = [0, 0, 0]
    for (const inst of Object.values(installs)) {
      use[0] += inst.pieces[0]
      use[1] += inst.pieces[1]
      use[2] += inst.pieces[2]
    }
    return use
  }

  /** 把某条字缝的方案配法落为实装；同一字缝重复调用只确认、不重复扣铅。 */
  function installGapInto(card: CardStateLike, gapId: string): InstallResult {
    const found = findGapView(card, gapId)
    if (!found) return { ok: false, error: '请先生成配宽方案，再实装字缝。' }
    const { line, gap } = found
    if (card.installs[gapId]) {
      // 幂等保护：同一字缝已实装时直接确认，绝不再扣一次空铅。
      return { ok: true, message: `「${line.name}」第 ${gap.index + 1} 缝已实装，未重复扣铅。`, card }
    }
    if (gap.width <= 0 || gap.combo.every(count => count === 0)) {
      return { ok: false, error: `「${line.name}」第 ${gap.index + 1} 缝只有最小留白，无需塞铅。` }
    }
    const used = installedUseOf(card.installs)
    const gauges = [3, 5, 8]
    for (let i = 0; i < 3; i++) {
      const remaining = card.tray[i] - used[i]
      if (gap.combo[i] > remaining) {
        return {
          ok: false,
          error: `空铅盘 ${gauges[i]} 点档仅剩 ${Math.max(0, remaining)} 片，「${line.name}」第 ${gap.index + 1} 缝需要 ${gap.combo[i]} 片，无法实装；已装进度保留。`,
        }
      }
    }
    const inst: InstalledGap = {
      gapId,
      lineId: line.lineId,
      pieces: [...gap.combo] as Combo,
      width: gap.width,
      at: new Date().toISOString(),
      seq: card.seq + 1,
      via: 'plan',
    }
    const nextCard: CardStateLike = {
      ...card,
      seq: card.seq + 1,
      installs: { ...card.installs, [gapId]: inst },
    }
    const pieceText = gap.combo.map((count, i) => count ? `${gauges[i]} 点 × ${count}` : '').filter(Boolean).join('、')
    // 实装只写入台账；已签发的各缝塞法方案保持稳定，余缝重排由“补排重试”显式触发。
    return { ok: true, message: `已实装「${line.name}」第 ${gap.index + 1} 缝：${pieceText}。`, card: nextCard }
  }

  function commitCard(card: CardStateLike, success: string): CardOutcome {
    const error = commit({ ...current, card })
    return error ? fail(error) : ok(success)
  }

  return {
    state: () => current,
    subscribe(refresh: () => void) {
      observers.add(refresh)
      return () => { observers.delete(refresh) }
    },
    role(role: Role) { return commit({ ...current, role }) },
    save(source: Item) {
      if (current.role !== 'operator') return '当前身份仅可查看原始记录。'
      const item = { ...source, name: source.name.trim(), group: source.group.trim(), values: { ...source.values } }
      if (!item.name || !item.group) return '请填写记录名称和分组。'
      const error = validateFields(fields, item.values)
      if (error) return error
      if (!item.id) return commit({ ...current, items: [...current.items, { ...item, id: crypto.randomUUID() }] })
      return commit({ ...current, items: current.items.map(existing => existing.id === item.id ? item : existing) })
    },
    remove(id: string) {
      if (current.role !== 'operator') return '当前身份仅可查看原始记录。'
      return commit({ ...current, items: current.items.filter(item => item.id !== id) })
    },
    run(parameters: Parameters, scenario: string, selected: string[]) {
      if (current.role === 'reader') return '访客仅可查看已有结论。'
      const items = current.items.filter(item => selected.includes(item.id))
      if (!items.length) return '请至少选择一条记录。'
      const error = validateFields(controls, parameters)
      if (error) return error
      try {
        const run = createSnapshot(items, parameters, scenario)
        return commit({ ...current, runs: [run, ...current.runs] })
      } catch {
        return '演算未完成，请检查当前输入和参数。'
      }
    },
    sign(runId: string, note: string) {
      if (current.role !== 'reviewer') return '请切换到复核员后签发。'
      if (!note.trim()) return '请填写交接说明。'
      if (!current.runs.some(run => run.id === runId)) return '这份演算记录已经不存在。'
      if (current.handoffs.some(handoff => handoff.runId === runId)) return '这份记录已签发。'
      const handoffs = [{ runId, at: new Date().toISOString(), note: note.trim() }, ...current.handoffs]
      return commit({ ...current, handoffs })
    },

    // ---- 铅字排台：排台状态、配宽演算与实装进度 ----

    updateCardSetup(patch: Partial<Pick<CardStateLike, 'frame' | 'minGap' | 'tray' | 'scenario'>>): CardOutcome {
      if (current.role === 'reader') return fail('访客仅可查看排台方案。')
      const card: CardStateLike = { ...current.card, ...patch }
      if (patch.tray) card.tray = [integerCount(patch.tray[0]), integerCount(patch.tray[1]), integerCount(patch.tray[2])] as Combo
      if (patch.frame !== undefined) card.frame = Math.min(600, Math.max(10, integerCount(patch.frame)))
      if (patch.minGap !== undefined) card.minGap = Math.min(30, Math.max(0, integerCount(patch.minGap)))
      return commitCard(card, '排台参数已保存。')
    },
    applyDeskScenario(index: number): CardOutcome {
      if (current.role === 'reader') return fail('访客仅可查看排台方案。')
      const scenario = scenarios[index]
      if (!scenario) return fail('请选择有效的空铅盘方案。')
      const v = scenario.values
      const card: CardStateLike = {
        ...current.card,
        scenario: scenario.name,
        frame: integerCount(v.line),
        minGap: integerCount(v.gap),
        // 排台元组顺序为 [3 点, 5 点, 8 点]
        tray: [integerCount(v.small), integerCount(v.medium), integerCount(v.large)] as Combo,
      }
      card.plan = rebuildPlan(card)
      return commitCard(card, `已切换到「${scenario.name}」并重新给出各缝塞法。`)
    },
    /** 生成 / 补排重试：已实装字缝原位冻结，只重算余缝，绝不重复扣减已装铅。 */
    planCard(): CardOutcome {
      if (current.role === 'reader') return fail('访客仅可查看排台方案。')
      const card = current.card
      if (card.frame < 10 || card.frame > 600) return fail('版框净宽须在 10 至 600 点之间。')
      if (card.minGap < 0 || card.minGap > 30) return fail('每处最小留白须在 0 至 30 点之间。')
      if (card.tray.some(count => count < 0 || count > 100)) return fail('空铅各档片数须在 0 至 100 之间。')
      const nextCard: CardStateLike = { ...card, plan: rebuildPlan(card) }
      const kept = Object.keys(card.installs).length
      return commitCard(nextCard, kept ? `补排完成：${kept} 条已实装字缝原位保留，同一字缝未重复扣铅。` : '配宽方案已生成，请按缝核对塞法。')
    },
    /** 首次进入排台页时若无方案，按当前盘态自动演算一次。 */
    ensureCardPlan(): CardOutcome {
      if (current.card.plan) return ok('已有排台方案。')
      return this.planCard()
    },
    installGap(gapId: string): CardOutcome {
      if (current.role === 'reader') return fail('访客仅可查看排台方案。')
      const result = installGapInto(current.card, gapId)
      if (!result.ok) return fail(result.error)
      const error = commit({ ...current, card: result.card })
      return error ? fail(error) : ok(result.message)
    },
    installLine(lineId: string): CardOutcome {
      if (current.role === 'reader') return fail('访客仅可查看排台方案。')
      let card = current.card
      const line = card.plan?.lines.find(entry => entry.lineId === lineId)
      if (!line) return fail('请先生成配宽方案。')
      let installed = 0
      let stopped = ''
      const gapIds = [...line.gaps].sort((a, b) => a.index - b.index).map(gap => gap.gapId)
      for (const gapId of gapIds) {
        if (card.installs[gapId]) continue
        const found = findGapView(card, gapId)
        if (!found || found.gap.width <= 0) continue
        const result = installGapInto(card, gapId)
        if (!result.ok) {
          stopped = result.error
          break
        }
        card = result.card
        installed += 1
      }
      if (!installed) return fail(stopped || '本行没有可实装的空铅缝。')
      const error = commit({ ...current, card })
      if (error) return fail(error)
      return ok(stopped ? `本行已实装 ${installed} 缝后暂停：${stopped}` : `本行已按从左到右顺序实装 ${installed} 缝。`)
    },
    installAll(): CardOutcome {
      if (current.role === 'reader') return fail('访客仅可查看排台方案。')
      let card = current.card
      let installed = 0
      let stopped = ''
      const gapIds = (card.plan?.lines ?? [])
        .slice()
        .sort((a, b) => a.order - b.order)
        .flatMap(line => [...line.gaps].sort((a, b) => a.index - b.index).map(gap => gap.gapId))
      for (const gapId of gapIds) {
        if (card.installs[gapId]) continue
        const found = findGapView(card, gapId)
        if (!found || found.gap.width <= 0) continue
        const result = installGapInto(card, gapId)
        if (!result.ok) {
          stopped = result.error
          break
        }
        card = result.card
        installed += 1
      }
      if (!installed) return fail(stopped || '当前没有可继续实装的字缝。')
      const error = commit({ ...current, card })
      if (error) return fail(error)
      return ok(stopped ? `已实装 ${installed} 缝后暂停：${stopped} 进度已保留。` : `整卡共实装 ${installed} 缝，扣铅已逐缝记入实装台账。`)
    },
    removeGap(gapId: string): CardOutcome {
      if (current.role === 'reader') return fail('访客仅可查看排台方案。')
      if (!current.card.installs[gapId]) return fail('该字缝尚未实装。')
      const card: CardStateLike = {
        ...current.card,
        installs: Object.fromEntries(Object.entries(current.card.installs).filter(([id]) => id !== gapId)),
      }
      return commitCard(card, '已拆下该缝空铅并退回盘中，字缝恢复待配状态；可点补排重试重算余缝。')
    },
    /** 同宽换塞法：已装缝做实物换片，未装缝改方案配法；缝位与铅宽不变。 */
    swapGap(gapId: string, combo: Combo): CardOutcome {
      if (current.role === 'reader') return fail('访客仅可查看排台方案。')
      const card = current.card
      const found = findGapView(card, gapId)
      if (!found) return fail('请先生成配宽方案。')
      const { gap } = found
      if (comboWidth(combo) !== gap.width) return fail('只能换成同宽的塞法，行尾位置不得改变。')
      const existing = card.installs[gapId]
      if (existing) {
        const used = installedUseOf(Object.fromEntries(Object.entries(card.installs).filter(([id]) => id !== gapId)))
        const gauges = [3, 5, 8]
        for (let i = 0; i < 3; i++) {
          if (combo[i] > card.tray[i] - used[i]) {
            return fail(`换法需要 ${gauges[i]} 点档 ${combo[i]} 片，盘中扣除其他已装后余量不足。`)
          }
        }
        const installs = {
          ...card.installs,
          [gapId]: { ...existing, pieces: [...combo] as Combo, via: 'swap' as const, at: new Date().toISOString() },
        }
        // 换片只改实装台账中的配法；缝位与同宽铅宽不变，方案单保持原样。
        return commitCard({ ...card, installs }, '已按同宽塞法换片，字缝位置与行尾不变。')
      }
      const manualCombos = { ...card.manualCombos, [gapId]: [...combo] as Combo }
      const nextCard: CardStateLike = { ...card, manualCombos }
      nextCard.plan = rebuildPlan(nextCard)
      return commitCard(nextCard, '已更换该缝的同宽塞法，配法已更新。')
    },
    setAnchor(lineId: string, index: number): CardOutcome {
      if (current.role === 'reader') return fail('访客仅可标记起列字粒。')
      const line = current.items.find(item => item.id === lineId)
      const widths = line ? String(line.values.widths).trim().split(/[,，\s]+/).map(Number) : []
      if (!Number.isInteger(index) || index < 0 || index >= widths.length) return fail('起始字粒位置无效。')
      const card: CardStateLike = {
        ...current.card,
        anchorOverrides: { ...current.card.anchorOverrides, [lineId]: index },
      }
      card.plan = rebuildPlan(card)
      return commitCard(card, '已重新标记节目名起始字粒并对齐起列。')
    },
    resetCardProgress(): CardOutcome {
      if (current.role === 'reader') return fail('访客仅可查看排台方案。')
      const card: CardStateLike = { ...current.card, installs: {}, manualCombos: {} }
      card.plan = rebuildPlan(card)
      return commitCard(card, '已清空实装进度并按当前盘态重新配宽。')
    },
  }
}

export const workspace = createWorkspace()
