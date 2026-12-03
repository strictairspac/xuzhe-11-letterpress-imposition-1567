<script setup lang="ts">
import { computed } from 'vue'
import { comboText, type CardPlan, type Combo, type GapPlanView, type LinePlanView } from '../domain/card'
import type { Role } from '../core/types'

const props = defineProps<{ plan: CardPlan; selectedGapId: string | null; role: Role }>()
const emit = defineEmits<{
  install: [gapId: string]
  remove: [gapId: string]
  swap: [gapId: string, combo: Combo]
  close: []
}>()

const reader = computed(() => props.role === 'reader')

const selection = computed<{ line: LinePlanView; gap: GapPlanView } | null>(() => {
  if (!props.selectedGapId) return null
  for (const line of props.plan.lines) {
    const gap = line.gaps.find(entry => entry.gapId === props.selectedGapId)
    if (gap) return { line, gap }
  }
  return null
})

const kindLabel: Record<GapPlanView['kind'], string> = {
  installed: '已实装位置与配法',
  align: '起列对齐塞法',
  dp: '背包配宽塞法',
  manual: '现场同宽换法',
  none: '仅最小留白',
}
</script>

<template>
  <section class="gap-inspector panel" data-testid="gap-inspector" aria-label="字缝塞法明细">
    <header class="inspector-head">
      <h2>字缝塞法</h2>
      <AppButton v-if="selection" class="small-button" aria-label="关闭字缝明细" @click="emit('close')">关闭</AppButton>
    </header>
    <p v-if="!selection" class="inspector-hint">点击排台表中任意字缝（或下方缝清单），这里给出该缝的塞法、同宽替换与实装操作。</p>
    <div v-else class="inspector-body" :data-testid="`inspector-${selection.gap.gapId}`">
      <div class="inspector-title">
        <strong>{{ selection.line.name }}</strong>
        <span>第 {{ selection.gap.index + 1 }} 缝 · 第 {{ selection.gap.index + 1 }} 枚字粒之后</span>
        <StatusPill :tone="selection.gap.kind === 'installed' ? 'good' : 'neutral'">{{ kindLabel[selection.gap.kind] }}</StatusPill>
      </div>
      <dl class="gap-facts">
        <div><dt>最小留白</dt><dd>{{ selection.gap.base }} 点</dd></div>
        <div><dt>塞铅宽度</dt><dd>{{ selection.gap.width }} 点</dd></div>
        <div><dt>缝内总宽</dt><dd>{{ selection.gap.base + selection.gap.width }} 点</dd></div>
      </dl>
      <p class="gap-method" data-testid="gap-method">{{ comboText(selection.gap.combo) }}</p>

      <div v-if="selection.gap.alternatives.length" class="swap-block">
        <h3>同宽塞法（现场可换）</h3>
        <div class="swap-options">
          <button v-for="(option, index) in selection.gap.alternatives" :key="option.join('-')" type="button"
            class="swap-option" :class="{ active: option.join('-') === selection.gap.combo.join('-') }"
            :data-testid="`swap-${selection.gap.gapId}-${index}`"
            :disabled="reader || option.join('-') === selection.gap.combo.join('-')"
            @click="emit('swap', selection.gap.gapId, option)">
            {{ comboText(option) }}
          </button>
        </div>
      </div>

      <div class="actions action-row">
        <AppButton v-if="selection.gap.kind !== 'installed'" primary :data-testid="`inspector-install-${selection.gap.gapId}`"
          :disabled="reader || selection.gap.width <= 0" @click="emit('install', selection.gap.gapId)">
          实装此缝
        </AppButton>
        <AppButton v-else :data-testid="`inspector-remove-${selection.gap.gapId}`" :disabled="reader"
          @click="emit('remove', selection.gap.gapId)">拆下此缝</AppButton>
        <small v-if="reader">访客身份仅可查看。</small>
      </div>
    </div>
  </section>
</template>
