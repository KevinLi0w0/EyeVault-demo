import { useEffect, useMemo, useState } from 'react'
import { ArrowRight, Activity, Eye, FileText, LoaderCircle, Printer, Sparkles, Star } from 'lucide-react'
import { Link, useNavigate } from 'react-router-dom'
import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { api } from '../api'
import { buildReportHistory } from '../lib/reportContext'
import type { Screening, Summary } from '../types'

const TYPE_LABEL: Record<string, string> = {
  logmar: '远视力',
  contrast: '对比敏感度',
  astigmatism: '散光',
  color: '色觉',
  amsler: '黄斑',
}

const LENS_LABEL: Record<string, string> = {
  naked: '裸眼',
  glasses: '框架镜',
  contact: '隐形',
  not_recorded: '镜况未记录',
}

function fmt(value?: string) {
  if (!value) return '—'
  return new Date(value).toLocaleString('zh-CN', {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  })
}

function latestOf(screenings: Screening[], type: string, eye?: string) {
  return screenings.find((item) => item.type === type && (!eye || item.eye === eye)) || null
}

function buildComprehensive(summary: Summary) {
  const screenings = summary.screenings
  const right = latestOf(screenings, 'logmar', 'right')
  const left = latestOf(screenings, 'logmar', 'left')
  const contrast = latestOf(screenings, 'contrast')
  const astig = latestOf(screenings, 'astigmatism')
  const color = latestOf(screenings, 'color')
  const amslerRight = latestOf(screenings, 'amsler', 'right')
  const amslerLeft = latestOf(screenings, 'amsler', 'left')

  const current: Record<string, unknown> = {
    reportType: 'comprehensive',
    testCoverage: [
      right || left ? 'logmar' : null,
      contrast ? 'contrast' : null,
      astig ? 'astigmatism' : null,
      color ? 'color' : null,
      amslerRight || amslerLeft ? 'amsler' : null,
    ].filter(Boolean),
    lensMode: (right || left)?.lensMode || 'not_recorded',
    distanceCm: (right || left)?.distanceCm || null,
    distanceSource: (right || left)?.distanceSource || 'manual',
  }
  if (right) current.logmarRight = Number(right.metrics.logmar)
  if (left) current.logmarLeft = Number(left.metrics.logmar)
  if (contrast) {
    current.contrastLevel = Number(contrast.metrics.contrastLevel)
    current.contrastMax = Number(contrast.metrics.contrastMax || 6)
  }
  if (astig) {
    current.astigmatism = {
      reported: Boolean(astig.metrics.reported),
      direction: astig.metrics.direction || null,
      consistent: Boolean(astig.metrics.consistent),
    }
  }
  if (color) {
    current.color = {
      correct: Number(color.metrics.correct || 0),
      total: Number(color.metrics.total || 3),
    }
  }
  if (amslerRight || amslerLeft) {
    current.amsler = {
      right: amslerRight?.metrics.answer || null,
      left: amslerLeft?.metrics.answer || null,
    }
  }

  const used = [right, left, contrast, astig, color, amslerRight, amslerLeft].filter(
    (item): item is Screening => Boolean(item),
  )
  const history = buildReportHistory(summary)
  return {
    current,
    history,
    sessionIds: [...new Set(used.map((item) => item.id))],
    coverageCount: (current.testCoverage as string[]).length,
  }
}

