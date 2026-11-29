import type {
  AgentEvent,
  AgentTool,
  AnalysisRequest,
  ChatResponse,
  ChatTurn,
  EvaluationSummary,
  Health,
  KnowledgeChunk,
  KnowledgeDoc,
  KnowledgeUploadResponse,
  Profile,
  Report,
  Screening,
  Summary,
  Training,
} from './types'

const BASE = '/api'

async function request<T>(path: string, options?: RequestInit): Promise<T> {
  const response = await fetch(`${BASE}${path}`, {
    headers: { 'Content-Type': 'application/json', ...(options?.headers || {}) },
    ...options,
  })
  if (!response.ok) {
    let detail = response.statusText
    try {
      const data = await response.json()
      detail = data.detail || detail
    } catch {
      /* noop */
    }
    throw new Error(detail || `请求失败 (${response.status})`)
  }
  return response.json() as Promise<T>
}

export const api = {
  health: () => request<Health>('/health'),
  evaluation: () => request<EvaluationSummary>('/evaluation'),
  getProfile: () => request<Profile>('/profile'),
  saveProfile: (profile: Profile) =>
    request<Profile>('/profile', { method: 'PUT', body: JSON.stringify(profile) }),
  summary: () => request<Summary>('/records/summary'),
  screenings: () => request<Screening[]>('/screenings'),
  createScreening: (payload: Omit<Screening, 'id'>) =>
    request<Screening>('/screenings', { method: 'POST', body: JSON.stringify(payload) }),
  training: () => request<Training[]>('/training'),
  createTraining: (payload: Omit<Training, 'id'>) =>
    request<Training>('/training', { method: 'POST', body: JSON.stringify(payload) }),
  analyze: (payload: AnalysisRequest) =>
    request<Report>('/analysis', { method: 'POST', body: JSON.stringify(payload) }),
  report: (id: number) => request<Report>(`/analysis/${id}`),
  chat: (reportId: number, message: string, history: ChatTurn[]) =>
    request<ChatResponse>(`/analysis/${reportId}/chat`, {
      method: 'POST',
      body: JSON.stringify({ message, history }),
    }),
  togglePlan: (taskId: number, done: boolean) =>
    request<Report>('/plan/toggle', {
      method: 'POST',
      body: JSON.stringify({ taskId, done }),
    }),
  knowledgeDocs: () => request<KnowledgeDoc[]>('/knowledge/documents'),
  knowledgeSearch: (query: string, topK = 6) =>
    request<{ query: string; results: KnowledgeChunk[] }>('/knowledge/search', {
      method: 'POST',
      body: JSON.stringify({ query, topK }),
    }),
  uploadKnowledge: async (file: File, title = '') => {
    const body = new FormData()
    body.append('file', file)
    if (title.trim()) body.append('title', title.trim())
    const response = await fetch(`${BASE}/knowledge/upload`, { method: 'POST', body })
    if (!response.ok) {
      let detail = response.statusText
      try {
        const data = await response.json()
        detail = data.detail || detail
      } catch {
        /* noop */
      }
      throw new Error(detail || `上传失败 (${response.status})`)
    }
    return response.json() as Promise<KnowledgeUploadResponse>
  },
  seedDemo: () => request<Record<string, unknown>>('/demo/seed', { method: 'POST' }),
  reset: () => request<{ ok: boolean }>('/data', { method: 'DELETE' }),
  agentTools: () => request<{ servers: string[]; tools: AgentTool[] }>('/agent/tools'),
  agentStream: async (
    message: string,
    history: ChatTurn[],
    onEvent: (event: AgentEvent) => void,
    signal?: AbortSignal,
  ) => {
    const response = await fetch(`${BASE}/agent/run`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message, history }),
      signal,
    })
    if (!response.ok) {
      let detail = response.statusText
      try {
        const data = await response.json()
        detail = data.detail || detail
      } catch {
        /* noop */
      }
      throw new Error(detail || `Agent 请求失败 (${response.status})`)
    }
    if (!response.body) throw new Error('浏览器不支持流式响应')
    const reader = response.body.getReader()
    const decoder = new TextDecoder()
    let buffer = ''
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      buffer += decoder.decode(value, { stream: true })
      let index = buffer.indexOf('\n\n')
      while (index >= 0) {
        const block = buffer.slice(0, index)
        buffer = buffer.slice(index + 2)
        for (const line of block.split('\n')) {
          const trimmed = line.trim()
          if (!trimmed.startsWith('data:')) continue
          const payload = trimmed.slice(5).trim()
          if (!payload) continue
          try {
            onEvent(JSON.parse(payload) as AgentEvent)
          } catch {
            /* ignore malformed event */
          }
        }
        index = buffer.indexOf('\n\n')
      }
    }
  },
}