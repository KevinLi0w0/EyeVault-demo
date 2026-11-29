import { useEffect, useRef, useState } from 'react'
import { Bot, Link2, Send, Sparkles, User } from 'lucide-react'
import { api } from '../api'
import { ChatText } from './ChatText'
import type { ChatMessage, ChatTurn, Report } from '../types'

const SUGGESTIONS = [
  '我该先做哪一条建议？',
  '散光需要现在去验光吗？',
  '7 天计划怎么安排更现实？',
  '我的眼干和屏幕时间有关吗？',
]

function makeId() {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID()
  return `${Date.now()}-${Math.random().toString(16).slice(2)}`
}

function greeting(report: Report): ChatMessage {
  const modeHint =
    report.mode === 'real'
      ? '我已经读完本次报告和检索到的证据。'
      : '当前是演示报告，我会基于规则建议和知识库片段回答。'
  return {
    id: 'greeting',
    role: 'assistant',
    content: `${modeHint}\n\n本次结论：${report.headline}\n\n你可以继续问我：先做哪一条？散光要不要现在验光？7 天计划怎么安排？`,
    citations: [],
    mode: report.mode,
  }
}

function loadMessages(report: Report): ChatMessage[] {
  try {
    const raw = localStorage.getItem(`eyevault.chat.${report.id}`)
    if (raw) {
      const parsed = JSON.parse(raw)
      if (Array.isArray(parsed) && parsed.length) return parsed
    }
  } catch {
    /* ignore */
  }
  return [greeting(report)]
}

export function ReportChat({ report }: { report: Report }) {
  const [messages, setMessages] = useState<ChatMessage[]>(() => loadMessages(report))
  const [input, setInput] = useState('')
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  const endRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    try {
      localStorage.setItem(
        `eyevault.chat.${report.id}`,
        JSON.stringify(messages.slice(-40)),
      )
    } catch {
      /* ignore quota */
    }
  }, [messages, report.id])

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
  }, [messages, pending])

  const send = async (text: string) => {
    const message = text.trim()
    if (!message || pending) return
    setError('')
    setInput('')
    const userMessage: ChatMessage = { id: makeId(), role: 'user', content: message }
    const nextMessages = [...messages, userMessage]
    setMessages(nextMessages)
    setPending(true)
    const history: ChatTurn[] = nextMessages
      .filter((item) => item.id !== 'greeting')
      .slice(-6)
      .map((item) => ({ role: item.role, content: item.content }))
    try {
      const response = await api.chat(report.id, message, history)
      setMessages((prev) => [
        ...prev,
        {
          id: makeId(),
          role: 'assistant',
          content: response.reply,
          citations: response.citations,
          mode: response.mode,
        },
      ])
    } catch (err) {
      const text = err instanceof Error ? err.message : '对话失败'
      setError(text)
      setMessages((prev) => [
        ...prev,
        {
          id: makeId(),
          role: 'assistant',
          content: `抱歉，这次回答失败了：${text}。你可以稍后重试，或先按报告中的建议执行。`,
          citations: [],
        },
      ])
    } finally {
      setPending(false)
    }
  }

  return (
    <div className="chat-card">
      <div className="chat-head">
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <div className="chat-avatar">
            <Bot size={16} />
          </div>
          <div>
            <div className="card-title" style={{ marginBottom: 1 }}>
              AI 对话
            </div>
            <div className="tiny muted">
              基于本报告与知识库证据 · {report.mode === 'real' ? '真实 DeepSeek' : '演示模式'}
            </div>
          </div>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <span className={`tag ${report.mode === 'real' ? 'success' : 'gold'}`}>
            <Sparkles size={11} /> 可追问
          </span>
          <button
            type="button"
            className="btn ghost small"
            onClick={() => {
              setError('')
              setInput('')
              setMessages([greeting(report)])
              localStorage.removeItem(`eyevault.chat.${report.id}`)
            }}
          >
            清空
          </button>
        </div>
      </div>

      <div className="chat-messages" aria-live="polite">
        {messages.map((message) => (
          <div key={message.id} className={`chat-row ${message.role}`}>
            <div className={`chat-avatar ${message.role}`}>
              {message.role === 'user' ? <User size={14} /> : <Bot size={14} />}
            </div>
            <div className={`chat-bubble ${message.role}`}>
              <ChatText text={message.content} />
              {message.citations && message.citations.length > 0 && (
                <details className="chat-refs">
                  <summary>
                    <Link2 size={11} style={{ verticalAlign: -1 }} /> 参考 {message.citations.length} 条
                  </summary>
                  {message.citations.map((citation) => (
                    <div key={citation.chunkId} className="chat-ref">
                      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                        <strong>{citation.title}</strong>
                        <span className="mono tiny">{citation.section}</span>
                      </div>
                      <div style={{ marginTop: 3 }}>{citation.snippet}…</div>
                      {citation.url && (
                        <a href={citation.url} target="_blank" rel="noreferrer" className="tiny" style={{ color: 'var(--pine)' }}>
                          查看来源 ↗
                        </a>
                      )}
                    </div>
                  ))}
                </details>
              )}
              {message.mode === 'mock' && message.role === 'assistant' && (
                <div className="tiny muted" style={{ marginTop: 6 }}>演示回答</div>
              )}
            </div>
          </div>
        ))}

        {pending && (
          <div className="chat-row assistant">
            <div className="chat-avatar">
              <Bot size={14} />
            </div>
            <div className="chat-bubble assistant">
              <span className="typing-dots"><span /><span /><span /></span>
              <span className="tiny muted" style={{ marginLeft: 8 }}>正在查阅报告与知识库…</span>
            </div>
          </div>
        )}
        <div ref={endRef} />
      </div>

      {messages.length <= 2 && (
        <div className="chat-suggestions">
          {SUGGESTIONS.map((suggestion) => (
            <button key={suggestion} className="chat-suggestion" onClick={() => send(suggestion)} disabled={pending}>
              {suggestion}
            </button>
          ))}
        </div>
      )}

      {error && <div className="error-box" style={{ marginTop: 8 }}>{error}</div>}

      <form
        className="chat-composer"
        onSubmit={(event) => {
          event.preventDefault()
          void send(input)
        }}
      >
        <input
          className="input"
          value={input}
          onChange={(event) => setInput(event.target.value)}
          placeholder="继续问：我该先做哪一条？"
          disabled={pending}
          aria-label="向 AI 追问"
        />
        <button className="btn" type="submit" disabled={pending || !input.trim()}>
          <Send size={14} /> 发送
        </button>
      </form>
      <div className="tiny muted" style={{ marginTop: 7, lineHeight: 1.6 }}>
        回答仅基于本报告与检索片段，不构成医疗诊断；红旗症状请直接就医。
      </div>
    </div>
  )
}