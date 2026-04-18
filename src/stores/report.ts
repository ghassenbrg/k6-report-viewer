import { defineStore } from 'pinia'
import type { FileMeta, ProcessedReport, ProgressState, TestSummary, WorkerResponse } from '../types'

interface ReportState {
  report: ProcessedReport | null
  fileMeta: FileMeta | null
  progress: ProgressState | null
  partialSummary: Partial<TestSummary> | null
  loading: boolean
  error: string | null
  cancelled: boolean
}

export const useReportStore = defineStore('report', {
  state: (): ReportState => ({
    report: null,
    fileMeta: null,
    progress: null,
    partialSummary: null,
    loading: false,
    error: null,
    cancelled: false
  }),
  actions: {
    startImport(file: File, keepCurrentReport = false) {
      this.fileMeta = {
        name: file.name,
        size: file.size,
        estimatedLines: Math.max(1, Math.round(file.size / 430))
      }
      if (!keepCurrentReport) this.report = null
      this.progress = {
        fileName: file.name,
        fileSize: file.size,
        stage: 'Preparing file',
        bytesRead: 0,
        linesProcessed: 0,
        percentage: 0,
        etaSeconds: null
      }
      this.partialSummary = null
      this.loading = true
      this.error = null
      this.cancelled = false
    },
    applyWorkerMessage(message: WorkerResponse) {
      if (message.type === 'progress') {
        this.progress = message.progress
      } else if (message.type === 'partial-summary') {
        this.partialSummary = message.summary
      } else if (message.type === 'complete') {
        this.report = message.report
        this.loading = false
        this.progress = null
        this.error = null
      } else if (message.type === 'error') {
        this.error = message.message
        this.loading = false
      } else if (message.type === 'cancelled') {
        this.cancelled = true
        this.loading = false
        this.progress = null
      }
    },
    setError(message: string) {
      this.error = message
      this.loading = false
      this.progress = null
    },
    clear() {
      this.report = null
      this.fileMeta = null
      this.progress = null
      this.partialSummary = null
      this.loading = false
      this.error = null
      this.cancelled = false
    }
  }
})
