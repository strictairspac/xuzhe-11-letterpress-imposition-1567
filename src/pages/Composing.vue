<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { meta } from '../core/workspace'
import { scenarios } from '../domain/controls'
import type { Field, InputValue, Role } from '../core/types'
import type { CardPlan, Combo } from '../domain/card'
import { useWorkspace, workspace } from '../store'
import SectionHead from '../components/SectionHead.vue'
import ScenarioPicker from '../components/ScenarioPicker.vue'
import FieldInput from '../components/FieldInput.vue'
import TrayMeter from '../components/TrayMeter.vue'
import ComposingBoard from '../components/ComposingBoard.vue'
import GapInspector from '../components/GapInspector.vue'

type Outcome = { ok: true; message: string } | { ok: false; error: string }

const app = useWorkspace()
const card = computed(() => app.state.card)
const role = computed<Role>(() => app.state.role)
const reader = computed(() => role.value === 'reader')
const plan = computed(() => card.value.plan)

const scenarioIndex = ref(Math.max(0, scenarios.findIndex(scene => scene.name === card.value.scenario)))
const notice = ref('')
const error = ref('')
const selectedGap = ref<string | null>(null)
const highlightId = ref<string | null>(null)
const confirmReset = ref(false)
const restored = ref(false)
let highlightTimer: ReturnType<typeof setTimeout> | undefined

const deskFields: Field[] = [
  { key: 'frame', label: '版框净宽', type: 'number', unit: '点', min: 10, max: 600 },
  { key: 'minGap', label: '每处最小留白', type: 'number', unit: '点', min: 0, max: 30 },
  { key: 'tray3', label: '3 点空铅盘', type: 'number', unit: '片', min: 0, max: 100 },
  { key: 'tray5', label: '5 点空铅盘', type: 'number', unit: '片', min: 0, max: 100 },
  { key: 'tray8', label: '8 点空铅盘', type: 'number', unit: '片', min: 0, max: 100 },
]

function fieldValue(key: string): InputValue {
  if (key === 'tray3') return card.value.tray[0]
  if (key === 'tray5') return card.value.tray[1]
  if (key === 'tray8') return card.value.tray[2]
  return card.value[key as 'frame' | 'minGap']
}

function handleOutcome(outcome: Outcome) {
  if (outcome.ok) {
    notice.value = outcome.message
    error.value = ''
  } else {
    error.value = outcome.error
    notice.value = ''
  }
}

function chooseScenario(index: number) {
  scenarioIndex.value = index
  selectedGap.value = null
  confirmReset.value = false
  handleOutcome(workspace.applyDeskScenario(index))
}

function onFieldChange(key: string, value: InputValue) {
  const num = typeof value === 'number' ? value : Number(value)
  if (key === 'tray3' || key === 'tray5' || key === 'tray8') {
    const tray: Combo = [...card.value.tray] as Combo
    tray[key === 'tray3' ? 0 : key === 'tray5' ? 1 : 2] = Number.isFinite(num) ? num : 0
    workspace.updateCardSetup({ tray })
  } else if (key === 'frame') {
    workspace.updateCardSetup({ frame: num })
  } else if (key === 'minGap') {
    workspace.updateCardSetup({ minGap: num })
  }
}

