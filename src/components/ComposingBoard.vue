<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { GAUGES, type Combo, type GapPlanView, type LinePlanView, type CardPlan } from '../domain/card'
import type { Role, Tone } from '../core/types'

const props = defineProps<{ plan: CardPlan; role: Role; selectedGapId: string | null; highlightId?: string | null }>()
const emit = defineEmits<{
  selectGap: [gapId: string]
  installGap: [gapId: string]
  removeGap: [gapId: string]
  installRow: [lineId: string]
  setAnchor: [lineId: string, index: number]
}>()

const scrollEl = ref<HTMLElement | null>(null)
const viewWidth = ref(960)
let observer: ResizeObserver | undefined

onMounted(() => {
  const el = scrollEl.value
  if (!el) return
  viewWidth.value = el.clientWidth
  observer = new ResizeObserver(() => { if (scrollEl.value) viewWidth.value = scrollEl.value.clientWidth })
  observer.observe(el)
})
onBeforeUnmount(() => observer?.disconnect())

/** 所有行共用同一比例尺与轨道原点，保证起列坐标可逐行对齐。 */
const scale = computed(() => {
  const frame = props.plan.frame || 168
  // 210 = 行首栏宽，14 = 栅格间距，32 = 行清单左右内边距，4 = 边框余量
  const available = Math.max(220, viewWidth.value - 210 - 14 - 32 - 4)
  return Math.min(8, Math.max(3.0, available / frame))
})
const trackWidth = computed(() => Math.round(props.plan.frame * scale.value))

const reader = computed(() => props.role === 'reader')

function statusTone(line: LinePlanView): Tone {
  return line.status === 'justified' ? 'good' : line.status === 'invalid' ? 'warn' : 'warn'
}
function statusLabel(line: LinePlanView): string {
  if (line.status === 'justified') return '齐版'
  if (line.status === 'over') return `超版 ${-line.tailDeviation} 点`
  if (line.status === 'invalid') return '待修正'
  return `卡住 · 差 ${line.shortage} 点`
}
function hasInstallable(line: LinePlanView): boolean {
  return line.gaps.some(gap => gap.kind !== 'installed' && gap.width > 0)
}
function pieceList(gap: GapPlanView): Array<{ gauge: number; key: string }> {
  const pieces: Array<{ gauge: number; key: string }> = []
  gap.combo.forEach((count, index) => {
    for (let i = 0; i < count; i++) pieces.push({ gauge: GAUGES[index], key: `${gap.gapId}-${index}-${i}` })
  })
  return pieces
}
function comboTextShort(combo: Combo): string {
  const parts: string[] = []
  combo.forEach((count, index) => { if (count) parts.push(`${GAUGES[index]}×${count}`) })
  return parts.join('+') || '—'
}

type Segment =
  | { kind: 'sort'; key: string; sort: LinePlanView['sorts'][number] }
  | { kind: 'gap'; key: string; gap: GapPlanView }

function segments(line: LinePlanView): Segment[] {
  const out: Segment[] = []
  line.sorts.forEach(sort => {
    out.push({ kind: 'sort', key: `sort-${sort.index}`, sort })
    const gap = line.gaps.find(entry => entry.index === sort.index)
    if (gap) out.push({ kind: 'gap', key: `gap-${gap.index}`, gap })
  })
  return out
}

function gapStateClass(gap: GapPlanView): string {
  if (gap.kind === 'installed') return 'is-installed'
  if (gap.kind === 'manual') return 'is-manual'
  if (gap.kind === 'align') return 'is-align'
  if (gap.width > 0) return 'is-planned'
  return 'is-empty'
}
</script>

