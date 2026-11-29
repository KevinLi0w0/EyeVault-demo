import { useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowLeft,
  ArrowRight,
  CirclePlay,
  Eye,
  Pause,
  RotateCw,
  Sparkles,
  Trophy,
} from 'lucide-react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { api } from '../api'
import { CameraView } from '../components/CameraView'
import { useVision } from '../hooks/useVision'
import { DURATION, LEVELS, getPath, scoreToStars } from '../lib/levels'
import type { Training } from '../types'

type Phase = 'prep' | 'countdown' | 'running' | 'paused' | 'done'

function pathPreview(levelId: number) {
  const level = LEVELS.find((item) => item.id === levelId)
  if (!level) return ''
  const path = getPath(level, 20261126 + levelId * 977)
  const points: string[] = []
  for (let index = 0; index <= 180; index++) {
    const point = path(index / 180)
    points.push(`${(point.x * 1000).toFixed(1)},${(point.y * 1000).toFixed(1)}`)
  }
  return points.join(' ')
}

export default function TrainingPlayPage() {
  const { id } = useParams()
  const levelId = Number(id)
  const level = LEVELS.find((item) => item.id === levelId)
  const navigate = useNavigate()
  const [phase, setPhase] = useState<Phase>('prep')
  const [countdown, setCountdown] = useState(3)
  const [elapsed, setElapsed] = useState(0)
  const [liveScore, setLiveScore] = useState(0)
  const [tracking, setTracking] = useState(true)
  const [result, setResult] = useState<Training | null>(null)
  const [sessions, setSessions] = useState<Training[]>([])
  const [error, setError] = useState('')
  const orbRef = useRef<SVGCircleElement | null>(null)
  const haloRef = useRef<SVGCircleElement | null>(null)
  const trailRef = useRef<SVGPolylineElement | null>(null)
  const gazeRef = useRef<SVGCircleElement | null>(null)
  const elapsedRef = useRef(0)
  const finishedRef = useRef(false)
  const scoreRef = useRef({ samples: 0, faceTime: 0, focusWeight: 0, trail: [] as string[] })

  useEffect(() => {
    api.training().then(setSessions).catch(() => undefined)
  }, [])

  const unlocked = useMemo(() => {
    let max = 1
    for (const session of sessions) {
      if (session.stars >= 1) max = Math.max(max, Math.min(10, session.levelId + 1))
    }
    return max
  }, [sessions])

  const vision = useVision({
    enabled: Boolean(level) && levelId <= unlocked && phase !== 'done',
  })

  useEffect(() => {
    if (phase !== 'countdown') return undefined
    if (countdown <= 0) {
      setPhase('running')
      return undefined
    }
    const timer = window.setTimeout(() => setCountdown((value) => value - 1), 700)
    return () => window.clearTimeout(timer)
  }, [phase, countdown])

  useEffect(() => {
    if (phase !== 'running' || !level) return undefined
    const path = getPath(level, level.id === 10 ? 20261126 + level.id * 977 : undefined)
    const startedAt = performance.now() - elapsedRef.current * 1000
    let raf = 0
    let last = performance.now()
    let lastUi = 0

    const finish = (value?: number) => {
      if (finishedRef.current) return
      finishedRef.current = true
      const raw = value ?? Math.round(
        scoreRef.current.samples > 0
          ? 100 *
              (0.35 * (scoreRef.current.faceTime / scoreRef.current.samples) +
                0.65 * (scoreRef.current.focusWeight / scoreRef.current.samples))
          : 0,
      )
      const adjusted = !tracking || scoreRef.current.faceTime < 3 ? 45 : raw
      const finalScore = Math.max(0, Math.min(100, Math.round(adjusted)))
      const stars = scoreToStars(finalScore)
      const record: Training = {
        id: 0,
        levelId: level.id,
        durationSec: Math.round(elapsedRef.current || DURATION),
        score: finalScore,
        stars,
        completedAt: new Date().toISOString(),
      }
      setResult(record)
      setPhase('done')
      api
        .createTraining({
          levelId: level.id,
          durationSec: record.durationSec,
          score: record.score,
          stars: record.stars,
          completedAt: record.completedAt,
        })
        .then((saved) => {
          setResult(saved)
          setSessions((prev) => [saved, ...prev])
        })
        .catch((err) => setError(err instanceof Error ? err.message : '保存训练记录失败'))
    }

    const tick = (now: number) => {
      const seconds = (now - startedAt) / 1000
      const t = Math.min(1, seconds / DURATION)
      const point = path(t)
      const dt = Math.min(0.12, Math.max(0, (now - last) / 1000))
      last = now

      if (orbRef.current) {
        orbRef.current.setAttribute('cx', (point.x * 1000).toFixed(1))
        orbRef.current.setAttribute('cy', (point.y * 1000).toFixed(1))
        orbRef.current.setAttribute('r', (20 * (point.scale || 1)).toFixed(1))
      }
      if (haloRef.current) {
        haloRef.current.setAttribute('cx', (point.x * 1000).toFixed(1))
        haloRef.current.setAttribute('cy', (point.y * 1000).toFixed(1))
        haloRef.current.setAttribute('r', (46 * (point.scale || 1)).toFixed(1))
      }
      scoreRef.current.trail.push(`${(point.x * 1000).toFixed(1)},${(point.y * 1000).toFixed(1)}`)
      if (scoreRef.current.trail.length > 180) scoreRef.current.trail.shift()
      if (trailRef.current) trailRef.current.setAttribute('points', scoreRef.current.trail.join(' '))

      const landmarks = vision.latestRef.current.face
      const face = Boolean(landmarks)
      if (tracking) {
        scoreRef.current.samples += dt
        if (face) scoreRef.current.faceTime += dt
        if (landmarks) {
          const gaze = vision.snapshot.gaze
          if (gaze && gazeRef.current) {
            const gx = 500 + gaze.x * 440
            const gy = 500 + gaze.y * 440
            gazeRef.current.setAttribute('cx', gx.toFixed(1))
            gazeRef.current.setAttribute('cy', gy.toFixed(1))
            gazeRef.current.style.opacity = '1'
            const distance = Math.hypot(gx / 1000 - point.x, gy / 1000 - point.y)
            scoreRef.current.focusWeight += dt * Math.max(0, 1 - distance / 0.55)
          } else if (gazeRef.current) {
            gazeRef.current.style.opacity = '0'
          }
        }
      }

      elapsedRef.current = seconds
      if (now - lastUi > 180) {
        lastUi = now
        setElapsed(seconds)
        const score = scoreRef.current.samples > 0
          ? Math.round(100 * (0.35 * (scoreRef.current.faceTime / scoreRef.current.samples) + 0.65 * (scoreRef.current.focusWeight / scoreRef.current.samples)))
          : 0
        setLiveScore(score)
      }

      if (t >= 1) {
        finish()
        return
      }
      raf = requestAnimationFrame(tick)
    }

    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, level, tracking])

  if (!level) {
    return (
      <div className="empty">
        <div className="empty-icon">?</div>
        <h2>没有找到这一关</h2>
        <Link className="btn secondary" to="/training" style={{ marginTop: 12 }}>
          返回训练列表
        </Link>
      </div>
    )
  }

  if (levelId > unlocked && phase === 'prep') {
    return (
      <div className="empty">
        <div className="empty-icon">🔒</div>
        <h2>第 {levelId} 关尚未解锁</h2>
        <p className="small muted" style={{ marginTop: 6 }}>先完成上一关，至少拿到 1 星。</p>
        <Link className="btn" to={`/training/${unlocked}`} style={{ marginTop: 14 }}>
          去第 {unlocked} 关 <ArrowRight size={14} />
        </Link>
      </div>
    )
  }

  const start = () => {
    elapsedRef.current = 0
    scoreRef.current = { samples: 0, faceTime: 0, focusWeight: 0, trail: [] }
    finishedRef.current = false
    setElapsed(0)
    setLiveScore(0)
    setResult(null)
    setError('')
    setCountdown(3)
    setPhase('countdown')
  }

  const preview = pathPreview(level.id)
  const nextLevel = LEVELS.find((item) => item.id === level.id + 1)

  return (
    <div>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, marginBottom: 14 }}>
        <Link className="btn ghost small" to="/training">
          <ArrowLeft size={14} /> 返回训练列表
        </Link>
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          <span className="tag pine">第 {level.id} 关 · {level.name}</span>
          <span className="tag gold">{DURATION} 秒</span>
        </div>
      </div>

      {error && <div className="error-box" style={{ marginBottom: 12 }}>{error}</div>}

      {phase === 'prep' && (
        <div className="screening-layout">
          <div className="card" style={{ padding: 0, overflow: 'hidden' }}>
            <div className="training-stage" style={{ minHeight: 420 }}>
              <svg viewBox="0 0 1000 1000">
                <defs>
                  <linearGradient id="preview-line" x1="0" y1="0" x2="1" y2="1">
                    <stop offset="0%" stopColor="#6fcfa0" />
                    <stop offset="100%" stopColor="#e0b25c" />
                  </linearGradient>
                </defs>
                {[0.18, 0.32, 0.46].map((radius) => (
                  <circle key={radius} cx="500" cy="500" r={radius * 1000} fill="none" stroke="rgba(255,255,255,.055)" />
                ))}
                <polyline points={preview} fill="none" stroke="url(#preview-line)" strokeWidth="7" strokeLinecap="round" strokeLinejoin="round" opacity="0.82" />
                <circle cx="500" cy="500" r="16" fill="#d7f7e4" />
              </svg>
            </div>
            <div style={{ padding: 20 }}>
              <div className="eyebrow">Prescription · {level.id.toString().padStart(2, '0')}</div>
              <h2 style={{ fontSize: 24, marginTop: 4 }}>{level.name}</h2>
              <p className="small muted" style={{ marginTop: 6, lineHeight: 1.8 }}>{level.desc}</p>
              <p className="tiny muted" style={{ marginTop: 6 }}>{level.tip}</p>
              <ul className="small muted" style={{ margin: '14px 0 0', paddingLeft: 18, lineHeight: 1.9 }}>
                <li>坐正，保持距离屏幕 50–70cm，光线均匀。</li>
                <li>头部尽量不动，只转动眼睛跟随光点。</li>
                <li>感到酸胀、眩晕或眼痛时立即停止。</li>
              </ul>
            </div>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <CameraView vision={vision} />
            <div className="card tight">
              <label style={{ display: 'flex', justifyContent: 'space-between', gap: 10, alignItems: 'center', cursor: 'pointer' }}>
                <span className="small">启用虹膜注视评分</span>
                <input type="checkbox" checked={tracking} onChange={(event) => setTracking(event.target.checked)} style={{ accentColor: 'var(--pine)' }} />
              </label>
              <p className="tiny muted" style={{ marginTop: 8, lineHeight: 1.7 }}>
                关闭后按完成度计分（保底 1 星）；开启后根据人脸在场与视线贴合度评分。
              </p>
            </div>
            <button className="btn clay" onClick={start}>
              <CirclePlay size={15} /> 开启训练
            </button>
            <div className="card tight">
              <div className="card-title" style={{ marginBottom: 6 }}><Eye size={14} /> 注视提示</div>
              <p className="tiny muted" style={{ lineHeight: 1.8 }}>
                绿色圆环代表虹膜注视的估算位置；它只用于相对评分，不是医疗级眼动仪。
              </p>
            </div>
          </div>
        </div>
      )}

      {(phase === 'countdown' || phase === 'running' || phase === 'paused') && (
        <div className="card" style={{ padding: 0, overflow: 'hidden' }}>
          <div className="training-stage">
            <div className="training-hud">
              <div>{level.name} · 第 {level.id} 关</div>
              <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
                <span>{String(Math.floor(Math.max(0, DURATION - elapsed) / 60)).padStart(2, '0')}:{String(Math.floor(Math.max(0, DURATION - elapsed) % 60)).padStart(2, '0')}</span>
                <button className="btn ghost small" style={{ color: '#e7ede6' }} onClick={() => setPhase(phase === 'paused' ? 'running' : 'paused')}>
                  {phase === 'paused' ? <CirclePlay size={14} /> : <Pause size={14} />}
                </button>
                <button className="btn ghost small" style={{ color: 'rgba(231,237,230,.7)' }} onClick={() => navigate('/training')}>
                  退出
                </button>
              </div>
            </div>
            <svg viewBox="0 0 1000 1000">
              <defs>
                <radialGradient id="orb-glow">
                  <stop offset="0%" stopColor="#ffffff" stopOpacity="0.95" />
                  <stop offset="45%" stopColor="#9be7bf" stopOpacity="0.85" />
                  <stop offset="100%" stopColor="#1f5c45" stopOpacity="0" />
                </radialGradient>
                <linearGradient id="trail-line" x1="0" y1="0" x2="1" y2="0">
                  <stop offset="0%" stopColor="#e0b25c" stopOpacity="0" />
                  <stop offset="100%" stopColor="#9be7bf" stopOpacity="0.7" />
                </linearGradient>
              </defs>
              {[0.2, 0.34, 0.48].map((radius) => (
                <circle key={radius} cx="500" cy="500" r={radius * 1000} fill="none" stroke="rgba(255,255,255,.05)" />
              ))}
              <line x1="500" y1="20" x2="500" y2="980" stroke="rgba(255,255,255,.04)" />
              <line x1="20" y1="500" x2="980" y2="500" stroke="rgba(255,255,255,.04)" />
              <polyline ref={trailRef} fill="none" stroke="url(#trail-line)" strokeWidth="9" strokeLinecap="round" strokeLinejoin="round" />
              <circle ref={haloRef} cx="500" cy="500" r="46" fill="url(#orb-glow)" opacity="0.55" />
              <circle ref={orbRef} cx="500" cy="500" r="20" fill="#eafff2" />
              <circle ref={gazeRef} cx="500" cy="500" r="30" fill="none" stroke="#6ee7b7" strokeWidth="3" opacity="0" />
            </svg>
            {phase === 'countdown' && (
              <div style={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center', color: '#e7ede6', fontFamily: 'var(--serif)', fontSize: 90 }}>
                {countdown > 0 ? countdown : 'GO'}
              </div>
            )}
            {phase === 'paused' && (
              <div style={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center', background: 'rgba(7,16,13,.6)' }}>
                <div style={{ textAlign: 'center', color: '#e7ede6' }}>
                  <div style={{ fontFamily: 'var(--serif)', fontSize: 30, marginBottom: 12 }}>已暂停</div>
                  <button className="btn clay" onClick={() => setPhase('running')}>
                    <CirclePlay size={15} /> 继续训练
                  </button>
                </div>
              </div>
            )}
            <div style={{ position: 'absolute', bottom: 16, left: 0, right: 0, display: 'flex', justifyContent: 'center', gap: 16, color: 'rgba(231,237,230,.65)', fontFamily: 'var(--mono)', fontSize: 11 }}>
              <span>● 光点</span>
              <span style={{ color: '#6ee7b7' }}>○ 注视</span>
              <span>{Math.round(liveScore)} 分</span>
            </div>
          </div>
        </div>
      )}

      {phase === 'done' && result && (
        <div className="screening-layout">
          <div className="card" style={{ textAlign: 'center', padding: 34 }}>
            <div style={{ width: 58, height: 58, borderRadius: '50%', background: 'rgba(201,162,39,.12)', color: 'var(--gold)', display: 'grid', placeItems: 'center', margin: '0 auto 14px' }}>
              <Trophy size={28} />
            </div>
            <div className="eyebrow">Session complete</div>
            <h2 style={{ fontSize: 30, marginTop: 4 }}>第 {level.id} 关完成</h2>
            <div style={{ fontSize: 34, color: 'var(--gold)', letterSpacing: 4, margin: '14px 0' }}>
              {'★'.repeat(result.stars)}
              {'☆'.repeat(3 - result.stars)}
            </div>
            <div className="mono" style={{ fontSize: 24 }}>{result.score} 分</div>
            <p className="small muted" style={{ marginTop: 6 }}>
              {result.stars >= 1 ? '已解锁下一关。' : '未达到 1 星，再试一次即可解锁。'}
            </p>
            <div style={{ display: 'flex', gap: 8, justifyContent: 'center', marginTop: 20, flexWrap: 'wrap' }}>
              <button className="btn" onClick={start}><RotateCw size={14} /> 再练一次</button>
              {nextLevel && result.stars >= 1 && (
                <Link className="btn secondary" to={`/training/${nextLevel.id}`}>
                  下一关 <ArrowRight size={14} />
                </Link>
              )}
              <Link className="btn secondary" to="/training">返回列表</Link>
            </div>
          </div>
          <div className="card">
            <div className="card-title"><Sparkles size={15} /> 本关小结</div>
            <p className="small muted" style={{ lineHeight: 1.8 }}>{level.tip}</p>
            <div className="rule" />
            <div className="metric-row"><span className="small">光点轨迹</span><span className="mono small">{level.name}</span></div>
            <div className="metric-row"><span className="small">本次评分</span><span className="mono small">{result.score} / 100</span></div>
            <div className="metric-row"><span className="small">评分模式</span><span className="mono small">{tracking ? '虹膜注视（无脸时兜底）' : '完成度'}</span></div>
            <div className="metric-row"><span className="small">历史最佳</span><span className="stars">{'★'.repeat(Math.max(result.stars, ...sessions.filter((item) => item.levelId === level.id).map((item) => item.stars), 0))}</span></div>
          </div>
        </div>
      )}
    </div>
  )
}