function runPlan() {
  handleOutcome(workspace.planCard())
}
function onInstallGap(gapId: string) {
  handleOutcome(workspace.installGap(gapId))
}
function onRemoveGap(gapId: string) {
  handleOutcome(workspace.removeGap(gapId))
}
function onSwap(gapId: string, combo: Combo) {
  handleOutcome(workspace.swapGap(gapId, combo))
}
function onInstallRow(lineId: string) {
  handleOutcome(workspace.installLine(lineId))
}
function onInstallAll() {
  handleOutcome(workspace.installAll())
}
function onSetAnchor(lineId: string, index: number) {
  handleOutcome(workspace.setAnchor(lineId, index))
}
function selectGap(gapId: string) {
  selectedGap.value = gapId
}
function highlightLine(lineId: string) {
  highlightId.value = lineId
  document.getElementById(`desk-row-${lineId}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' })
  if (highlightTimer) clearTimeout(highlightTimer)
  highlightTimer = setTimeout(() => { highlightId.value = null }, 3200)
}
function doReset() {
  if (!confirmReset.value) {
    confirmReset.value = true
    return
  }
  confirmReset.value = false
  selectedGap.value = null
  handleOutcome(workspace.resetCardProgress())
}

const installCount = computed(() => Object.keys(card.value.installs).length)
const stuckLines = computed(() => plan.value?.lines.filter(line => plan.value?.stuckLineIds.includes(line.lineId)) ?? [])

/**
 * 已签发的方案单保持稳定；实装台账（含同宽换片）实时覆盖到对应字缝，
 * 使排台表与明细始终显示“实装位置和配法”。显式补排才会重算余缝方案。
 */
const displayPlan = computed<CardPlan | null>(() => {
  const source = plan.value
  if (!source) return null
  let changed = false
  const lines = source.lines.map(line => {
    let lineChanged = false
    const gaps = line.gaps.map(gap => {
      const inst = card.value.installs[gap.gapId]
      if (!inst) return gap
      lineChanged = true
      changed = true
      return { ...gap, combo: [...inst.pieces] as Combo, width: inst.width, kind: 'installed' as const }
    })
    return lineChanged ? { ...line, gaps } : line
  })
  return changed ? { ...source, lines } : source
})

onMounted(() => {
  if (Object.keys(card.value.installs).length > 0) restored.value = true
  const outcome = workspace.ensureCardPlan()
  if (!outcome.ok) error.value = outcome.error
  ;(window as unknown as { __cardDesk?: Record<string, unknown> }).__cardDesk = {
    state: () => workspace.state().card,
    plan: () => workspace.planCard(),
    installGap: (gapId: string) => workspace.installGap(gapId),
    installLine: (lineId: string) => workspace.installLine(lineId),
    installAll: () => workspace.installAll(),
    removeGap: (gapId: string) => workspace.removeGap(gapId),
    swapGap: (gapId: string, combo: Combo) => workspace.swapGap(gapId, combo),
    setAnchor: (lineId: string, index: number) => workspace.setAnchor(lineId, index),
    reset: () => workspace.resetCardProgress(),
  }
})

onBeforeUnmount(() => {
  if (highlightTimer) clearTimeout(highlightTimer)
  delete (window as unknown as { __cardDesk?: unknown }).__cardDesk
})
</script>

<template>
  <main class="composing-page">
    <SectionHead :title="meta.modules[0]" hint="标记每行节目名的起始字粒与可塞铅的字缝，逐缝给出塞法；整张卡共用一盘空铅，行尾都得齐到版框。">
      <div class="head-progress" data-testid="progress-strip">
        <StatusPill :tone="installCount ? 'good' : 'neutral'">已实装 {{ installCount }} 缝</StatusPill>
        <StatusPill :tone="plan?.complete ? 'good' : 'warn'">
          {{ plan ? `${plan.justifiedCount}/${plan.totalLineCount} 行齐版` : '尚未配宽' }}
        </StatusPill>
        <StatusPill :tone="plan?.stuckLineIds.length ? 'warn' : 'good'">
          {{ plan?.stuckLineIds.length ? `${plan.stuckLineIds.length} 行卡住` : '无卡住行' }}
        </StatusPill>
      </div>
    </SectionHead>

    <p v-if="restored" class="restore-banner" data-testid="restored-banner" role="status">
      已恢复上次中断前的实装位置与各缝配法；已装空铅原位保留，补排不会重复扣铅。
    </p>

    <div class="desk-layout">
      <aside class="panel desk-controls" data-testid="desk-controls" aria-label="排台参数与空铅盘">
        <h2>版框与空铅盘</h2>
        <ScenarioPicker :active="scenarioIndex" @choose="chooseScenario" />
        <div class="form-grid compact desk-fields">
          <FieldInput v-for="field in deskFields" :key="field.key" :field="field"
            :value="fieldValue(field.key)" @change="onFieldChange(field.key, $event)" />
        </div>
        <TrayMeter :tray="card.tray" :installs="card.installs" />
        <div class="actions desk-actions">
          <AppButton primary data-testid="plan-button" :disabled="reader" @click="runPlan">
            {{ installCount ? '补排重试（已装不动）' : '生成各缝塞法' }}
          </AppButton>
          <AppButton data-testid="install-all-button" :disabled="reader" @click="onInstallAll">实装全部可装缝</AppButton>
          <AppButton :data-testid="confirmReset ? 'reset-confirm-button' : 'reset-button'" :disabled="reader" @click="doReset">
            {{ confirmReset ? '再点一次确认清空' : '清空实装进度' }}
          </AppButton>
        </div>
        <p v-if="notice" class="notice" data-testid="desk-notice" role="status">{{ notice }}</p>
        <p v-if="error" class="feedback" data-testid="desk-error" role="alert">{{ error }}</p>
        <p v-if="reader" class="feedback">访客身份仅可查看；切换到录入员或复核员后可实装与换法。</p>
      </aside>

      <section class="desk-main">
        <section class="panel stuck-panel" data-testid="stuck-panel" aria-label="卡住的行">
          <h2>卡住的行</h2>
          <p v-if="!plan">正在按六行登版顺序建立字粒与字缝…</p>
          <template v-else-if="stuckLines.length">
            <p>以下行按当前空铅盘排不齐。已装进度全部保留，点击行名可在排台表中定位：</p>
            <ul class="stuck-list">
              <li v-for="line in stuckLines" :key="line.lineId">
                <button type="button" class="stuck-row" :data-testid="`stuck-row-${line.lineId}`" @click="highlightLine(line.lineId)">
                  <strong><span class="stuck-order">{{ line.order }}.</span> {{ line.name }}</strong>
                  <span class="stuck-reason">{{ line.reason }}</span>
                </button>
              </li>
            </ul>
          </template>
          <p v-else class="stuck-clear" data-testid="stuck-clear">
            没有卡住的行：各行行尾均齐到版框，三折节目名从同一列起。
          </p>
        </section>

        <ComposingBoard v-if="displayPlan" :plan="displayPlan" :role="role" :selected-gap-id="selectedGap" :highlight-id="highlightId"
          @select-gap="selectGap" @install-gap="onInstallGap" @remove-gap="onRemoveGap"
          @install-row="onInstallRow" @set-anchor="onSetAnchor" />
        <section v-else class="panel"><h2>排台准备中</h2><p>正在装载样例节目卡…</p></section>

        <GapInspector v-if="displayPlan" :plan="displayPlan" :selected-gap-id="selectedGap" :role="role"
          @install="onInstallGap" @remove="onRemoveGap" @swap="onSwap" @close="selectedGap = null" />
      </section>
    </div>
  </main>
</template>
