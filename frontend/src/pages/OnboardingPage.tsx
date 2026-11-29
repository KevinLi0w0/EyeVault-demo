import { useState } from 'react'
import { ArrowLeft, ArrowRight, Check, Eye, ShieldCheck } from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import { api } from '../api'
import type { Profile, Symptom } from '../types'

const AGES = ['18-22', '23-26', '27-30', '31+']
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
const HISTORY = [
  { key: 'myopia', label: '近视' },
  { key: 'astigmatism', label: '散光' },
  { key: 'dry_eye', label: '干眼' },
  { key: 'surgery', label: '眼部手术' },
  { key: 'none', label: '无' },
]

const DEFAULT_PROFILE: Profile = {
  ageRange: '23-26',
  screenHours: 9,
  wearsGlasses: 'frame',
  symptoms: ['dryness', 'blur'],
  sleepHours: 6.5,
  lastOptometry: '',
  eyeHistory: ['myopia'],
  onboarded: true,
}

export default function OnboardingPage() {
  const navigate = useNavigate()
  const [step, setStep] = useState(0)
  const [profile, setProfile] = useState<Profile>({
    ageRange: '18-22',
    screenHours: 8,
    wearsGlasses: 'none',
    symptoms: [],
    sleepHours: 7,
    lastOptometry: '',
    eyeHistory: [],
    onboarded: false,
  })
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  const toggle = (key: Symptom | string) => {
    setProfile((prev) => {
      const exists = (prev.symptoms as string[]).includes(key)
      const symptoms = exists
        ? prev.symptoms.filter((s) => s !== key)
        : [...prev.symptoms.filter((s) => s !== 'none'), key]
      return { ...prev, symptoms: symptoms as Symptom[] }
    })
  }

  const toggleHistory = (key: string) => {
    setProfile((prev) => {
      const exists = prev.eyeHistory.includes(key)
      const eyeHistory = exists
        ? prev.eyeHistory.filter((s) => s !== key)
        : [...prev.eyeHistory.filter((s) => s !== 'none'), key]
      return { ...prev, eyeHistory }
    })
  }

  const submit = async (payload = profile) => {
    setSaving(true)
    setError('')
    try {
      await api.saveProfile({ ...payload, onboarded: true })
      navigate('/dashboard')
    } catch (err) {
      setError(err instanceof Error ? err.message : '保存失败，请确认后端已启动')
    } finally {
      setSaving(false)
    }
  }

  const canNext = step === 0 ? profile.ageRange && profile.screenHours > 0 && profile.sleepHours > 0 : true

  return (
    <div style={{ minHeight: '100vh', padding: 'clamp(18px, 4vw, 56px)' }}>
      <div style={{ maxWidth: 1060, margin: '0 auto' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 16 }}>
          <div className="brand">
            <div className="brand-mark">E</div>
            <div>
              <div className="brand-name">明眸档案</div>
              <div className="brand-sub">EyeVault · onboarding</div>
            </div>
          </div>
          <span className="tag pine">
            <ShieldCheck size={12} /> 本地演示 · 不收集真实健康数据
          </span>
        </div>

        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'minmax(0, 1.05fr) minmax(0, 0.95fr)',
            gap: 28,
            alignItems: 'start',
            marginTop: 42,
          }}
          className="onboarding-grid"
        >
          <div>
            <div className="eyebrow">Welcome · 首次使用</div>
            <h1 className="page-title" style={{ fontSize: 'clamp(38px, 5vw, 64px)', marginTop: 8 }}>
              先建立一份
              <br />
              <span style={{ color: 'var(--clay)', fontStyle: 'italic' }}>有依据的</span>
              <br />
              用眼档案。
            </h1>
            <p className="muted" style={{ maxWidth: 440, marginTop: 18, lineHeight: 1.9 }}>
              三步填写画像，完成一次检查，EyeVault 会用检索到的公开资料生成带引用的解读，并给出 7 天用眼计划。
              这不是医疗诊断。
            </p>
            <div style={{ display: 'flex', gap: 10, marginTop: 22, flexWrap: 'wrap' }}>
              <span className="tag">01 基础画像</span>
              <span className="tag">02 用眼症状</span>
              <span className="tag">03 既往信息</span>
            </div>
            <div className="card" style={{ marginTop: 28, background: 'rgba(255,253,248,.55)' }}>
              <div className="card-title">
                <Eye size={15} /> 你可以先看看演示
              </div>
              <p className="small muted" style={{ lineHeight: 1.8 }}>
                不想填写也可以直接用演示画像进入工作台；之后在设置里修改。
              </p>
              <button className="btn secondary small" style={{ marginTop: 12 }} onClick={() => submit(DEFAULT_PROFILE)}>
                使用演示画像进入 <ArrowRight size={14} />
              </button>
            </div>
          </div>

          <div className="card" style={{ padding: 26, boxShadow: 'var(--shadow-lg)' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <div>
                <div className="eyebrow">Step {step + 1} / 3</div>
                <h2 style={{ fontSize: 24, marginTop: 4 }}>
                  {step === 0 ? '基础画像' : step === 1 ? '用眼与症状' : '既往信息'}
                </h2>
              </div>
              <div className="mono muted" style={{ fontSize: 11 }}>
                {String(step + 1).padStart(2, '0')} / 03
              </div>
            </div>
            <div className="rule" />

            {step === 0 && (
              <div className="form-grid">
                <div className="field full">
                  <label>年龄段</label>
                  <div className="chips">
                    {AGES.map((age) => (
                      <button
                        key={age}
                        className={`chip ${profile.ageRange === age ? 'on' : ''}`}
                        onClick={() => setProfile({ ...profile, ageRange: age })}
                      >
                        {age}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="field">
                  <label>每日屏幕时长（小时）</label>
                  <input
                    className="input mono"
                    type="number"
                    min={1}
                    max={18}
                    step={0.5}
                    value={profile.screenHours}
                    onChange={(e) => setProfile({ ...profile, screenHours: Number(e.target.value) })}
                  />
                </div>
                <div className="field">
                  <label>每日睡眠（小时）</label>
                  <input
                    className="input mono"
                    type="number"
                    min={3}
                    max={12}
                    step={0.5}
                    value={profile.sleepHours}
                    onChange={(e) => setProfile({ ...profile, sleepHours: Number(e.target.value) })}
                  />
                </div>
                <div className="field full">
                  <label>戴镜情况</label>
                  <select
                    className="select"
                    value={profile.wearsGlasses}
                    onChange={(e) =>
                      setProfile({ ...profile, wearsGlasses: e.target.value as Profile['wearsGlasses'] })
                    }
                  >
                    <option value="none">不戴镜</option>
                    <option value="frame">框架眼镜</option>
                    <option value="contact">隐形眼镜</option>
                  </select>
                </div>
              </div>
            )}

            {step === 1 && (
              <div className="form-grid">
                <div className="field full">
                  <label>最近常见的用眼不适（可多选）</label>
                  <div className="chips">
                    {SYMPTOMS.map((item) => (
                      <button
                        key={item.key}
                        className={`chip ${profile.symptoms.includes(item.key) ? 'on' : ''}`}
                        onClick={() => toggle(item.key)}
                      >
                        {item.label}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="field full">
                  <label>补充说明（可选）</label>
                  <textarea
                    className="textarea"
                    rows={4}
                    placeholder="例如：下午看屏幕容易干涩；最近加班多……"
                    value={profile.lastOptometry || ''}
                    onChange={(e) => setProfile({ ...profile, lastOptometry: e.target.value })}
                  />
                  <div className="tiny muted">这里只写用眼感受，不填姓名、电话或病历号。</div>
                </div>
              </div>
            )}

            {step === 2 && (
              <div className="form-grid">
                <div className="field full">
                  <label>既往眼病史（可多选）</label>
                  <div className="chips">
                    {HISTORY.map((item) => (
                      <button
                        key={item.key}
                        className={`chip ${profile.eyeHistory.includes(item.key) ? 'on' : ''}`}
                        onClick={() => toggleHistory(item.key)}
                      >
                        {item.label}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="field full">
                  <label>上次验光时间（可选）</label>
                  <input
                    className="input"
                    placeholder="例如：2025-06 / 一年前 / 记不清"
                    value={profile.lastOptometry || ''}
                    onChange={(e) => setProfile({ ...profile, lastOptometry: e.target.value })}
                  />
                </div>
                <div className="full" style={{ border: '1px solid var(--line)', padding: 14, background: 'rgba(31,92,69,.04)' }}>
                  <div style={{ display: 'flex', gap: 8, alignItems: 'flex-start' }}>
                    <ShieldCheck size={16} style={{ color: 'var(--pine)', marginTop: 2 }} />
                    <p className="small muted" style={{ lineHeight: 1.8 }}>
                      本项目为本地演示，不收集真实用户健康数据，不构成医疗诊断。若你有眼痛、突然视力下降、
                      闪光感或视野缺损，请直接就医。
                    </p>
                  </div>
                </div>
              </div>
            )}

            {error && <div className="error-box" style={{ marginTop: 14 }}>{error}</div>}

            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, marginTop: 22 }}>
              <button
                className="btn secondary"
                disabled={step === 0}
                onClick={() => setStep((s) => Math.max(0, s - 1))}
              >
                <ArrowLeft size={14} /> 上一步
              </button>
              {step < 2 ? (
                <button
                  className="btn"
                  disabled={!canNext}
                  onClick={() => setStep((s) => Math.min(2, s + 1))}
                >
                  下一步 <ArrowRight size={14} />
                </button>
              ) : (
                <button className="btn clay" disabled={saving} onClick={() => submit()}>
                  {saving ? '正在保存…' : '完成画像'} <Check size={14} />
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}