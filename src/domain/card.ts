import type { Item } from '../core/types'

/**
 * 节目卡排台领域模型。
 *
 * 物理约定（单位均为 1 点）：
 * - 每行由若干实测字粒（Sort）与相邻字粒之间的字缝（Gap）组成。
 * - 每条字缝先保留记录中指定的“最小留白”基底（base，不计入三档空铅盘）。
 * - 3 / 5 / 8 点三档空铅（Combo 元组顺序固定为 [3 点片数, 5 点片数, 8 点片数]）
 *   填入字缝的额外铅宽，使行尾尽量齐到版框。
 * - 各折行的“节目名起始字粒”共享同一列坐标（alignmentColumn），
 *    planner 先用前置字缝的配铅把起列锁到同一位置，再分配行内剩余铅量。
 * - 整张卡共用一盘空铅：行数按登版序处理，库存随行推进单调扣减；
 *   已实装字缝作为冻结事实参与计算，不会再次分配或扣铅。
 */

export type Combo = [number, number, number]

export const GAUGES = [3, 5, 8] as const
export const GAUGE_ORDER: Combo = [0, 1, 2] // tuple index -> gauge

export function comboWidth(combo: Combo): number {
  return combo[0] * GAUGES[0] + combo[1] * GAUGES[1] + combo[2] * GAUGES[2]
}

export function addCombo(target: Combo, delta: Combo): void {
  target[0] += delta[0]
  target[1] += delta[1]
  target[2] += delta[2]
}

export function comboText(combo: Combo): string {
  const parts: string[] = []
  for (let i = GAUGES.length - 1; i >= 0; i--) {
    if (combo[i] > 0) parts.push(`${GAUGES[i]} 点 × ${combo[i]}`)
  }
  return parts.join('、') || '无需额外空铅'
}

export function comboKey(combo: Combo): string {
  return combo.join('-')
}

export interface SortModel {
  index: number
  width: number
  glyph: string | null
}

export interface GapModel {
  id: string
  lineId: string
  /** 字缝序号（0 起），位于第 index 枚与第 index+1 枚字粒之间 */
  index: number
  /** 左侧字粒序号 */
  after: number
  /** 该缝必须保留的最小留白（点） */
  base: number
  mandatory: boolean
}

export interface LineModel {
  id: string
  order: number
  name: string
  group: string
  note: string
  valid: boolean
  error?: string
  sorts: SortModel[]
  gaps: GapModel[]
  /** 节目名起始字粒的序号 */
  anchor: number
  /** 是否参与“各折节目名同一列起”锁定 */
  anchored: boolean
  spaces: number
}

export interface CardSetup {
  frame: number
  minGap: number
  tray: Combo
}

export interface InstalledGap {
  gapId: string
  lineId: string
  /** 实装的空铅配法（片数元组） */
  pieces: Combo
  /** 配铅总宽（点） */
  width: number
  at: string
  seq: number
  via: 'plan' | 'swap'
}

export type GapKind = 'installed' | 'align' | 'dp' | 'manual' | 'none'

export interface GapPlanView {
  gapId: string
  lineId: string
  index: number
  base: number
  /** 生效配法（已实装为实装记录，否则为方案/手换配法） */
  combo: Combo
  /** 配铅宽度（不含最小留白基底） */
  width: number
  kind: GapKind
  /** 同宽可替换塞法（现场换同宽塞法用） */
  alternatives: Combo[]
}

export interface LinePlanView {
  lineId: string
  order: number
  name: string
  group: string
  note: string
  valid: boolean
  error?: string
  sorts: SortModel[]
  anchor: number
  anchored: boolean
  /** 节目名起始字粒左缘坐标（相对版框左缘，点） */
  anchorX: number | null
  /** 本组锁定的共同起列（点） */
  alignmentColumn: number | null
  alignmentOk: boolean
  body: number
  baseTotal: number
  gaps: GapPlanView[]
  /** 字粒 + 最小留白 + 全部配铅后的行宽 */
  occupied: number
  frame: number
  /** 行尾偏差：frame - occupied，正为缺铅松动，负为超版 */
  tailDeviation: number
  shortage: number
  status: 'justified' | 'short' | 'over' | 'invalid'
  reason: string
}

