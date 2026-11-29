import { useEffect, useRef, useState } from 'react'
import {
  Bot,
  CheckCircle2,
  Eraser,
  LoaderCircle,
  Send,
  Sparkles,
  Square,
  Terminal,
  Wrench,
  XCircle,
} from 'lucide-react'
import { api } from '../api'
import { ChatText } from './ChatText'
import type { AgentEvent, AgentTool, ChatTurn } from '../types'

type StatusStep = { kind: 'status'; step: number; message: string }
type ToolStep = {
  kind: 'tool'
  callId: string
  name: string
  server: string
  arguments: Record<string, unknown>
  status: 'running' | 'ok' | 'error'
  latencyMs?: number
  preview?: string
}
type Step = StatusStep | ToolStep

interface Exchange {
  id: string
  question: string
  steps: Step[]
  final?: string
  error?: string
  running: boolean
  stepsUsed?: number
  usage?: number
}

const SUGGESTIONS = [
  '总结最近一次筛查，并给出今天最该做的一件事',
  '我的近三次视力趋势怎么样？有没有变差？',
  '查一下知识库里关于干眼和屏幕时长的建议，再结合我的档案回答',
]

function makeId() {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID()
  return `${Date.now()}-${Math.random().toString(16).slice(2)}`
}

export function AgentPanel() {
  const [tools, setTools] = useState<AgentTool[]>([])
  const [toolError, setToolError] = useState('')
  const [exchanges, setExchanges] = useState<Exchange[]>([])
  const [input, setInput] = useState('')
  const [pending, setPending] = useState(false)
  const endRef = useRef<HTMLDivElement | null>(null)
  const abortRef = useRef<AbortController | null>(null)

  const loadTools = () => {
    setToolError('')
    api
      .agentTools()
      .then((data) => {
        setTools(data.tools)
        setToolError('')
      })
      .catch((err) => setToolError(err instanceof Error ? err.message : 'MCP 服务不可用'))
  }

  useEffect(() => {
    loadTools()
    return () => abortRef.current?.abort()
  }, [])

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
  }, [exchanges, pending])

  const updateExchange = (id: string, updater: (item: Exchange) => Exchange) => {
    setExchanges((prev) => prev.map((item) => (item.id === id ? updater(item) : item)))
  }

  const send = async (text: string) => {
    const question = text.trim()
    if (!question || pending) return
    const id = makeId()
    const history: ChatTurn[] = []
    for (const item of exchanges) {
      history.push({ role: 'user', content: item.question })
      if (item.final) history.push({ role: 'assistant', content: item.final })
    }
    setInput('')
    setPending(true)
    setExchanges((prev) => [
      ...prev,
      { id, question, steps: [], running: true },
    ])
    const controller = new AbortController()
    abortRef.current = controller
    let sawTerminal = false

    try {
      await api.agentStream(
        question,
        history.slice(-6),
        (event: AgentEvent) => {
          if (event.type === 'status') {
            updateExchange(id, (item) => ({
              ...item,
              steps: [...item.steps, { kind: 'status', step: event.step, message: event.message }],
            }))
          } else if (event.type === 'tools') {
            setTools(event.tools)
          } else if (event.type === 'tool_call') {
            updateExchange(id, (item) => ({
              ...item,
              steps: [
                ...item.steps,
                {
                  kind: 'tool',
                  callId: event.id,
                  name: event.name,
                  server: event.server,
                  arguments: event.arguments,
                  status: 'running',
                },
              ],
            }))
          } else if (event.type === 'tool_result') {
            updateExchange(id, (item) => ({
              ...item,
              steps: item.steps.map((step) =>
                step.kind === 'tool' && step.callId === event.id
                  ? {
                      ...step,
                      status: event.ok ? 'ok' : 'error',
                      latencyMs: event.latencyMs,
                      preview: event.preview,
                    }
                  : step,
              ),
            }))
          } else if (event.type === 'final') {
            sawTerminal = true
            updateExchange(id, (item) => ({
              ...item,
              final: event.content,
              running: false,
              stepsUsed: event.steps,
              usage: event.usage,
            }))
          } else if (event.type === 'error') {
            sawTerminal = true
            updateExchange(id, (item) => ({ ...item, error: event.message, running: false }))
          }
        },
        controller.signal,
      )
      if (!sawTerminal) {
        updateExchange(id, (item) =>
          item.final || item.error
            ? { ...item, running: false }
            : { ...item, error: '连接结束但没有收到最终回答，请重试', running: false },
        )
      }
    } catch (err) {
      const message =
        err instanceof DOMException && err.name === 'AbortError'
          ? '已停止本次 Agent 运行'
          : err instanceof Error
            ? err.message
            : 'Agent 请求失败'
      updateExchange(id, (item) => ({ ...item, error: message, running: false }))
    } finally {
      abortRef.current = null
      setPending(false)
    }
  }

  const stop = () => abortRef.current?.abort()

  const clear = () => {
    if (pending) stop()
    setExchanges([])
  }

  return (
    <div className="agent-panel">
      <div className="agent-panel-status">
        <div className="agent-tools">
          {tools.map((tool) => (
            <span key={tool.name} className="agent-tool-chip" title={tool.description}>
              <Wrench size={11} /> {tool.name}
              <span className="tiny muted">{tool.server}</span>
            </span>
          ))}
          {!tools.length && !toolError && <span className="tiny muted"><LoaderCircle size={12} className="spin" /> 正在发现 MCP 工具…</span>}
        </div>
        <div className="agent-mcp-status">
          <span className={`status-dot ${toolError ? 'mock' : ''}`} />
          <div>
            <strong>{toolError ? 'MCP 未连接' : `MCP 已连接 · ${tools.length} 个工具`}</strong>
            <div className="tiny muted">{toolError ? toolError : 'stdio transport'}</div>
            {toolError && (
              <button type="button" className="btn ghost small" style={{ marginTop: 4 }} onClick={loadTools}>
                重试连接
              </button>
            )}
          </div>
        </div>
      </div>

      {!exchanges.length && (
        <section className="card agent-empty">
          <Sparkles size={20} style={{ color: 'var(--pine)' }} />
          <div>
            <h3>试试让 Agent 做一次多步查询</h3>
            <p className="small muted">例如：先读最近筛查，再看趋势，最后结合知识库给出今天的行动建议。</p>
            <div className="agent-suggestions">
              {SUGGESTIONS.map((item) => (
                <button key={item} className="chat-suggestion" onClick={() => void send(item)} disabled={pending}>
                  {item}
                </button>
              ))}
            </div>
          </div>
        </section>
      )}

      <div className="agent-thread">
        {exchanges.map((exchange) => (
          <article key={exchange.id} className="agent-exchange">
            <div className="agent-question">
              <span className="agent-avatar"><Bot size={14} /></span>
              <div>
                <div className="tiny muted">你</div>
                <div className="agent-question-text">{exchange.question}</div>
              </div>
            </div>

            {exchange.steps.length > 0 && (
              <div className="agent-trace">
                <div className="agent-trace-title"><Terminal size={13} /> 工具调用轨迹</div>
                {exchange.steps.map((step, index) =>
                  step.kind === 'status' ? (
                    <div key={`s-${index}`} className="agent-status">
                      <span className={`status-dot ${exchange.running ? '' : 'done'}`} />
                      <span>{step.message}</span>
                    </div>
                  ) : (
                    <div key={`t-${step.callId}-${index}`} className={`tool-step ${step.status}`}>
                      <div className="tool-step-head">
                        <div className="tool-step-name">
                          {step.status === 'running' ? (
                            <LoaderCircle size={13} className="spin" />
                          ) : step.status === 'ok' ? (
                            <CheckCircle2 size={13} />
                          ) : (
                            <XCircle size={13} />
                          )}
                          <strong>{step.name}</strong>
                          <span className="tag">{step.server}</span>
                        </div>
                        <span className="tiny mono muted">
                          {step.status === 'running' ? 'running' : `${step.latencyMs ?? 0} ms`}
                        </span>
                      </div>
                      <pre className="tool-args">{JSON.stringify(step.arguments, null, 2)}</pre>
                      {step.preview && (
                        <pre className="tool-preview">{step.preview}{step.preview.length >= 600 ? '…' : ''}</pre>
                      )}
                    </div>
                  ),
                )}
              </div>
            )}

            {exchange.final && (
              <div className="agent-answer">
                <div className="agent-answer-head">
                  <span className="agent-avatar assistant"><Sparkles size={13} /></span>
                  <div>
                    <strong>Agent 回答</strong>
                    <div className="tiny muted">
                      {exchange.stepsUsed ? `${exchange.stepsUsed} 步` : ''}
                      {exchange.usage ? ` · ${exchange.usage} tokens` : ''}
                    </div>
                  </div>
                </div>
                <ChatText text={exchange.final} />
              </div>
            )}
            {exchange.error && <div className="error-box" style={{ marginTop: 10 }}>{exchange.error}</div>}
          </article>
        ))}
        <div ref={endRef} />
      </div>

      <form
        className="agent-composer agent-composer-inline"
        onSubmit={(event) => {
          event.preventDefault()
          void send(input)
        }}
      >
        <div className="agent-composer-box">
          <Bot size={16} className="muted" />
          <input
            className="input"
            value={input}
            onChange={(event) => setInput(event.target.value)}
            placeholder="试试：帮我总结最近筛查，并给出今天最该做的一件事"
            disabled={pending}
            aria-label="Agent 输入"
          />
          {pending ? (
            <button className="btn secondary" type="button" onClick={stop}>
              <Square size={13} /> 停止
            </button>
          ) : (
            <button className="btn" type="submit" disabled={!input.trim()}>
              <Send size={14} /> 发送
            </button>
          )}
          <button className="btn ghost small" type="button" onClick={clear} disabled={!exchanges.length && !input}>
            <Eraser size={13} /> 清空
          </button>
        </div>
        <div className="tiny muted agent-footnote">
          Agent 仅通过 MCP 读取本地档案与知识库，不执行写入操作；回答不构成医疗诊断。
        </div>
      </form>
    </div>
  )
}