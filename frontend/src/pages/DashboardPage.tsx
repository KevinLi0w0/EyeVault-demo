import { useEffect, useMemo, useState } from 'react'
import {
  Activity,
  ArrowRight,
  ClipboardList,
  Eye,
  FileText,
  Sparkles,
} from 'lucide-react'
import { Link } from 'react-router-dom'
import {
  Area,
  AreaChart,
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { api } from '../api'
import { AgentPanel } from '../components/AgentPanel'
import type { Health, Summary } from '../types'

function todayScore(summary: Summary | null): number {
  if (!summary?.latestReport) return 0
  const dims = summary.latestReport.dimensionScores.filter((d) => d.level !== 'insufficient')
  if (!dims.length) return 0
  return Math.round(dims.reduce((sum, d) => sum + d.score, 0) / dims.length)
}

function riskLabel(risk?: string): string {
  if (risk === 'high') return '高'
  if (risk === 'moderate') return '中'
  if (risk === 'low') return '低'
  return '—'
}

export default function DashboardPage() {
  const [summary, setSummary] = useState<Summary | null>(null)
  const [health, setHealth] = useState<Health | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const load = () => {
    setLoading(true)
    api
      .summary()
      .then(setSummary)
      .catch((err) => setError(err instanceof Error ? err.message : '加载失败'))
      .finally(() => setLoading(false))
  }

  useEffect(() => {
    load()
    const loadHealth = () => {
      api
        .health()
        .then(setHealth)
        .catch(() => undefined)
    }
    loadHealth()
    window.addEventListener('eyevault:health-changed', loadHealth)
    return () => window.removeEventListener('eyevault:health-changed', loadHealth)
  }, [])

  const score = todayScore(summary)
  const logmarTrend = useMemo(
    () =>
      (summary?.trends || [])
        .filter((point) => point.type === 'logmar')
        .map((point) => ({
          name: point.at ? point.at.slice(5, 10) : '',
          value: point.value,
        })),
    [summary],
  )
  const trainingTrend = useMemo(
    () =>
      (summary?.training || [])
        .slice()
        .reverse()
        .map((item, index) => ({
          name: `#${index + 1}`,
          score: Math.round(item.score),
        })),
    [summary],
  )

  if (loading) {
    return <div className="skeleton" style={{ height: 340 }} />
  }

  if (error) {
    return (
      <div className="error-box">
        {error}
        <button className="btn secondary small" style={{ marginLeft: 12 }} onClick={load}>
          重试
        </button>
      </div>
    )
  }

  const hasData = Boolean(summary?.latestScreening || summary?.latestReport)
  return (
    <div>
      <section className="section">
        <div className="risk-banner">
          <div
            style={{
              width: 52,
              height: 52,
              borderRadius: '50%',
              border: '1px solid var(--line-strong)',
              display: 'grid',
              placeItems: 'center',
              flexShrink: 0,
              background: 'rgba(31,92,69,.06)',
            }}
          >
            <Eye size={23} style={{ color: 'var(--pine)' }} />
          </div>
          <div style={{ flex: 1 }}>
            <div className="eyebrow">Today · 用眼状态</div>
            <h2 style={{ marginTop: 4 }}>
              {hasData ? `今天的用眼评分 ${score} / 100` : '先完成一次检查，建立你的第一份档案。'}
            </h2>
            <p className="muted small" style={{ marginTop: 8, lineHeight: 1.8 }}>
              {hasData
                ? summary?.latestReport?.headline
                : 'EyeVault 会把检测指标、用眼行为和公开知识库证据放在一起解读。'}
            </p>
            <div style={{ display: 'flex', gap: 8, marginTop: 14, flexWrap: 'wrap' }}>
              <Link className="btn" to="/screening/logmar">
                <ClipboardList size={14} /> {hasData ? '再做一次远视力' : '开始第一次检查'}
              </Link>
              {summary?.latestReport && (
                <Link className="btn secondary" to={`/analysis/${summary.latestReport.id}`}>
                  <FileText size={14} /> 查看 AI 报告
                </Link>
              )}
              {!hasData && (
                <button
                  className="btn secondary"
                  onClick={async () => {
                    await api.seedDemo()
                    load()
                  }}
                >
                  <Sparkles size={14} /> 载入演示数据
                </button>
              )}
            </div>
          </div>
          <div style={{ textAlign: 'right', flexShrink: 0 }}>
            <div className="stat-label">风险等级</div>
            <div className="mono" style={{ fontSize: 26 }}>
              {riskLabel(summary?.latestReport?.overallRisk)}
            </div>
            <div className="tiny muted">规则计算 · 非诊断</div>
          </div>
        </div>
      </section>

      <section className="section">
        <div className="grid-4">
          <div className="card">
            <div className="stat-label">最近检测</div>
            <div className="stat-value" style={{ fontSize: 22 }}>
              {summary?.latestScreening ? summary.latestScreening.type.toUpperCase() : '—'}
            </div>
            <div className="tiny muted" style={{ marginTop: 8 }}>
              {summary?.latestScreening?.completedAt
                ? new Date(summary.latestScreening.completedAt).toLocaleDateString('zh-CN')
                : '还没有记录'}
            </div>
          </div>
          <div className="card">
            <div className="stat-label">7 天计划完成</div>
            <div className="stat-value" style={{ fontSize: 22 }}>
              {summary?.planCompletion.done || 0}
              <span className="muted" style={{ fontSize: 13 }}>
                {' '}
                / {summary?.planCompletion.total || 0}
              </span>
            </div>
            <div className="bar" style={{ marginTop: 12 }}>
              <span
                style={{
                  width: `${
                    summary?.planCompletion.total
                      ? (summary.planCompletion.done / summary.planCompletion.total) * 100
                      : 0
                  }%`,
                }}
              />
            </div>
          </div>
          <div className="card">
            <div className="stat-label">训练进度</div>
            <div className="stat-value" style={{ fontSize: 22 }}>
              {summary?.trainingProgress.completed || 0} 次
            </div>
            <div className="tiny muted" style={{ marginTop: 8 }}>
              累计 {summary?.trainingProgress.stars || 0} 颗星
            </div>
          </div>
          <div className="card">
            <div className="stat-label">知识库</div>
            <div className="stat-value" style={{ fontSize: 22 }}>
              {health?.knowledgeDocs ?? 12} <span className="muted" style={{ fontSize: 13 }}>篇</span>
            </div>
            <Link className="tiny" style={{ color: 'var(--pine)', display: 'inline-block', marginTop: 8 }} to="/knowledge">
              检索测试 <ArrowRight size={11} style={{ verticalAlign: -1 }} />
            </Link>
          </div>
        </div>
      </section>

      <section className="section">
        <div className="section-head">
          <div>
            <div className="section-index">AGENT / MCP</div>
            <h2 className="section-title">问 Agent</h2>
          </div>
          <span className="tiny muted">多步工具调用 · 实时轨迹</span>
        </div>
        <AgentPanel />
      </section>

      <section className="section">
        <div className="grid-2">
          <div className="card">
            <div className="card-title">
              <Eye size={15} /> 视力趋势（LogMAR，越小越好）
            </div>
            {logmarTrend.length ? (
              <div style={{ height: 210 }}>
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={logmarTrend} margin={{ top: 8, right: 8, bottom: 0, left: -20 }}>
                    <CartesianGrid stroke="rgba(19,42,34,.08)" vertical={false} />
                    <XAxis dataKey="name" tick={{ fontSize: 10, fill: '#756f63' }} axisLine={false} tickLine={false} />
                    <YAxis tick={{ fontSize: 10, fill: '#756f63' }} axisLine={false} tickLine={false} domain={['auto', 'auto']} />
                    <Tooltip
                      contentStyle={{
                        background: '#fffdf8',
                        border: '1px solid rgba(19,42,34,.16)',
                        borderRadius: 4,
                        fontSize: 12,
                      }}
                    />
                    <Line type="monotone" dataKey="value" stroke="#1f5c45" strokeWidth={2} dot={{ r: 3 }} />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            ) : (
              <div className="empty" style={{ padding: 26 }}>
                <div className="small muted">完成至少 2 次检测后显示趋势。</div>
              </div>
            )}
          </div>

          <div className="card">
            <div className="card-title">
              <Activity size={15} /> 训练评分趋势
            </div>
            {trainingTrend.length ? (
              <div style={{ height: 210 }}>
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={trainingTrend} margin={{ top: 8, right: 8, bottom: 0, left: -20 }}>
                    <defs>
                      <linearGradient id="trainFill" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="#c46b4a" stopOpacity={0.28} />
                        <stop offset="100%" stopColor="#c46b4a" stopOpacity={0.02} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid stroke="rgba(19,42,34,.08)" vertical={false} />
                    <XAxis dataKey="name" tick={{ fontSize: 10, fill: '#756f63' }} axisLine={false} tickLine={false} />
                    <YAxis domain={[0, 100]} tick={{ fontSize: 10, fill: '#756f63' }} axisLine={false} tickLine={false} />
                    <Tooltip
                      contentStyle={{
                        background: '#fffdf8',
                        border: '1px solid rgba(19,42,34,.16)',
                        borderRadius: 4,
                        fontSize: 12,
                      }}
                    />
                    <Area type="monotone" dataKey="score" stroke="#c46b4a" strokeWidth={2} fill="url(#trainFill)" />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            ) : (
              <div className="empty" style={{ padding: 26 }}>
                <div className="small muted">完成一次训练后显示评分。</div>
              </div>
            )}
          </div>
        </div>
      </section>

      <section className="section">
        <div className="card">
          <div className="card-title">
            <Sparkles size={15} /> 最近一次报告的建议
          </div>
          {summary?.latestReport?.recommendations?.length ? (
            summary.latestReport.recommendations.slice(0, 3).map((rec) => (
              <div key={rec.action} className="metric-row">
                <div>
                  <div style={{ fontSize: 13, fontWeight: 550 }}>{rec.action}</div>
                  <div className="tiny muted">{rec.frequency} · {rec.evidenceStatus === 'cited' ? '有引用' : '通用建议'}</div>
                </div>
                <span className={`tag ${rec.evidenceStatus === 'cited' ? 'pine' : 'gold'}`}>
                  P{rec.priority}
                </span>
              </div>
            ))
          ) : (
            <div className="empty" style={{ padding: 26 }}>
              <div className="small muted">完成检测后生成 AI 报告。</div>
            </div>
          )}
        </div>
      </section>
    </div>
  )
}