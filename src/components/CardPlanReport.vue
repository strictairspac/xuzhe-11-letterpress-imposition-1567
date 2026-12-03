<script setup lang="ts">
import { comboText, type CardPlan } from '../domain/card'
import { numberLabel } from '../core/workspace'

defineProps<{ plan: CardPlan }>()

function statusText(status: CardPlan['lines'][number]['status'], shortage: number) {
  if (status === 'justified') return '齐版'
  if (status === 'over') return `超版`
  if (status === 'invalid') return '待修正'
  return `卡住 · 差 ${shortage} 点`
}
</script>

<template>
  <section class="card-report" data-testid="card-plan-report" aria-label="各折排台与各缝塞法">
    <header class="card-report-head">
      <h2>排台塞法单</h2>
      <StatusPill :tone="plan.complete ? 'good' : 'warn'">{{ plan.complete ? '全行齐版 · 同列起排' : `${plan.stuckLineIds.length} 行卡住` }}</StatusPill>
    </header>
    <p class="card-report-summary">{{ plan.summary }}</p>
    <ul class="report-lines">
      <li v-for="line in plan.lines" :key="line.lineId" class="report-line"
        :class="`is-${line.status}`" :data-testid="`report-line-${line.lineId}`" :data-status="line.status">
        <div class="report-line-head">
          <span class="report-order">{{ String(line.order).padStart(2, '0') }}</span>
          <strong>{{ line.name }}</strong>
          <span v-if="line.anchored" class="report-anchor" :data-column="line.anchorX">节目名起列 {{ numberLabel(line.anchorX ?? 0) }} 点</span>
          <StatusPill :tone="line.status === 'justified' ? 'good' : 'warn'">{{ statusText(line.status, line.shortage) }}</StatusPill>
        </div>
        <p v-if="!line.valid" class="feedback">{{ line.error }}</p>
        <ol v-else class="report-gaps">
          <li v-for="gap in line.gaps" :key="gap.gapId" :data-testid="`report-gap-${gap.gapId}`">
            <span class="report-gap-index">第{{ gap.index + 1 }}缝</span>
            <span class="report-gap-width">宽 {{ gap.base + gap.width }} 点</span>
            <span class="report-gap-method">{{ comboText(gap.combo) }}</span>
          </li>
        </ol>
        <p v-if="line.status !== 'justified'" class="report-reason">{{ line.reason }}</p>
      </li>
    </ul>
  </section>
</template>
