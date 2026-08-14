<script setup lang="ts">
import { ref, computed } from 'vue'

interface Target {
  ext: string
  kind: 'image' | 'audio' | 'video'
}

interface AnalyzeFile {
  uploadId: string
  fileName: string
  size: number
  kind: 'image' | 'audio' | 'video' | 'unknown'
  mime: string | null
  width: number | null
  height: number | null
  durationSec: number | null
  targets: Target[]
}

type JobStatus = 'queued' | 'running' | 'done' | 'error'

interface FileJob {
  status: JobStatus
  /** 0-100,null = 无法精确计算(如图片),显示不确定进度条 */
  progress: number | null
  stage: string
  targetExt: string
  downloadUrl: string | null
  error: string | null
}

interface SseEvent {
  type: 'status' | 'progress' | 'done' | 'error'
  status?: JobStatus
  percent?: number | null
  stage?: string
  downloadUrl?: string
  error?: string
}

const dragActive = ref(false)
const analyzing = ref(false)
const error = ref('')
const fileInput = ref<HTMLInputElement | null>(null)
const files = ref<AnalyzeFile[]>([])
/** 每个文件当前进行的转换任务(uploadId → job) */
const jobs = ref<Record<string, FileJob>>({})
/** 画质档:undefined=自动(参数自动推断),90=高质量,20=小体积 */
const quality = ref<number | undefined>(undefined)
const QUALITY_LEVELS = [
  { label: '自动', value: undefined },
  { label: '高质量', value: 90 },
  { label: '小体积', value: 20 },
] as const

const targetLabel: Record<string, string> = {
  jpeg: 'JPEG', png: 'PNG', webp: 'WebP', avif: 'AVIF', gif: 'GIF', tiff: 'TIFF',
  mp3: 'MP3', m4a: 'M4A', wav: 'WAV', ogg: 'OGG', opus: 'Opus', flac: 'FLAC', aac: 'AAC',
  mp4: 'MP4', webm: 'WebM', mkv: 'MKV', mov: 'MOV', avi: 'AVI',
}

function kindLabel(kind: AnalyzeFile['kind']): string {
  switch (kind) {
    case 'image': return '图片'
    case 'audio': return '音频'
    case 'video': return '视频'
    default: return '未知类型'
  }
}

/** 全部文件是否同一种类(同类时顶部出现"一键全部转换") */
const uniformKind = computed<AnalyzeFile['kind'] | null>(() => {
  if (files.value.length === 0) return null
  const kinds = new Set(files.value.map((f) => f.kind))
  return kinds.size === 1 ? files.value[0].kind : null
})

const doneCount = computed(() => Object.values(jobs.value).filter((j) => j.status === 'done').length)
const runningCount = computed(() =>
  Object.values(jobs.value).filter((j) => j.status === 'queued' || j.status === 'running').length,
)