<template>
  <section class="board-panel panel" data-testid="composing-board" aria-label="铅字排台表">
    <div class="board-legend" aria-hidden="true">
      <span><i class="legend-flag" />节目名起始字粒（各折同列）</span>
      <span><i class="legend-seam" />可塞铅字缝</span>
      <span><i class="legend-lead" />空铅片（3/5/8 点）</span>
      <span><i class="legend-frame" />版框线</span>
    </div>
    <div ref="scrollEl" class="ruler-scroll" data-testid="ruler-scroll">
      <ul class="desk-rows">
        <li v-for="line in plan.lines" :key="line.lineId" :id="`desk-row-${line.lineId}`"
          class="desk-row" :class="{ 'is-stuck': line.status === 'short' || line.status === 'over' || line.status === 'invalid', 'is-highlighted': highlightId === line.lineId }"
          :data-testid="`line-row-${line.lineId}`" :data-line-id="line.lineId" :data-order="line.order" :data-status="line.status">
          <div class="desk-row-grid" :style="{ '--track-w': trackWidth + 'px', '--pt': scale + 'px' }">
            <div class="desk-rail">
              <span class="row-order" :aria-label="`登版顺序第 ${line.order} 行`">{{ String(line.order).padStart(2, '0') }}</span>
              <div class="rail-copy">
                <strong :title="line.name">{{ line.name }}</strong>
                <small>{{ line.group }}</small>
              </div>
              <StatusPill :tone="statusTone(line)" :data-testid="`line-status-${line.lineId}`">{{ statusLabel(line) }}</StatusPill>
              <AppButton class="row-install-btn" :data-testid="`install-row-${line.lineId}`"
                :disabled="reader || !line.valid || !hasInstallable(line)"
                @click="emit('installRow', line.lineId)">实装本行</AppButton>
            </div>

            <div v-if="!line.valid" class="ruler-track ruler-track-invalid" :data-testid="`ruler-track-${line.lineId}`">
              <p role="alert">{{ line.error }}</p>
            </div>

            <div v-else class="ruler-track" :data-testid="`ruler-track-${line.lineId}`"
              :style="{ width: trackWidth + 'px' }">
              <div v-if="line.anchored && line.anchorX !== null" class="anchor-guide" :data-testid="`anchor-guide-${line.lineId}`"
                :data-column="line.anchorX" :style="{ left: line.anchorX * scale + 'px' }" />
              <div v-if="line.anchorX !== null" class="anchor-flag" :class="{ 'flag-at-start': line.anchorX === 0 }"
                :data-testid="`anchor-marker-${line.lineId}`" :data-anchor-marker="line.lineId" :data-column="line.anchorX"
                :style="{ left: line.anchorX * scale + 'px' }">节目名起</div>
              <span class="frame-label" :style="{ right: '0' }">版框 {{ plan.frame }}</span>

              <template v-for="seg in segments(line)" :key="seg.key">
                <div v-if="seg.kind === 'sort'" class="sort-block"
                  :class="{ 'is-anchor': line.anchor === seg.sort.index, 'is-blank': seg.sort.glyph === null }"
                  :style="{ width: seg.sort.width * scale + 'px' }"
                  :data-testid="`sort-${line.lineId}-${seg.sort.index}`" :data-width="seg.sort.width"
                  role="button" tabindex="0"
                  :aria-label="`${line.name} 第 ${seg.sort.index + 1} 枚字粒，宽 ${seg.sort.width} 点；点击标记为节目名起始字粒`"
                  :title="`字粒宽 ${seg.sort.width} 点；点击设为节目名起始字粒`"
                  @click="emit('setAnchor', line.lineId, seg.sort.index)"
                  @keydown.enter.prevent="emit('setAnchor', line.lineId, seg.sort.index)"
                  @keydown.space.prevent="emit('setAnchor', line.lineId, seg.sort.index)">
                  <span class="sort-glyph">{{ seg.sort.glyph ?? '' }}</span>
                  <span class="sort-width">{{ seg.sort.width }}</span>
                </div>

                <div v-else class="gap-slot" :class="[gapStateClass(seg.gap), { selected: selectedGapId === seg.gap.gapId }]"
                  :style="{ width: (seg.gap.base + seg.gap.width) * scale + 'px' }"
                  :data-testid="`gap-${seg.gap.gapId}`" :data-gap-id="seg.gap.gapId"
                  :data-index="seg.gap.index" :data-width="seg.gap.width" :data-base="seg.gap.base"
                  :data-kind="seg.gap.kind"
                  :aria-label="`${line.name} 第 ${seg.gap.index + 1} 条字缝，最小留白 ${seg.gap.base} 点，塞铅 ${seg.gap.width} 点，${comboTextShort(seg.gap.combo)}；点击查看塞法`"
                  @click="emit('selectGap', seg.gap.gapId)">
                  <span v-if="seg.gap.base > 0" class="gap-base" :style="{ width: seg.gap.base * scale + 'px' }"
                    :title="`最小留白 ${seg.gap.base} 点`" />
                  <span class="gap-chips">
                    <span v-for="piece in pieceList(seg.gap)" :key="piece.key" class="lead-chip"
                      :data-gauge="piece.gauge" :title="`${piece.gauge} 点空铅`">{{ piece.gauge }}</span>
                    <span v-if="!pieceList(seg.gap).length" class="gap-none-mark">缝</span>
                  </span>
                  <button v-if="seg.gap.kind !== 'installed' && seg.gap.width > 0" type="button" class="gap-action-btn gap-install"
                    :data-testid="`install-gap-${seg.gap.gapId}`" :disabled="reader"
                    :aria-label="`实装 ${line.name} 第 ${seg.gap.index + 1} 缝的塞法`"
                    @click.stop="emit('installGap', seg.gap.gapId)">装</button>
                  <span v-else-if="seg.gap.kind === 'installed'" class="gap-installed-badge" :data-testid="`gap-installed-${seg.gap.gapId}`">已装</span>
                  <button v-if="seg.gap.kind === 'installed'" type="button" class="gap-action-btn gap-remove"
                    :data-testid="`remove-gap-${seg.gap.gapId}`" :disabled="reader"
                    :aria-label="`拆下 ${line.name} 第 ${seg.gap.index + 1} 缝的空铅`"
                    @click.stop="emit('removeGap', seg.gap.gapId)">拆</button>
                </div>
              </template>

              <div v-if="line.tailDeviation > 0" class="tail-segment"
                :style="{ width: line.tailDeviation * scale + 'px' }"
                :data-testid="`tail-${line.lineId}`" :data-deviation="line.tailDeviation"
                :title="`行尾距版框还差 ${line.tailDeviation} 点`">尾差 {{ line.tailDeviation }}</div>
            </div>

            <ol class="gap-readout" aria-label="各行各缝塞法清单">
              <li v-for="gap in line.gaps" :key="gap.gapId" class="gap-readout-item"
                :data-testid="`gap-readout-${gap.gapId}`" :data-gap-id="gap.gapId">
                <button type="button" class="readout-link" @click="emit('selectGap', gap.gapId)">
                  <span class="readout-seam">第{{ gap.index + 1 }}缝</span>
                  <span class="readout-meta">{{ gap.base ? `最小留白 ${gap.base} · ` : '' }}铅宽 {{ gap.base + gap.width }} 点</span>
                  <span class="readout-combo" :class="{ installed: gap.kind === 'installed' }">{{ comboTextShort(gap.combo) }}</span>
                  <StatusPill :tone="gap.kind === 'installed' ? 'good' : gap.width > 0 ? 'neutral' : 'neutral'">
                    {{ gap.kind === 'installed' ? '已实装' : gap.width > 0 ? '待实装' : '仅留白' }}
                  </StatusPill>
                </button>
              </li>
            </ol>
          </div>
        </li>
      </ul>
    </div>
  </section>
</template>