export interface CardPlan {
  at: string
  signature: string
  frame: number
  minGap: number
  tray: Combo
  lines: LinePlanView[]
  /** 盘存减去已实装后的当前余量（可能因异常状态为负，规划时按 0 处理） */
  trayLeft: Combo
  installedUse: Combo
  /** 本次方案中尚未实装各缝的合计扣铅 */
  plannedUse: Combo
  /** 全部按方案装完后的盘中余量 */
  trayAfterPlan: Combo
  stuckLineIds: string[]
  justifiedCount: number
  totalLineCount: number
  totalGapCount: number
  installedGapCount: number
  complete: boolean
  headline: string
  summary: string
}

export interface PlanCardInput {
  lines: LineModel[]
  setup: CardSetup
  installs: Record<string, InstalledGap>
  manualCombos?: Record<string, Combo>
  at?: string
  signature?: string
}

const ACT_RE = /^第[一二三四五六七八九十百零]+折/

const toInt = (value: unknown, fallback = 0): number => {
  const n = Math.round(Number(value))
  return Number.isFinite(n) ? n : fallback
}

export function parseWidths(raw: unknown): number[] | null {
  const sizes = String(raw ?? '').trim().split(/[,，\s]+/).map(Number)
  if (!sizes.length || sizes.some(size => !Number.isSafeInteger(size) || size <= 0 || size > 600)) {
    return null
  }
  return sizes
}

/** 记录内容签名：字粒、留白数或名称变化后，旧方案应提示重排。 */
export function cardSignature(items: Item[]): string {
  return [...items]
    .sort((a, b) => toInt(a.values.order) - toInt(b.values.order) || a.id.localeCompare(b.id))
    .map(item => [item.id, item.name, item.values.order, item.values.widths, item.values.spaces].join('|'))
    .join('//')
}

function glyphsFor(name: string, widths: number[], anchorLabelLen: number | null): (string | null)[] {
  const chars = Array.from(name.trim().replace(/\s+/g, ''))
  if (anchorLabelLen !== null && widths.length === chars.length + 1) {
    // 折行数据比题名字符多一枚记录位（折号后的独立空位），把多余字粒
    // 放在折号标号与节目名之间，使“节目名首字”落在约定起列。
    return widths.map((_, i) => {
      if (i < anchorLabelLen) return chars[i] ?? null
      if (i === anchorLabelLen) return null
      return chars[i - 1] ?? null
    })
  }
  return widths.map((_, i) => chars[i] ?? null)
}

export function buildLines(
  items: Item[],
  minGap: number,
  anchorOverrides: Record<string, number> = {},
): LineModel[] {
  const ordered = [...items].sort(
    (a, b) => toInt(a.values.order, 1) - toInt(b.values.order, 1) || a.id.localeCompare(b.id),
  )
  return ordered.map((item, index) => {
    const order = toInt(item.values.order, index + 1)
    const spaces = Math.max(0, Math.min(40, toInt(item.values.spaces)))
    const act = ACT_RE.exec(item.name.trim())
    const labelLen = act ? act[0].length : null
    const widths = parseWidths(item.values.widths)

    if (!widths) {
      return {
        id: item.id, order, name: item.name, group: item.group, note: item.note,
        valid: false, error: '字粒宽度须录为正整数，且每粒在 600 点以内。',
        sorts: [], gaps: [], anchor: 0, anchored: false, spaces,
      }
    }

    const sorts: SortModel[] = widths.map((width, i) => ({
      index: i, width, glyph: glyphsFor(item.name, widths, labelLen)[i] ?? null,
    }))
    const gapCount = Math.max(0, sorts.length - 1)
    const mandatoryCount = Math.min(spaces, gapCount)
    const gaps: GapModel[] = Array.from({ length: gapCount }, (_, i) => ({
      id: `${item.id}-g${i}`,
      lineId: item.id,
      index: i,
      after: i,
      base: i < mandatoryCount ? Math.max(0, toInt(minGap)) : 0,
      mandatory: i < mandatoryCount,
    }))

    const isActRow = labelLen !== null
    const defaultAnchor = isActRow
      ? Math.min(labelLen! + 1, sorts.length - 1)
      : 0
    const override = anchorOverrides[item.id]
    const anchor = Number.isInteger(override) && override >= 0 && override < sorts.length
      ? override
      : defaultAnchor
    return {
      id: item.id, order, name: item.name, group: item.group, note: item.note,
      valid: true, sorts, gaps, anchor, anchored: isActRow, spaces,
    }
  })
}