export default function RecordsPage() {
  const navigate = useNavigate()
  const [summary, setSummary] = useState<Summary | null>(null)
  const [loading, setLoading] = useState(true)
  const [generating, setGenerating] = useState(false)
  const [generateError, setGenerateError] = useState('')

  useEffect(() => {
    api
      .summary()
      .then(setSummary)
      .catch(() => undefined)
      .finally(() => setLoading(false))
  }, [])

  const acuityData = useMemo(
    () =>
      (summary?.screenings || [])
        .filter((item) => item.type === 'logmar')
        .slice()
        .reverse()
        .map((item) => ({
          name: fmt(item.completedAt).slice(0, 5),
          value: Number(item.metrics.logmar),
          eye: item.eye === 'right' ? '右' : '左',
        })),
    [summary],
  )

  const generateComprehensiveReport = async () => {
    if (!summary || !summary.screenings.length) return
    setGenerating(true)
    setGenerateError('')
    try {
      const { current, history, sessionIds } = buildComprehensive(summary)
      const report = await api.analyze({
        profile: summary.profile,
        current,
        history,
        sessionIds,
        scope: 'comprehensive',
      })
      navigate(`/analysis/${report.id}`)
    } catch (err) {
      setGenerateError(err instanceof Error ? err.message : '综合报告生成失败')
    } finally {
      setGenerating(false)
    }
  }

  if (loading) return <div className="skeleton" style={{ height: 340 }} />
  if (!summary) return <div className="error-box">档案加载失败，请确认后端已启动。</div>

  const totalRecords = summary.screenings.length + summary.training.length + summary.reports.length
  const coverageCount = buildComprehensive(summary).coverageCount
  return (
    <div>
      <section className="section">
        <div className="grid-4">
          <div className="card">
            <div className="stat-label">检测记录</div>
            <div className="stat-value">{summary.screenings.length}</div>
          </div>
          <div className="card">
            <div className="stat-label">训练记录</div>
            <div className="stat-value">{summary.training.length}</div>
          </div>
          <div className="card">
            <div className="stat-label">AI 报告</div>
            <div className="stat-value">{summary.reports.length}</div>
          </div>
          <div className="card">
            <div className="stat-label">计划完成度</div>
            <div className="stat-value" style={{ fontSize: 24 }}>
              {summary.planCompletion.done}/{summary.planCompletion.total}
            </div>
          </div>
        </div>
      </section>

      <section className="section">
        <div className="section-head">
          <div>
            <div className="section-index">01 / TREND</div>
            <h2 className="section-title">趋势</h2>
          </div>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            <button
              className="btn clay small no-print"
              onClick={generateComprehensiveReport}
              disabled={generating || !summary.screenings.length}
              title={summary.screenings.length ? `覆盖 ${coverageCount}/5 项检测` : '至少完成一项检测后可生成'}
            >
              {generating ? <LoaderCircle size={14} className="spin" /> : <Sparkles size={14} />}
              {generating ? '生成中…' : `生成综合报告（${coverageCount}/5）`}
            </button>
            <button className="btn secondary small no-print" onClick={() => window.print()}>
              <Printer size={14} /> 打印档案
            </button>
          </div>
        </div>
        {generateError && <div className="error-box" style={{ marginBottom: 12 }}>{generateError}</div>}
        <div className="grid-2">
          <div className="card">
            <div className="card-title"><Eye size={15} /> LogMAR 趋势（越小越好）</div>
            {acuityData.length ? (
              <div style={{ height: 220 }}>
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={acuityData} margin={{ top: 8, right: 8, left: -20, bottom: 0 }}>
                    <CartesianGrid stroke="rgba(19,42,34,.08)" vertical={false} />
                    <XAxis dataKey="name" tick={{ fontSize: 10, fill: '#756f63' }} axisLine={false} tickLine={false} />
                    <YAxis domain={['auto', 'auto']} tick={{ fontSize: 10, fill: '#756f63' }} axisLine={false} tickLine={false} />
                    <Tooltip contentStyle={{ background: '#fffdf8', border: '1px solid rgba(19,42,34,.16)', borderRadius: 4, fontSize: 12 }} />
                    <Line type="monotone" dataKey="value" stroke="#1f5c45" strokeWidth={2} dot={{ r: 3 }} />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            ) : (
              <div className="empty" style={{ padding: 24 }}><span className="small muted">至少完成 2 次远视力检测后显示趋势。</span></div>
            )}
          </div>
          <div className="card">
            <div className="card-title"><Activity size={15} /> 训练评分</div>
            <div className="metric-row"><span className="small">累计训练</span><span className="mono">{summary.training.length} 次</span></div>
            <div className="metric-row"><span className="small">累计星星</span><span className="mono" style={{ color: 'var(--gold)' }}>{summary.trainingProgress.stars} 颗</span></div>
            <div className="metric-row"><span className="small">最近训练</span><span className="mono">{summary.training[0] ? `第 ${summary.training[0].levelId} 关 · ${summary.training[0].score} 分` : '—'}</span></div>
            <div className="metric-row"><span className="small">评分模式</span><span className="mono">虹膜注视 / 完成度</span></div>
          </div>
        </div>
      </section>

      <section className="section">
        <div className="section-head">
          <div>
            <div className="section-index">02 / TIMELINE</div>
            <h2 className="section-title">时间线</h2>
          </div>
          <span className="mono muted small">{totalRecords} 条记录</span>
        </div>
        <div className="card" style={{ padding: 0, overflow: 'hidden' }}>
          {totalRecords === 0 ? (
            <div className="empty" style={{ border: 'none' }}>
              <div className="empty-icon">◎</div>
              <h3>还没有记录</h3>
              <p className="small muted" style={{ marginTop: 5 }}>从一次远视力检测开始。</p>
              <Link className="btn secondary small" to="/screening/logmar" style={{ marginTop: 12 }}>去检查单</Link>
            </div>
          ) : (
            <table className="table">
              <thead>
                <tr>
                  <th>时间</th>
                  <th>类型</th>
                  <th>摘要</th>
                  <th style={{ textAlign: 'right' }}>操作</th>
                </tr>
              </thead>
              <tbody>
                {summary.screenings.map((item) => (
                  <tr key={`s-${item.id}`}>
                    <td className="mono tiny">{fmt(item.completedAt)}</td>
                    <td><span className="tag pine">{TYPE_LABEL[item.type] || item.type}</span></td>
                    <td className="small">
                      {item.type === 'logmar' && `LogMAR ${Number(item.metrics.logmar).toFixed(1)} · ${item.eye === 'right' ? '右眼' : '左眼'}`}
                      {item.type === 'contrast' && `灰度等级 ${item.metrics.contrastLevel}/${item.metrics.contrastMax || 6}`}
                      {item.type === 'astigmatism' && (item.metrics.reported ? '报告方向差异' : '未报告差异')}
                      {item.type === 'color' && `识别 ${item.metrics.correct}/${item.metrics.total}`}
                      {item.type === 'amsler' && `${item.eye === 'right' ? '右眼' : '左眼'} · ${item.metrics.answer === 'abnormal' ? '异常' : '正常'}`}
                      <span className="tiny muted" style={{ marginLeft: 6 }}>
                        {' · '}
                        {LENS_LABEL[item.lensMode || 'not_recorded'] || item.lensMode}
                        {' · '}
                        {item.distanceSource === 'camera' ? '自动测距' : '手动距离'}
                        {item.distanceCm ? ` ${Math.round(item.distanceCm)}cm` : ''}
                      </span>
                    </td>
                    <td style={{ textAlign: 'right' }}>
                      {summary.reports.find((report) => report.sessionIds.includes(item.id)) ? (
                        <Link className="btn ghost small" to={`/analysis/${summary.reports.find((report) => report.sessionIds.includes(item.id))?.id}`}>
                          报告 <ArrowRight size={12} />
                        </Link>
                      ) : (
                        <span className="tiny muted">—</span>
                      )}
                    </td>
                  </tr>
                ))}
                {summary.training.map((item) => (
                  <tr key={`t-${item.id}`}>
                    <td className="mono tiny">{fmt(item.completedAt)}</td>
                    <td><span className="tag gold">训练</span></td>
                    <td className="small">第 {item.levelId} 关 · {Math.round(item.score)} 分 · <span className="stars">{'★'.repeat(item.stars)}</span></td>
                    <td style={{ textAlign: 'right' }}><Link className="btn ghost small" to={`/training/${item.levelId}`}>再练 <ArrowRight size={12} /></Link></td>
                  </tr>
                ))}
                {summary.reports.map((report) => (
                  <tr key={`r-${report.id}`}>
                    <td className="mono tiny">{fmt(report.createdAt)}</td>
                    <td><span className="tag clay">AI 报告</span></td>
                    <td className="small">{report.headline}</td>
                    <td style={{ textAlign: 'right' }}><Link className="btn ghost small" to={`/analysis/${report.id}`}>查看 <ArrowRight size={12} /></Link></td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </section>

      <section className="section">
        <div className="card">
          <div className="card-title"><Star size={15} /> 说明</div>
          <p className="tiny muted" style={{ lineHeight: 1.9 }}>
            所有记录仅保存在本机 SQLite。清空数据请在设置页操作；本作品不收集真实用户健康数据。
            结果受屏幕、距离、校准、光线与设备影响，不构成医疗诊断。
          </p>
        </div>
      </section>
    </div>
  )
}