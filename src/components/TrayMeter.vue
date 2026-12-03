<script setup lang="ts">
import { computed } from 'vue'
import { GAUGES, type Combo, type InstalledGap } from '../domain/card'

const props = defineProps<{ tray: Combo; installs: Record<string, InstalledGap> }>()

const rows = computed(() => GAUGES.map((gauge, index) => {
  let used = 0
  for (const inst of Object.values(props.installs)) used += inst.pieces[index]
  const stock = props.tray[index]
  return {
    gauge,
    stock,
    used,
    left: Math.max(0, stock - used),
    width: gauge,
  }
}))

const totalPoints = computed(() => rows.value.reduce((sum, row) => sum + row.gauge * row.stock, 0))
const usedPoints = computed(() => Object.values(props.installs).reduce((sum, inst) => sum + inst.width, 0))
</script>

<template>
  <section class="tray-meter" data-testid="tray-meter" aria-label="共用空铅盘余量">
    <header><h3>共用空铅盘</h3><small>整卡一盘 · 已扣 {{ usedPoints }} 点 / 盘存 {{ totalPoints }} 点</small></header>
    <dl class="tray-gauges">
      <div v-for="row in rows" :key="row.gauge" class="tray-gauge" :data-testid="`tray-gauge-${row.gauge}`"
        :data-stock="row.stock" :data-used="row.used" :data-remaining="row.left">
        <dt><span class="lead-swatch" :style="{ width: Math.max(18, row.gauge * 3) + 'px' }" />{{ row.gauge }} 点档</dt>
        <dd><strong>{{ row.left }}</strong><small>片剩余</small></dd>
        <p class="tray-detail">盘存 {{ row.stock }} · 已装扣铅 {{ row.used }} 片</p>
      </div>
    </dl>
  </section>
</template>
