<script setup lang="ts">
import { ref, computed } from 'vue'

interface Target {
  ext: string
  kind: 'image' | 'audio' | 'video'
}

interface AnalyzeResult {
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

interface JobResult {
  id: string
  status: 'running' | 'done' | 'error'
  progress: number
  inputName: string
  targetExt: string
  error: string | null
  downloadUrl: string | null
}

const dragActive = ref(false)
const analyzing = ref(false)
const converting = ref(false)
const error = ref('')
const fileInput = ref<HTMLInputElement | null>(null)
const info = ref<AnalyzeResult | null>(null)
const job = ref<JobResult | null>(null)
const activeExt = ref('')

const kindLabel = computed(() => {
  switch (info.value?.kind) {
    case 'image': return '图片'
    case 'audio': return '音频'
    case 'video': return '视频'
    default: return '未知类型'
  }
})

const extraMeta = computed(() => {
  const i = info.value
  if (!i) return ''
  if (i.width && i.height) return `${i.width} × ${i.height}`
  if (i.durationSec) return `${i.durationSec.toFixed(1)} 秒`
  return ''
})

const targetLabel = computed<Record<string, string>>(() => ({
  jpeg: 'JPEG', png: 'PNG', webp: 'WebP', avif: 'AVIF', gif: 'GIF', tiff: 'TIFF',
  mp3: 'MP3', m4a: 'M4A', wav: 'WAV', ogg: 'OGG', opus: 'Opus', flac: 'FLAC', aac: 'AAC',
  mp4: 'MP4', webm: 'WebM', mkv: 'MKV', mov: 'MOV', avi: 'AVI',
}))

function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`
  return `${(n / 1024 / 1024).toFixed(1)} MB`
}

function onDrop(e: DragEvent): void {
  dragActive.value = false
  const file = e.dataTransfer?.files?.[0]
  if (file) void analyze(file)
}

function onPick(): void {
  fileInput.value?.click()
}

function onFileInput(e: Event): void {
  const file = (e.target as HTMLInputElement).files?.[0]
  if (file) void analyze(file)
}

async function analyze(file: File): Promise<void> {
  analyzing.value = true
  error.value = ''
  info.value = null
  job.value = null
  activeExt.value = ''
  const fd = new FormData()
  fd.append('file', file)
  try {
    const res = await fetch('/api/analyze', { method: 'POST', body: fd })
    if (!res.ok) throw new Error(((await res.json()) as { error?: string }).error ?? '分析失败')
    info.value = (await res.json()) as AnalyzeResult
  } catch (e) {
    error.value = (e as Error).message
  } finally {
    analyzing.value = false
  }
}

async function convertTo(ext: string): Promise<void> {
  if (!info.value) return
  converting.value = true
  error.value = ''
  activeExt.value = ext
  job.value = null
  try {
    const res = await fetch('/api/jobs', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ uploadId: info.value.uploadId, targetExt: ext }),
    })
    if (!res.ok) throw new Error(((await res.json()) as { error?: string }).error ?? '转换失败')
    const { jobId } = (await res.json()) as { jobId: string }
    // M2 同步执行,轮询拿最终状态;M3 换成 SSE 实时进度
    for (let i = 0; i < 40; i++) {
      const jr = await fetch(`/api/jobs/${jobId}`)
      const j = (await jr.json()) as JobResult
      if (j.status === 'done' || j.status === 'error') {
        job.value = j
        return
      }
      await new Promise((r) => setTimeout(r, 300))
    }
    throw new Error('转换超时,请稍后重试')
  } catch (e) {
    error.value = (e as Error).message
  } finally {
    converting.value = false
  }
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
      :class="{ active: dragActive, hasFile: !!info }"
      @dragover.prevent="dragActive = true"
      @dragleave="dragActive = false"
      @drop.prevent="onDrop"
      @click="onPick"
    >
      <input ref="fileInput" type="file" hidden @change="onFileInput" />
      <div v-if="analyzing" class="state">正在分析文件…</div>
      <div v-else-if="info" class="state">
        <div class="file-chip">
          <span class="file-name">{{ info.fileName }}</span>
          <span class="file-meta">{{ kindLabel }} · {{ formatBytes(info.size) }}{{ extraMeta ? ' · ' + extraMeta : '' }}</span>
        </div>
        <p class="hint">点击或拖入新文件可重新选择</p>
      </div>
      <div v-else class="state">
        <div class="drop-icon">⇩</div>
        <p class="hint">把文件拖到这里,或点击选择文件</p>
      </div>
    </section>

    <p v-if="error" class="error">{{ error }}</p>

    <section v-if="info" class="targets">
      <h2>转换为</h2>
      <div class="target-grid">
        <button
          v-for="t in info.targets"
          :key="t.ext"
          class="target-btn"
          :disabled="converting"
          :class="{ active: activeExt === t.ext }"
          @click="convertTo(t.ext)"
        >
          <span class="target-ext">{{ targetLabel[t.ext] ?? t.ext.toUpperCase() }}</span>
          <span class="target-kind">{{ t.kind }}</span>
        </button>
      </div>
      <p v-if="converting" class="busy">正在转换…</p>
    </section>

    <section v-if="job" class="result" :class="job.status">
      <template v-if="job.status === 'done'">
        <div class="result-icon">✓</div>
        <p>转换完成:<strong>{{ job.inputName }} → {{ job.targetExt.toUpperCase() }}</strong></p>
        <a class="download-btn" :href="job.downloadUrl ?? '#'">下载结果</a>
      </template>
      <template v-else-if="job.status === 'error'">
        <div class="result-icon err">✕</div>
        <p>转换失败:{{ job.error }}</p>
      </template>
    </section>

    <footer class="footer">本地处理 · 不上传任何第三方服务</footer>
  </main>
</template>
