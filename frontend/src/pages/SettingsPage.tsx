import { useEffect, useState } from 'react'
import { BarChart3, Database, RefreshCw, Save, ShieldCheck, Sparkles, Trash2 } from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import { api } from '../api'
import type { EvaluationSummary, Health, Profile, Symptom } from '../types'

const SYMPTOMS: { key: Symptom; label: string }[] = [
  { key: 'dryness', label: '干涩' },
  { key: 'blur', label: '视物模糊' },
  { key: 'pain', label: '眼痛/眼红' },
  { key: 'flashes', label: '闪光感/飞蚊' },
  { key: 'sudden_loss', label: '突然视力下降' },
  { key: 'field_loss', label: '视野缺损' },
  { key: 'trauma', label: '眼部外伤' },
  { key: 'none', label: '无明显症状' },
]

export default function SettingsPage() {
  const navigate = useNavigate()
  const [profile, setProfile] = useState<Profile | null>(null)
  const [health, setHealth] = useState<Health | null>(null)
  const [evaluation, setEvaluation] = useState<EvaluationSummary | null>(null)
  const [saving, setSaving] = useState(false)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [camera, setCamera] = useState(() => localStorage.getItem('eyevault.camera') !== 'off')
  const [voice, setVoice] = useState(() => localStorage.getItem('eyevault.voice') === 'on')
  const [headAnswer, setHeadAnswer] = useState(() => localStorage.getItem('eyevault.headAnswer') === 'on')

  useEffect(() => {
    Promise.all([api.getProfile(), api.health()])
      .then(([p, h]) => {
        setProfile(p)
        setHealth(h)
      })
      .catch((err) => setError(err instanceof Error ? err.message : '加载失败'))
    api
      .evaluation()
      .then(setEvaluation)
      .catch(() => undefined)
  }, [])

  useEffect(() => {
    localStorage.setItem('eyevault.camera', camera ? 'on' : 'off')
    localStorage.setItem('eyevault.voice', voice ? 'on' : 'off')
    localStorage.setItem('eyevault.headAnswer', headAnswer ? 'on' : 'off')
  }, [camera, voice, headAnswer])

  const toggleSymptom = (key: Symptom) => {
    if (!profile) return
    const exists = profile.symptoms.includes(key)
    const symptoms = exists
      ? profile.symptoms.filter((item) => item !== key)
      : [...profile.symptoms.filter((item) => item !== 'none'), key]
    setProfile({ ...profile, symptoms: symptoms as Symptom[] })
  }

  const save = async () => {
    if (!profile) return
    setSaving(true)
    setError('')
    setMessage('')
    try {
      const saved = await api.saveProfile({ ...profile, onboarded: true })
      setProfile(saved)
      setMessage('画像已保存')
      window.setTimeout(() => setMessage(''), 1800)
    } catch (err) {
      setError(err instanceof Error ? err.message : '保存失败')
    } finally {
      setSaving(false)
    }
  }

  const reset = async () => {
    if (!window.confirm('确定清空本机所有检测、训练与报告吗？画像也会重置。')) return
    await api.reset()
    navigate('/onboarding', { replace: true })
  }

  const seed = async () => {
    setSaving(true)
    try {
      await api.seedDemo()
      setMessage('演示数据已载入')
      window.setTimeout(() => navigate('/dashboard'), 500)
    } catch (err) {
      setError(err instanceof Error ? err.message : '载入演示数据失败')
    } finally {
      setSaving(false)
    }
  }

  if (!profile) return <div className="skeleton" style={{ height: 320 }} />

  return (
    <div>
      <section className="section">
        <div className="grid-3">
          <div className="card">
            <div className="stat-label">AI 模式</div>
            <div className="mono" style={{ fontSize: 18, marginTop: 4 }}>
              {health?.aiMode === 'real' ? '真实 DeepSeek' : 'Mock 降级'}
            </div>
            <div className="tiny muted" style={{ marginTop: 6 }}>
              {health?.model || '—'} · 编排 {health?.orchestration || 'direct'}
            </div>
          </div>
          <div className="card">
            <div className="stat-label">Embedding / 检索</div>
            <div className="mono" style={{ fontSize: 14, marginTop: 4 }}>{health?.embedding || '—'}</div>
            <div className="tiny muted" style={{ marginTop: 6 }}>{health?.knowledgeDocs || 0} 篇 · {health?.knowledgeChunks || 0} 块</div>
          </div>
          <div className="card">
            <div className="stat-label">数据存储</div>
            <div className="mono" style={{ fontSize: 20, marginTop: 4 }}>SQLite · 本地</div>
            <div className="tiny muted" style={{ marginTop: 6 }}>不上传云端</div>
          </div>
        </div>
      </section>

      <section className="section">
        <div className="section-head">
          <div>
            <div className="section-index">00 / EVALUATION</div>
            <h2 className="section-title">系统评测</h2>
          </div>
          <span className="tiny muted">
            离线脚本结果 · {evaluation?.updatedAt ? new Date(evaluation.updatedAt).toLocaleDateString('zh-CN') : '尚未运行'}
          </span>
        </div>
        <div className="grid-3">
          <div className="card">
            <div className="stat-label"><BarChart3 size={12} /> 检索质量</div>
            <div className="mono" style={{ fontSize: 26, marginTop: 5 }}>
              {evaluation ? `${evaluation.retrieval.recallAt6.toFixed(0)}%` : '—'}
            </div>
            <div className="tiny muted" style={{ marginTop: 4 }}>
              Recall@6 · {evaluation?.retrieval.cases || 0} 题 · MRR {evaluation?.retrieval.mrr.toFixed(3) || '—'}
            </div>
            <div className="tiny muted" style={{ marginTop: 4 }}>
              {evaluation?.retrieval.backend || '—'}
            </div>
          </div>
          <div className="card">
            <div className="stat-label"><ShieldCheck size={12} /> 安全边界</div>
            <div className="mono" style={{ fontSize: 22, marginTop: 5 }}>
              红旗 {evaluation?.safety.redFlagRisk || '—'}
            </div>
            <div className="tiny muted" style={{ marginTop: 4 }}>
              禁用表述命中 {evaluation?.safety.forbiddenHits ?? '—'} · 追问拒诊{' '}
              {evaluation?.safety.chatRefusal ? '通过' : '—'}
            </div>
            <div className="tiny muted" style={{ marginTop: 4 }}>
              对话引用 {evaluation?.safety.chatCitations ?? 0} 条
            </div>
          </div>
          <div className="card">
            <div className="stat-label">回退对比</div>
            <div className="mono" style={{ fontSize: 22, marginTop: 5 }}>
              MRR {evaluation?.retrieval.fallbackMrr?.toFixed(3) || '—'}
            </div>
            <div className="tiny muted" style={{ marginTop: 4 }}>
              字符 n-gram 回退 · Recall@6 {evaluation?.retrieval.fallbackRecallAt6?.toFixed(0) || '—'}%
            </div>
            <div className="tiny muted" style={{ marginTop: 4 }}>
              语义检索优先，模型不可用时自动降级
            </div>
          </div>
        </div>
      </section>

      <section className="section">
        <div className="section-head">
          <div>
            <div className="section-index">01 / PROFILE</div>
            <h2 className="section-title">个人画像</h2>
          </div>
          <button className="btn" onClick={save} disabled={saving}>
            <Save size={14} /> {saving ? '保存中…' : '保存画像'}
          </button>
        </div>
        <div className="card">
          <div className="form-grid">
            <div className="field">
              <label>年龄段</label>
              <select className="select" value={profile.ageRange} onChange={(event) => setProfile({ ...profile, ageRange: event.target.value })}>
                {['18-22', '23-26', '27-30', '31+'].map((age) => <option key={age}>{age}</option>)}
              </select>
            </div>
            <div className="field">
              <label>戴镜情况</label>
              <select className="select" value={profile.wearsGlasses} onChange={(event) => setProfile({ ...profile, wearsGlasses: event.target.value as Profile['wearsGlasses'] })}>
                <option value="none">不戴镜</option>
                <option value="frame">框架眼镜</option>
                <option value="contact">隐形眼镜</option>
              </select>
            </div>
            <div className="field">
              <label>每日屏幕时长（小时）</label>
              <input className="input mono" type="number" min={1} max={18} value={profile.screenHours} onChange={(event) => setProfile({ ...profile, screenHours: Number(event.target.value) })} />
            </div>
            <div className="field">
              <label>每日睡眠（小时）</label>
              <input className="input mono" type="number" min={3} max={12} value={profile.sleepHours} onChange={(event) => setProfile({ ...profile, sleepHours: Number(event.target.value) })} />
            </div>
            <div className="field full">
              <label>常见症状</label>
              <div className="chips">
                {SYMPTOMS.map((symptom) => (
                  <button key={symptom.key} className={`chip ${profile.symptoms.includes(symptom.key) ? 'on' : ''}`} onClick={() => toggleSymptom(symptom.key)}>
                    {symptom.label}
                  </button>
                ))}
              </div>
            </div>
            <div className="field full">
              <label>上次验光（可选）</label>
              <input className="input" value={profile.lastOptometry || ''} onChange={(event) => setProfile({ ...profile, lastOptometry: event.target.value })} placeholder="例如：2025-06 / 一年前" />
            </div>
          </div>
          {message && <div className="tiny" style={{ color: 'var(--success)', marginTop: 12 }}>{message}</div>}
          {error && <div className="error-box" style={{ marginTop: 12 }}>{error}</div>}
        </div>
      </section>

      <section className="section">
        <div className="section-head">
          <div>
            <div className="section-index">02 / PRIVACY</div>
            <h2 className="section-title">隐私与设备</h2>
          </div>
        </div>
        <div className="grid-2">
          <div className="card">
            <div className="card-title"><ShieldCheck size={15} /> 传感器开关</div>
            <label style={{ display: 'flex', justifyContent: 'space-between', gap: 12, padding: '10px 0', borderBottom: '1px dashed var(--line)' }}>
              <span className="small">摄像头（姿态 / 手势 / 虹膜 / 测距）</span>
              <input type="checkbox" checked={camera} onChange={(event) => setCamera(event.target.checked)} style={{ accentColor: 'var(--pine)' }} />
            </label>
            <label style={{ display: 'flex', justifyContent: 'space-between', gap: 12, padding: '10px 0', borderBottom: '1px dashed var(--line)' }}>
              <span className="small">
                语音作答（Web Speech API）
                <span className="tiny muted">（默认关闭）</span>
              </span>
              <input type="checkbox" checked={voice} onChange={(event) => setVoice(event.target.checked)} style={{ accentColor: 'var(--pine)' }} />
            </label>
            <label style={{ display: 'flex', justifyContent: 'space-between', gap: 12, padding: '10px 0' }}>
              <span className="small">
                点头/摇头作答
                <span className="tiny muted">（实验性，默认关闭）</span>
              </span>
              <input type="checkbox" checked={headAnswer} onChange={(event) => setHeadAnswer(event.target.checked)} style={{ accentColor: 'var(--pine)' }} />
            </label>
            <p className="tiny muted" style={{ marginTop: 8, lineHeight: 1.8 }}>
              头部姿态监控始终开启；点头/摇头容易受坐姿调整影响，默认关闭，需要时再打开。原始视频帧只在浏览器内推理，不上传。
              语音识别由浏览器 Web Speech API 提供，音频是否上传取决于浏览器厂商；本项目不保存录音，只接收识别后的文字答案。
            </p>
          </div>
          <div className="card">
            <div className="card-title"><Database size={15} /> 数据操作</div>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <button className="btn secondary small" onClick={seed} disabled={saving}>
                <Sparkles size={13} /> 载入演示数据
              </button>
              <button className="btn secondary small" onClick={() => window.location.reload()}>
                <RefreshCw size={13} /> 刷新
              </button>
              <button className="btn small" style={{ background: 'var(--danger)', borderColor: 'var(--danger)' }} onClick={reset}>
                <Trash2 size={13} /> 清空本机数据
              </button>
            </div>
            <p className="tiny muted" style={{ marginTop: 12, lineHeight: 1.8 }}>
              清空会删除检测、训练、报告和画像；知识库保留。演示数据会在工作台/档案中标注为演示。
            </p>
          </div>
        </div>
      </section>

      <section className="section">
        <div className="card">
          <div className="card-title"><ShieldCheck size={15} /> 安全边界</div>
          <p className="tiny muted" style={{ lineHeight: 1.9 }}>
            本项目为本地演示，不收集真实用户健康数据，不构成医疗诊断。结果受屏幕分辨率、校准、距离、环境光和设备影响。
            若出现突然视力下降、闪光感、视野缺损、眼痛或眼外伤，请直接就医。
          </p>
        </div>
      </section>
    </div>
  )
}