/**
 * 有界背包：在不超过 target 的铅宽内找最优组合。
 * 等宽（同剩余）时取最少片数，再优先较宽空铅（8 > 5 > 3）。
 * stock 元组顺序为 [3 点片数, 5 点片数, 8 点片数]。
 */
export function bestCombo(target: number, stock: Combo): { width: number; combo: Combo } {
  if (target <= 0) return { width: 0, combo: [0, 0, 0] }
  const table: Array<Combo | null> = new Array(target + 1).fill(null)
  table[0] = [0, 0, 0]
  GAUGES.forEach((gauge, gi) => {
    const previous = table.map(entry => (entry ? ([...entry] as Combo) : null))
    previous.forEach((base, offset) => {
      if (!base) return
      for (let count = 1; count <= stock[gi] && offset + gauge * count <= target; count++) {
        const size = offset + gauge * count
        const candidate: Combo = [...base]
        candidate[gi] += count
        const prior = table[size]
        if (!prior || comboBetter(candidate, prior)) table[size] = candidate
      }
    })
  })
  for (let width = target; width >= 0; width--) {
    const combo = table[width]
    if (combo) return { width, combo: [...combo] as Combo }
  }
  return { width: 0, combo: [0, 0, 0] }
}

function pieceCount(combo: Combo): number {
  return combo[0] + combo[1] + combo[2]
}

function comboBetter(next: Combo, prior: Combo): boolean {
  const n = pieceCount(next)
  const p = pieceCount(prior)
  if (n !== p) return n < p
  if (next[2] !== prior[2]) return next[2] > prior[2] // 8 点优先
  if (next[1] !== prior[1]) return next[1] > prior[1] // 5 点次之
  return next[0] > prior[0]
}

/** 枚举与 width 同宽的全部三档组合（现场换同宽塞法），按优选顺序排列。 */
export function sameWidthAlternatives(width: number, maxPieces = 24): Combo[] {
  if (!Number.isInteger(width) || width <= 0) return []
  const out: Combo[] = []
  for (let c8 = 0; c8 * 8 <= width; c8++) {
    for (let c5 = 0; c8 * 8 + c5 * 5 <= width; c5++) {
      const rest = width - c8 * 8 - c5 * 5
      if (rest % 3 === 0) {
        const c3 = rest / 3
        if (c3 + c5 + c8 <= maxPieces) out.push([c3, c5, c8])
      }
    }
  }
  return out.sort((a, b) => (comboBetter(a, b) ? -1 : comboBetter(b, a) ? 1 : 0))
}

/**
 * 把一行的组合片按“均匀分到各缝、同宽靠左”的确定性规则落到具体字缝。
 * 返回 gapId -> 该缝组合。
 */
export function partitionCombo(combo: Combo, gapIds: string[]): Record<string, Combo> {
  const result: Record<string, Combo> = {}
  for (const id of gapIds) result[id] = [0, 0, 0]
  if (!gapIds.length) return result
  const pieces: number[] = []
  for (let gi = GAUGES.length - 1; gi >= 0; gi--) {
    for (let c = 0; c < combo[gi]; c++) pieces.push(GAUGES[gi])
  }
  for (const gauge of pieces) {
    let targetId = gapIds[0]
    let bestWidth = Infinity
    for (const id of gapIds) {
      const w = comboWidth(result[id])
      if (w < bestWidth) {
        bestWidth = w
        targetId = id
      }
    }
    const gi = GAUGES.indexOf(gauge as 3 | 5 | 8)
    result[targetId][gi] += 1
  }
  return result
}

