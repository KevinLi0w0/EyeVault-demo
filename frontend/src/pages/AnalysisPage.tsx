import { useEffect, useState } from 'react'
import {
  AlertTriangle,
  ArrowLeft,
  BadgeCheck,
  ChevronDown,
  ClipboardCheck,
  FileText,
  Link2,
  LoaderCircle,
  Printer,
  ShieldAlert,
  Sparkles,
} from 'lucide-react'
import { Link, useParams } from 'react-router-dom'
import { api } from '../api'
import { ReportChat } from '../components/ReportChat'
import type { Report } from '../types'

const DIM_LABEL: Record<string, string> = {
  visualAcuity: '远视力',
  contrast: '对比敏感度',
  astigmatism: '散光',
  color: '色觉',
  amsler: '黄斑',
  behavior: '用眼行为',
}

const LEVEL_LABEL: Record<string, string> = {
  good: '较好',
  watch: '关注',
  risk: '需关注',
  insufficient: '数据不足',
}

const RISK_LABEL: Record<string, string> = { low: '低', moderate: '中', high: '高' }

export default function AnalysisPage() {
  const { id } = useParams()
  const [report, setReport] = useState<Report | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [toggling, setToggling] = useState<number | null>(null)

  useEffect(() => {
    if (!id) return
    setLoading(true)
    api
      .report(Number(id))
      .then(setReport)
      .catch((err) => setError(err instanceof Error ? err.message : '报告加载失败'))
      .finally(() => setLoading(false))
  }, [id])

  const toggle = async (taskId: number, done: boolean) => {
    setToggling(taskId)
    try {
      const updated = await api.togglePlan(taskId, done)
      setReport(updated)
    } finally {
      setToggling(null)
    }
  }

  if (loading) return <div className="skeleton" style={{ height: 420 }} />
  if (error) return <div className="error-box">{error}</div>
  if (!report) return <div className="error-box">报告不存在</div>

  return (
    <div>
      <div className="no-print" style={{ display: 'flex', justifyContent: 'space-between', gap: 12, marginBottom: 14, flexWrap: 'wrap' }}>
        <Link className="btn ghost small" to="/records">
          <ArrowLeft size={14} /> 返回档案
        </Link>
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
          <button className="btn secondary small" onClick={() => window.print()}>
            <Printer size={13} /> 打印 / 保存 PDF
          </button>
          <span className={`tag ${report.scope === 'comprehensive' ? 'pine' : ''}`}>
            {report.scope === 'comprehensive' ? '综合报告' : '单项报告'}
          </span>
          <span className={`tag ${report.mode === 'real' ? 'success' : 'gold'}`}>
            {report.mode === 'real' ? '真实 AI' : '演示报告'}
          </span>
          <span className="tag">引用覆盖 {Math.round(report.citationCoverage * 100)}%</span>
          <span className="tag">{report.model}</span>
        </div>
      </div>

      <section className="section">
        <div className={`risk-banner ${report.overallRisk}`}>
          <div
            style={{
              width: 48,
              height: 48,
              borderRadius: '50%',
              display: 'grid',
              placeItems: 'center',
              flexShrink: 0,
              background:
                report.overallRisk === 'high'
                  ? 'rgba(166,61,47,.12)'
                  : report.overallRisk === 'moderate'
                    ? 'rgba(201,162,39,.14)'
                    : 'rgba(31,92,69,.1)',
              color:
                report.overallRisk === 'high'
                  ? 'var(--danger)'
                  : report.overallRisk === 'moderate'
                    ? 'var(--warning)'
                    : 'var(--pine)',
            }}
          >
            {report.overallRisk === 'high' ? <ShieldAlert size={23} /> : <BadgeCheck size={23} />}
          </div>
          <div style={{ flex: 1 }}>
            <div className="eyebrow">Overall · 规则风险分级</div>
            <h2 style={{ marginTop: 4 }}>{report.headline}</h2>
            <div style={{ display: 'flex', gap: 8, marginTop: 9, flexWrap: 'wrap' }}>
              <span className={`tag ${report.overallRisk === 'high' ? 'danger' : report.overallRisk === 'moderate' ? 'gold' : 'success'}`}>
                风险等级：{RISK_LABEL[report.overallRisk]}
              </span>
              <span className="tag">非诊断 · 仅健康参考</span>
              {report.redFlags.length > 0 && <span className="tag danger">红旗 {report.redFlags.length} 项</span>}
            </div>
          </div>
        </div>
      </section>

      {report.redFlags.length > 0 && (
        <section className="section">
          <div className="red-flags">
            <h3><AlertTriangle size={16} style={{ verticalAlign: -3 }} /> 需要优先关注</h3>
            <ul>
              {report.redFlags.map((flag) => <li key={flag}>{flag}</li>)}
            </ul>
            <p className="small" style={{ marginTop: 8, color: 'var(--danger)' }}>
              若出现突然视力下降、闪光感、视野缺损或眼痛，请尽快到眼科就诊；本页面不能替代急诊。
            </p>
          </div>
        </section>
      )}

      <section className="section no-print">
        <div className="section-head">
          <div>
            <div className="section-index">00 / CONVERSATION</div>
            <h2 className="section-title">和 AI 继续聊</h2>
          </div>
          <span className="tiny muted">基于本次报告与知识库片段</span>
        </div>
        <ReportChat key={report.id} report={report} />
      </section>

      <section className="section">
        <div className="section-head">
          <div>
            <div className="section-index">01 / DIMENSIONS</div>
            <h2 className="section-title">维度评分</h2>
          </div>
          <span className="tiny muted">评分由规则计算，AI 只负责解释</span>
        </div>
        <div className="dim-grid">
          {report.dimensionScores.map((dim) => (
            <div key={dim.key} className="dim">
              <div className="dim-head">
                <div>
                  <div className="eyebrow">{DIM_LABEL[dim.key] || dim.key}</div>
                  <div className="tiny muted" style={{ marginTop: 3 }}>{LEVEL_LABEL[dim.level] || dim.level}</div>
                </div>
                <div className="dim-score">{dim.level === 'insufficient' ? '—' : dim.score}</div>
              </div>
              <div className="bar" style={{ marginBottom: 8 }}>
                <span style={{ width: `${dim.level === 'insufficient' ? 0 : dim.score}%`, background: dim.level === 'risk' ? 'var(--clay)' : 'var(--pine)' }} />
              </div>
              <p className="tiny muted" style={{ lineHeight: 1.7 }}>{dim.interpretation}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="section">
        <div className="section-head">
          <div>
            <div className="section-index">02 / FINDINGS</div>
            <h2 className="section-title">发现</h2>
          </div>
        </div>
        <div className="card">
          {report.findings.map((finding, index) => (
            <div key={index} className="metric-row">
              <span className="mono tiny muted">{String(index + 1).padStart(2, '0')}</span>
              <span className="small" style={{ flex: 1, textAlign: 'left' }}>{finding}</span>
            </div>
          ))}
        </div>
      </section>

      <section className="section">
        <div className="section-head">
          <div>
            <div className="section-index">03 / ACTIONS</div>
            <h2 className="section-title">建议</h2>
          </div>
          <span className="tiny muted">点击“证据”展开引用片段</span>
        </div>
        {report.recommendations.map((rec, index) => (
          <div key={`${rec.action}-${index}`} className="rec">
            <div className="rec-head">
              <div>
                <div style={{ display: 'flex', gap: 7, alignItems: 'center', flexWrap: 'wrap' }}>
                  <span className="tag pine">P{rec.priority}</span>
                  <span className="tag">{rec.category}</span>
                  {rec.evidenceStatus === 'general' && <span className="tag gold">通用建议</span>}
                </div>
                <div className="rec-action" style={{ marginTop: 7 }}>{rec.action}</div>
                <div className="tiny muted" style={{ marginTop: 4 }}>{rec.frequency}</div>
              </div>
              <div style={{ width: 30, height: 30, borderRadius: '50%', border: '1px solid var(--line)', display: 'grid', placeItems: 'center', flexShrink: 0 }}>
                <FileText size={14} style={{ color: 'var(--pine)' }} />
              </div>
            </div>
            <p className="small muted" style={{ marginTop: 8, lineHeight: 1.75 }}>{rec.rationale}</p>
            {rec.citations.length > 0 && (
              <details className="citation">
                <summary><Link2 size={11} style={{ verticalAlign: -1 }} /> 证据 · {rec.citations.length} 条</summary>
                {rec.citations.map((citation) => (
                  <div key={citation.chunkId} className="citation-body">
                    <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                      <strong>{citation.title}</strong>
                      <span className="mono tiny">{citation.section}</span>
                    </div>
                    <div style={{ marginTop: 4 }}>{citation.snippet}…</div>
                    {citation.url && (
                      <a href={citation.url} target="_blank" rel="noreferrer" className="tiny" style={{ color: 'var(--pine)', display: 'inline-block', marginTop: 5 }}>
                        查看来源 ↗
                      </a>
                    )}
                  </div>
                ))}
              </details>
            )}
          </div>
        ))}
      </section>

      <section className="section">
        <div className="section-head">
          <div>
            <div className="section-index">04 / PLAN</div>
            <h2 className="section-title">7 天用眼计划</h2>
          </div>
          <span className="tiny muted">
            已完成 {report.planTasks.filter((task) => task.done).length}/{report.planTasks.length}
          </span>
        </div>
        <div className="plan-grid">
          {report.sevenDayPlan.map((day) => (
            <div key={day.day} className="plan-day">
              <h4>DAY {String(day.day).padStart(2, '0')}</h4>
              <div className="theme">{day.theme}</div>
              {report.planTasks
                .filter((task) => task.day === day.day)
                .map((task) => (
                  <label key={task.id} className="task">
                    <input
                      type="checkbox"
                      checked={task.done}
                      disabled={toggling === task.id}
                      onChange={(event) => toggle(task.id, event.target.checked)}
                    />
                    <span style={{ textDecoration: task.done ? 'line-through' : 'none' }}>{task.task}</span>
                    {toggling === task.id && <LoaderCircle size={11} className="spin" />}
                  </label>
                ))}
            </div>
          ))}
        </div>
      </section>

      <section className="section">
        <div className="grid-2">
          <div className="card">
            <div className="card-title"><ClipboardCheck size={15} /> 复测建议</div>
            <p className="small muted" style={{ lineHeight: 1.9 }}>{report.followUp}</p>
          </div>
          <div className="card">
            <div className="card-title"><Sparkles size={15} /> 引用与安全</div>
            <p className="tiny muted" style={{ lineHeight: 1.9 }}>
              引用覆盖 {Math.round(report.citationCoverage * 100)}%。无引用的建议标注“通用建议”。
              本报告由规则评分 + 检索增强生成，模型（LLM）只负责解释，不修改风险等级。
            </p>
            <div className="tiny muted" style={{ marginTop: 8 }}>{report.disclaimer}</div>
          </div>
        </div>
      </section>
    </div>
  )
}