function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`
  return `${(n / 1024 / 1024).toFixed(1)} MB`
}

function fileMeta(f: AnalyzeFile): string {
  const parts = [kindLabel(f.kind), formatBytes(f.size)]
  if (f.width && f.height) parts.push(`${f.width} × ${f.height}`)
  if (f.durationSec) parts.push(`${f.durationSec.toFixed(1)} 秒`)
  return parts.join(' · ')
}

function activeJob(f: AnalyzeFile): FileJob | undefined {
  return jobs.value[f.uploadId]
}

function stageLabel(s: string): string {
  switch (s) {
    case 'started': return '准备中'
    case 'encoding': return '转码中'
    case 'done': return '完成'
    default: return s
  }
}

function onDrop(e: DragEvent): void {
  dragActive.value = false
  const fl = e.dataTransfer?.files
  if (fl?.length) void analyzeFiles(fl)
}

function onPick(): void {
  fileInput.value?.click()
}

function onFileInput(e: Event): void {
  const fl = (e.target as HTMLInputElement).files
  if (fl?.length) void analyzeFiles(fl)
}

async function analyzeFiles(fl: FileList): Promise<void> {
  analyzing.value = true
  error.value = ''
  files.value = []
  jobs.value = {}
  const fd = new FormData()
  for (const f of Array.from(fl)) fd.append('file', f)
  try {
    const res = await fetch('/api/analyze', { method: 'POST', body: fd })
    if (!res.ok) throw new Error(((await res.json()) as { error?: string }).error ?? '分析失败')
    const data = (await res.json()) as { files: AnalyzeFile[] }
    files.value = data.files
  } catch (e) {
    error.value = (e as Error).message
  } finally {
    analyzing.value = false
  }
}

async function startJob(f: AnalyzeFile, ext: string): Promise<void> {
  const key = f.uploadId
  jobs.value[key] = {
    status: 'queued', progress: 0, stage: '排队中', targetExt: ext, downloadUrl: null, error: null,
  }
  let res: Response
  try {
    res = await fetch('/api/jobs', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ uploadId: f.uploadId, targetExt: ext, quality: quality.value }),
    })
  } catch (e) {
    jobs.value[key] = { ...jobs.value[key], status: 'error', error: (e as Error).message }
    return
  }
  if (!res.ok) {
    const msg = (((await res.json().catch(() => ({}))) as { error?: string }).error ?? '转换失败')
    jobs.value[key] = { ...jobs.value[key], status: 'error', error: msg }
    return
  }
  const { jobId } = (await res.json()) as { jobId: string }

  // M3:SSE 实时进度(EventSource 断线自动重连,服务端重连会补发快照)
  const es = new EventSource(`/api/jobs/${jobId}/events`)
  es.onmessage = (ev: MessageEvent) => {
    let data: SseEvent
    try {
      data = JSON.parse(ev.data) as SseEvent
    } catch {
      return
    }
    const cur = jobs.value[key]
    if (!cur) {
      es.close()
      return
    }
    switch (data.type) {
      case 'status':
        cur.status = data.status ?? cur.status
        break
      case 'progress':
        cur.progress = data.percent ?? null
        if (data.stage) cur.stage = stageLabel(data.stage)
        break
      case 'done':
        jobs.value[key] = {
          ...cur, status: 'done', progress: 100, stage: '完成', downloadUrl: data.downloadUrl ?? null,
        }
        es.close()
        break
      case 'error':
        jobs.value[key] = { ...cur, status: 'error', error: data.error ?? '转换失败' }
        es.close()
        break
    }
  }
  es.onerror = () => {
    // EventSource 会自动重连;连不上时保持当前状态即可
    const cur = jobs.value[key]
    if (cur && cur.status === 'queued') cur.stage = '连接中…'
  }
}

/** 一键把所有文件转成同一种格式(仅同类文件时显示) */
function convertAll(ext: string): void {
  for (const f of files.value) void startJob(f, ext)
}
</script>

<template>
  <main class="page">
    <header class="header">
      <h1>FileForge</h1>
      <p class="subtitle">全能文件格式转换 · 本地处理,文件不出你的机器</p>
    </header>

    <section
      class="dropzone"
      :class="{ active: dragActive, hasFile: files.length > 0 }"
      @dragover.prevent="dragActive = true"
      @dragleave="dragActive = false"
      @drop.prevent="onDrop"
      @click="onPick"
    >
      <input ref="fileInput" type="file" hidden multiple @change="onFileInput" />
      <div v-if="analyzing" class="state">正在分析文件…</div>
      <div v-else-if="files.length" class="state">
        <div class="drop-icon">⇧</div>
        <p class="hint">{{ files.length }} 个文件已就绪 · 点击或拖入可重新选择</p>
      </div>
      <div v-else class="state">
        <div class="drop-icon">⇩</div>
        <p class="hint">把文件拖到这里,或点击选择(支持多选)</p>
      </div>
    </section>

    <p v-if="error" class="error">{{ error }}</p>

    <!-- 批量汇总:文件数 + 画质档 + 进度 -->
    <div v-if="files.length" class="summary">
      <span class="summary-count">{{ files.length }} 个文件</span>
      <span v-if="runningCount" class="summary-running">{{ runningCount }} 个转换中</span>
      <span v-if="doneCount" class="summary-done">{{ doneCount }}/{{ files.length }} 完成</span>
      <span class="quality-picker">
        画质
        <button
          v-for="l in QUALITY_LEVELS"
          :key="l.label"
          class="quality-btn"
          :class="{ active: quality === l.value }"
          @click="quality = l.value"
        >
          {{ l.label }}
        </button>
      </span>
    </div>

    <!-- 同类文件:顶部一键全部转换 -->
    <section v-if="uniformKind && uniformKind !== 'unknown'" class="targets all">
      <h2>全部转换为</h2>
      <div class="target-grid">
        <button
          v-for="t in files[0].targets"
          :key="t.ext"
          class="target-btn"
          @click="convertAll(t.ext)"
        >
          <span class="target-ext">{{ targetLabel[t.ext] ?? t.ext.toUpperCase() }}</span>
          <span class="target-kind">{{ t.kind }}</span>
        </button>
      </div>
    </section>

    <!-- 文件列表 -->
    <section v-if="files.length" class="file-list">
      <div v-for="f in files" :key="f.uploadId" class="file-card">
        <div class="file-head">
          <span class="file-name">{{ f.fileName }}</span>
          <span class="file-meta">{{ fileMeta(f) }}</span>
          <span v-if="f.kind === 'unknown'" class="file-unsupported">暂不支持此类型</span>
        </div>

        <!-- 混合类型时逐个转换;同类时每文件只显示任务状态 -->
        <div v-if="!uniformKind || uniformKind === 'unknown'" class="target-grid per-file">
          <button
            v-for="t in f.targets"
            :key="t.ext"
            class="target-btn"
            :disabled="!!activeJob(f)"
            @click="startJob(f, t.ext)"
          >
            <span class="target-ext">{{ targetLabel[t.ext] ?? t.ext.toUpperCase() }}</span>
            <span class="target-kind">{{ t.kind }}</span>
          </button>
          <p v-if="f.targets.length === 0" class="hint">该文件类型暂不支持转换</p>
        </div>

        <!-- 该文件的转换任务状态 -->
        <div v-if="activeJob(f)" class="jobline" :class="activeJob(f)!.status">
          <template v-if="activeJob(f)!.status === 'done'">
            <span class="job-ok">✓ {{ f.fileName }} → {{ activeJob(f)!.targetExt.toUpperCase() }} 完成</span>
            <a class="download-btn small" :href="activeJob(f)!.downloadUrl ?? '#'">下载</a>
          </template>
          <template v-else-if="activeJob(f)!.status === 'error'">
            <span class="job-err">✕ {{ activeJob(f)!.error }}</span>
          </template>
          <template v-else>
            <span class="job-label">{{ activeJob(f)!.stage }}</span>
            <div
              class="progress"
              :class="{ indeterminate: activeJob(f)!.progress == null || activeJob(f)!.progress === 0 }"
            >
              <div class="progress-bar" :style="{ width: (activeJob(f)!.progress ?? 0) + '%' }"></div>
            </div>
          </template>
        </div>
      </div>
    </section>

    <footer class="footer">本地处理 · 不上传任何第三方服务</footer>
  </main>
</template>