function installedUseOf(installs: Record<string, InstalledGap>): Combo {
  const use: Combo = [0, 0, 0]
  for (const inst of Object.values(installs)) addCombo(use, inst.pieces)
  return use
}

/** 盘中初始盘存减去当前实装台账后的真实剩余（拆换/拆下都由台账自动反映）。 */
export function deriveTrayLeft(tray: Combo, installs: Record<string, InstalledGap>): Combo {
  const use = installedUseOf(installs)
  return [tray[0] - use[0], tray[1] - use[1], tray[2] - use[2]]
}

/** 某行在起列之前的固定坐标：字粒宽 + 最小留白基底 + 已实装前置铅宽。 */
function prefixFixed(line: LineModel, installs: Record<string, InstalledGap>): number {
  let x = 0
  for (const sort of line.sorts) {
    if (sort.index < line.anchor) x += sort.width
  }
  for (const gap of line.gaps) {
    if (gap.index < line.anchor) {
      x += gap.base
      const inst = installs[gap.id]
      if (inst) x += inst.width
    }
  }
  return x
}

export function planCard(input: PlanCardInput): CardPlan {
  const at = input.at ?? new Date().toISOString()
  const signature = input.signature ?? ''
  const { lines, setup, installs } = input
  const manualCombos = input.manualCombos ?? {}

  const installedUse = installedUseOf(installs)
  const trayLeft: Combo = [
    setup.tray[0] - installedUse[0],
    setup.tray[1] - installedUse[1],
    setup.tray[2] - installedUse[2],
  ]
  // 规划用库存不允许为负（异常/超扣状态下按空盘处理，实装动作另有校验）。
  const stock: Combo = [Math.max(0, trayLeft[0]), Math.max(0, trayLeft[1]), Math.max(0, trayLeft[2])]

  // 1) 锁定各折节目的共同起列：取所有锚定行“最小可达起列”的最大值。
  let alignmentColumn: number | null = null
  for (const line of lines) {
    if (line.valid && line.anchored && line.sorts.length) {
      const pf = prefixFixed(line, installs)
      alignmentColumn = alignmentColumn === null ? pf : Math.max(alignmentColumn, pf)
    }
  }

  const lineViews: LinePlanView[] = []
  const plannedUse: Combo = [0, 0, 0]
  let justifiedCount = 0
  const stuckLineIds: string[] = []
  let installedGapCount = 0

  for (const line of lines) {
    if (!line.valid) {
      stuckLineIds.push(line.id)
      lineViews.push({
        lineId: line.id, order: line.order, name: line.name, group: line.group, note: line.note,
        valid: false, error: line.error, sorts: [], anchor: line.anchor, anchored: line.anchored,
        anchorX: null, alignmentColumn, alignmentOk: false,
        body: 0, baseTotal: 0, gaps: [], occupied: 0, frame: setup.frame,
        tailDeviation: setup.frame, shortage: setup.frame, status: 'invalid',
        reason: line.error ?? '字粒宽度无法解析。',
      })
      continue
    }

    const gapCombo: Record<string, Combo> = {}
    const gapKind: Record<string, GapKind> = {}
    let installedLead = 0
    for (const gap of line.gaps) {
      const inst = installs[gap.id]
      if (inst) {
        gapCombo[gap.id] = [...inst.pieces] as Combo
        gapKind[gap.id] = 'installed'
        installedLead += inst.width
        installedGapCount += 1
      } else {
        gapCombo[gap.id] = [0, 0, 0]
        gapKind[gap.id] = 'none'
      }
    }

    const body = line.sorts.reduce((sum, sort) => sum + sort.width, 0)
    const baseTotal = line.gaps.reduce((sum, gap) => sum + gap.base, 0)

    // 2) 起列对齐配铅：把前置字缝补到共同列。
    let alignUsed = 0
    if (line.anchored && alignmentColumn !== null) {
      const preOpen = line.gaps.filter(g => g.index < line.anchor && !installs[g.id])
      const pf = prefixFixed(line, installs)
      const alignBudget = Math.max(0, alignmentColumn - pf)
      if (alignBudget > 0 && preOpen.length > 0) {
        const best = bestCombo(alignBudget, stock)
        addCombo(stock, [-best.combo[0], -best.combo[1], -best.combo[2]] as Combo)
        const parts = partitionCombo(best.combo, preOpen.map(g => g.id))
        for (const id of Object.keys(parts)) {
          gapCombo[id] = parts[id]
          gapKind[id] = 'align'
        }
        alignUsed = best.width
      }
    }

    // 3) 行内剩余铅量按登版序共享盘存做有界背包，组合再落到具体字缝。
    const anchoredSplit = line.anchored && alignmentColumn !== null
    const openRegion = line.gaps.filter(g =>
      !installs[g.id] && (!anchoredSplit || g.index >= line.anchor))
    const budget = setup.frame - body - baseTotal - installedLead - alignUsed
    if (budget > 0 && openRegion.length > 0) {
      const best = bestCombo(budget, stock)
      addCombo(stock, [-best.combo[0], -best.combo[1], -best.combo[2]] as Combo)
      const parts = partitionCombo(best.combo, openRegion.map(g => g.id))
      for (const id of Object.keys(parts)) {
        gapCombo[id] = parts[id]
        if (gapKind[id] !== 'align') gapKind[id] = 'dp'
      }
    }

    // 4) 现场手换的同宽塞法覆盖（宽度必须与当前缝宽一致）。
    for (const gap of line.gaps) {
      const override = manualCombos[gap.id]
      if (override && !installs[gap.id]) {
        const autoWidth = comboWidth(gapCombo[gap.id])
        if (comboWidth(override) === autoWidth && autoWidth > 0) {
          gapCombo[gap.id] = [...override] as Combo
          gapKind[gap.id] = 'manual'
        }
      }
    }

    const gapViews: GapPlanView[] = line.gaps.map(gap => {
      const combo = gapCombo[gap.id] ?? [0, 0, 0]
      const width = comboWidth(combo)
      if (!installs[gap.id]) addCombo(plannedUse, combo)
      return {
        gapId: gap.id, lineId: line.id, index: gap.index, base: gap.base,
        combo: [...combo] as Combo, width,
        kind: gapKind[gap.id] ?? 'none',
        alternatives: width > 0 ? sameWidthAlternatives(width) : [],
      }
    })

    const occupied = body + baseTotal + gapViews.reduce((sum, g) => sum + g.width, 0)
    const tailDeviation = setup.frame - occupied
    // 每行都标记节目名起始字粒的左缘坐标；折行组另用 alignmentColumn 锁同一列。
    const anchorX: number | null = line.anchor < line.sorts.length
      ? line.sorts.filter(s => s.index < line.anchor).reduce((sum, s) => sum + s.width, 0)
        + gapViews.filter(g => g.index < line.anchor).reduce((sum, g) => sum + g.base + g.width, 0)
      : null
    const alignmentOk = !line.anchored || alignmentColumn === null || anchorX === alignmentColumn

    let status: LinePlanView['status']
    let reason: string
    if (tailDeviation < 0) {
      status = 'over'
      reason = `字粒与塞铅已占 ${occupied} 点，超出版框 ${-tailDeviation} 点。`
      stuckLineIds.push(line.id)
    } else if (tailDeviation === 0) {
      status = 'justified'
      reason = '行尾齐到版框。'
      justifiedCount += 1
    } else {
      status = 'short'
      reason = `行尾距版框还差 ${tailDeviation} 点，盘中没有足够的同宽空铅组合。`
      stuckLineIds.push(line.id)
    }
    if (line.anchored && !alignmentOk) {
      reason += ` 节目名起列偏差 ${(anchorX ?? 0) - (alignmentColumn ?? 0)} 点。`
    }

    lineViews.push({
      lineId: line.id, order: line.order, name: line.name, group: line.group, note: line.note,
      valid: true, sorts: line.sorts, anchor: line.anchor, anchored: line.anchored,
      anchorX, alignmentColumn, alignmentOk,
      body, baseTotal, gaps: gapViews, occupied, frame: setup.frame,
      tailDeviation, shortage: Math.max(0, tailDeviation), status, reason,
    })
  }

  const trayAfterPlan: Combo = [
    trayLeft[0] - plannedUse[0],
    trayLeft[1] - plannedUse[1],
    trayLeft[2] - plannedUse[2],
  ]
  const complete = stuckLineIds.length === 0 && lineViews.every(l => l.alignmentOk)
  const totalGapCount = lineViews.reduce((sum, l) => sum + l.gaps.length, 0)
  const stuckNames = lineViews.filter(l => stuckLineIds.includes(l.lineId)).map(l => l.name)

  const headline = complete
    ? `本卡 ${lines.length} 行全部齐版，各折节目名同列起排`
    : `${stuckLineIds.length} 行排不齐，已标出卡住的行并保留实装进度`
  const summary = `版框净宽 ${setup.frame} 点，最小留白每处 ${setup.minGap} 点；共用空铅盘 3/5/8 点档 ${setup.tray[0]}/${setup.tray[1]}/${setup.tray[2]} 片，按登版序逐行扣减。`

  return {
    at, signature,
    frame: setup.frame, minGap: setup.minGap, tray: [...setup.tray] as Combo,
    lines: lineViews, trayLeft, installedUse, plannedUse, trayAfterPlan,
    stuckLineIds, justifiedCount, totalLineCount: lines.length, totalGapCount,
    installedGapCount, complete, headline, summary,
  }
}

