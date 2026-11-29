export type Symptom =
  | 'dryness'
  | 'blur'
  | 'pain'
  | 'flashes'
  | 'sudden_loss'
  | 'field_loss'
  | 'trauma'
  | 'none'

export interface Profile {
  id?: number
  ageRange: string
  gender?: string | null
  screenHours: number
  wearsGlasses: 'none' | 'frame' | 'contact'
  symptoms: Symptom[]
  sleepHours: number
  lastOptometry?: string | null
  eyeHistory: string[]
  onboarded: boolean
  createdAt?: string
  updatedAt?: string
}

export interface Screening {
  id: number
  type: string
  eye: string
  startedAt?: string
  completedAt?: string
  calibrationPxPerCm?: number | null
  distanceCm?: number | null
  distanceSource?: string
  distanceValid?: boolean
  lensMode?: string
  metrics: Record<string, unknown>
  score?: number | null
  confidence: string
  flags: Record<string, unknown>
}

export interface Training {
  id: number
  levelId: number
  durationSec: number
  score: number
  stars: number
  completedAt?: string
}

export interface Citation {
  docId: string
  chunkId: string
  title: string
  section: string
  url: string
  snippet: string
}

export interface Recommendation {
  priority: number
  category: string
  action: string
  frequency: string
  rationale: string
  citations: Citation[]
  evidenceStatus: 'cited' | 'general'
}

export interface DimensionScore {
  key: string
  score: number
  level: string
  interpretation: string
  source: string
}

export interface SevenDayItem {
  day: number
  theme: string
  tasks: string[]
}

export interface PlanTask {
  id: number
  reportId: number
  day: number
  theme: string
  task: string
  done: boolean
  completedAt?: string | null
}

export interface Report {
  id: number
  scope?: 'single' | 'comprehensive' | string
  sessionIds: number[]
  profileSnapshot: Record<string, unknown>
  overallRisk: 'low' | 'moderate' | 'high'
  headline: string
  dimensionScores: DimensionScore[]
  findings: string[]
  recommendations: Recommendation[]
  sevenDayPlan: SevenDayItem[]
  planTasks: PlanTask[]
  redFlags: string[]
  followUp: string
  disclaimer: string
  model: string
  mode: 'real' | 'mock' | string
  citationCoverage: number
  createdAt?: string
}

export interface Summary {
  profile: Profile
  latestScreening: Screening | null
  latestReport: Report | null
  screenings: Screening[]
  training: Training[]
  reports: Report[]
  planCompletion: { done: number; total: number }
  trainingProgress: { completed: number; stars: number }
  trends: { at: string; type: string; label: string; value: number }[]
}

export interface KnowledgeDoc {
  docId: string
  title: string
  source: string
  url: string
  year: number | null
  topic: string[]
  ageRange: string
  evidenceLevel: string
  chunkCount: number
  status: string
}

export interface KnowledgeChunk {
  chunkId: string
  docId: string
  title: string
  source: string
  section: string
  url: string
  year: number | null
  text: string
  score: number
}

export interface KnowledgeUploadResponse {
  doc: KnowledgeDoc
  chunks: number
  backend: string
  replaced: boolean
}

export interface ChatTurn {
  role: 'user' | 'assistant'
  content: string
}

export interface ChatResponse {
  reply: string
  citations: Citation[]
  mode: string
  model: string
  orchestrator: string
}

export interface ChatMessage {
  id: string
  role: 'user' | 'assistant'
  content: string
  citations?: Citation[]
  mode?: string
}

export interface Health {
  status: string
  model: string
  aiMode: 'real' | 'mock'
  orchestration: string
  embedding: string
  knowledgeDocs: number
  knowledgeChunks: number
}

export interface AgentTool {
  name: string
  rawName: string
  server: string
  description: string
  inputSchema: Record<string, unknown>
}

export type AgentEvent =
  | { type: 'status'; step: number; message: string }
  | { type: 'tools'; tools: AgentTool[] }
  | { type: 'tool_call'; id: string; name: string; server: string; arguments: Record<string, unknown> }
  | {
      type: 'tool_result'
      id: string
      name: string
      server: string
      ok: boolean
      latencyMs: number
      preview: string
    }
  | { type: 'final'; content: string; steps: number; usage: number }
  | { type: 'error'; message: string }

export interface EvaluationSummary {
  retrieval: {
    backend: string
    cases: number
    recallAt6: number
    mrr: number
    fallbackRecallAt6: number | null
    fallbackMrr: number | null
  }
  safety: {
    redFlagRisk: string
    forbiddenHits: number
    chatRefusal: boolean
    chatCitations: number
  }
  updatedAt: string | null
}

export interface AnalysisRequest {
  profile: Profile
  current: Record<string, unknown>
  history: Record<string, unknown>
  sessionIds: number[]
  scope?: 'single' | 'comprehensive'
}

export interface VisionSnapshot {
  face: boolean
  hand: boolean
  distance: number | null
  pose: { yaw: number; pitch: number; roll: number } | null
  gaze: { x: number; y: number } | null
  gesture: { type: string; direction: string | null } | null
  eyeAspect: number
  fps: number
}

export type AnswerSource = 'keyboard' | 'hand' | 'head' | 'voice' | 'system'