/** 新建排台状态的默认值：与工作台首个预置方案一致（节目卡首印盘）。 */
export function defaultCardState(): CardStateLike {
  return {
    frame: 168,
    minGap: 2,
    tray: [14, 14, 14],
    scenario: '节目卡首印',
    anchorOverrides: {},
    manualCombos: {},
    installs: {},
    plan: null,
    seq: 0,
  }
}

export interface CardStateLike {
  frame: number
  minGap: number
  tray: Combo
  scenario: string
  anchorOverrides: Record<string, number>
  manualCombos: Record<string, Combo>
  installs: Record<string, InstalledGap>
  plan: CardPlan | null
  seq: number
}

/** 从浏览器存储恢复时补齐缺失字段，兼容旧版本状态。 */
export function normalizeCard(raw: unknown): CardStateLike {
  const base = defaultCardState()
  if (!raw || typeof raw !== 'object') return base
  const data = raw as Partial<CardStateLike>
  const tray = Array.isArray(data.tray) && data.tray.length === 3
    ? ([Math.max(0, Math.round(Number(data.tray[0]) || 0)),
        Math.max(0, Math.round(Number(data.tray[1]) || 0)),
        Math.max(0, Math.round(Number(data.tray[2]) || 0))] as Combo)
    : base.tray
  return {
    frame: Number.isFinite(Number(data.frame)) ? Math.round(Number(data.frame)) : base.frame,
    minGap: Number.isFinite(Number(data.minGap)) ? Math.round(Number(data.minGap)) : base.minGap,
    tray,
    scenario: typeof data.scenario === 'string' ? data.scenario : base.scenario,
    anchorOverrides: data.anchorOverrides && typeof data.anchorOverrides === 'object' ? data.anchorOverrides : {},
    manualCombos: data.manualCombos && typeof data.manualCombos === 'object' ? data.manualCombos : {},
    installs: data.installs && typeof data.installs === 'object' ? data.installs : {},
    plan: data.plan ?? null,
    seq: Number.isFinite(Number(data.seq)) ? Number(data.seq) : 0,
  }
}
