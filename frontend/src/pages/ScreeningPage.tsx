import { useEffect, useMemo, useRef, useState } from 'react'
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Check,
  CircleCheck,
  Eye,
  LoaderCircle,
  Mic,
  RotateCw,
  Sparkles,
} from 'lucide-react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { api } from '../api'
import { buildReportHistory } from '../lib/reportContext'
import type { AnswerSource, Screening } from '../types'
import { CameraView } from '../components/CameraView'
import {
  AmslerGrid,
  AstigmatismDial,
  Calibration,
  ColorPlate,
  EChart,
  randomColorQuestion,
  type Direction,
} from '../components/Optotypes'
import { useVision } from '../hooks/useVision'
import { useMultimodalAnswer } from '../hooks/useMultimodalAnswer'
import { useVoiceAnswer } from '../hooks/useVoiceAnswer'

type Mode = 'logmar' | 'contrast' | 'astigmatism' | 'color' | 'amsler'
type Phase = 'intro' | 'running' | 'switch' | 'result'
type Eye = 'right' | 'left'
type EyeMode = 'both' | 'right' | 'left'

const DIRS: Direction[] = ['up', 'down', 'left', 'right']
const DIR_LABEL: Record<string, string> = { up: '上', down: '下', left: '左', right: '右' }
type LensMode = 'naked' | 'glasses' | 'contact'
const LENS_LABEL: Record<LensMode, string> = { naked: '裸眼', glasses: '框架眼镜', contact: '隐形眼镜' }
const CONTRAST_LEVELS = [0.55, 0.4, 0.28, 0.18, 0.11, 0.06]
const LOGMAR_TRIALS = 10
const CONTRAST_TRIALS = 8
const ASTIG_TRIALS = 4
const COLOR_TRIALS = 3

const MODES: Record<Mode, { title: string; tag: string; intro: string; stage: string }> = {
  logmar: {
    title: '远视力检测',
    tag: 'LogMAR',
    intro: '屏幕上的 E 字会自适应调整大小。请指向 E 的开口方向；看不清就选“看不清”。',
    stage: 'E 字视标',
  },
  contrast: {
    title: '对比敏感度',
    tag: 'Contrast',
    intro: '保持视标大小不变，灰度会逐级变浅。请选择你能辨认的 E 字开口方向。',
    stage: '灰度视标',
  },
  astigmatism: {
    title: '散光筛查',
    tag: 'Astigmatism',
    intro: '四条方向的线条亮度相同。请选择你主观感觉最清晰的方向；没有差异也可以选“无差异”。',
    stage: '散光盘',
  },
  color: {
    title: '色觉测试',
    tag: 'Color demo',
    intro: '在点阵图版中辨认隐藏的数字。共 3 张，用于色觉筛查演示。',
    stage: '点阵图版',
  },
  amsler: {
    title: '黄斑初筛',
    tag: 'Amsler',
    intro: '遮住一只眼，注视中心黑点，判断网格是否出现扭曲、缺损或暗区。双眼分别完成。',
    stage: 'Amsler 网格',
  },
}

const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value))
const randomDir = (): Direction => DIRS[Math.floor(Math.random() * DIRS.length)]
const fmtTime = () => {
  const date = new Date()
  const pad = (value: number) => String(value).padStart(2, '0')
  return `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`
}

interface Trial {
  level: number
  correct: boolean
  answer: string
  direction: Direction
}

interface LogmarResult {
  eye: Eye
  logmar: number
  decimal: number
  confidence: string
  trials: number
}

interface ResultData {
  mode: Mode
  logmar?: Partial<Record<Eye, LogmarResult>>
  contrast?: { level: number; max: number; trials: number }
  astig?: { reported: boolean; direction: string | null; trials: number; consistent: boolean }
  color?: { correct: number; total: number }
  amsler?: Partial<Record<Eye, 'normal' | 'abnormal'>>
}

function estimateLogmar(history: Trial[], fallback: number): number {
  if (!history.length) return fallback
  const tail = history.slice(-3)
  return clamp(Math.round((tail.reduce((sum, item) => sum + item.level, 0) / tail.length) * 10) / 10, -0.2, 1.5)
}

function confidenceFor(history: Trial[]): string {
  const tail = history.slice(-5)
  const correct = tail.filter((item) => item.correct).length
  if (correct >= 4) return '高'
  if (correct >= 2) return '中'
  return '低'
}

export default function ScreeningPage() {
  const { type } = useParams()
  const mode = (type || 'logmar') as Mode
  const meta = MODES[mode] || MODES.logmar
  const navigate = useNavigate()
  const [cameraEnabled] = useState(() => localStorage.getItem('eyevault.camera') !== 'off')
  const [distanceScale, setDistanceScale] = useState(() => {
    const value = Number(localStorage.getItem('eyevault.distanceScale') || 1)
    return Number.isFinite(value) && value >= 0.6 && value <= 1.6 ? value : 1
  })
  const vision = useVision({ enabled: cameraEnabled, distanceScale })
  const [phase, setPhase] = useState<Phase>('intro')
  const [eyeMode, setEyeMode] = useState<EyeMode>('both')
  const [eye, setEye] = useState<Eye>('right')
  const [level, setLevel] = useState(1)
  const [direction, setDirection] = useState<Direction>(() => randomDir())
  const [history, setHistory] = useState<Trial[]>([])
  const [contrastIndex, setContrastIndex] = useState(0)
  const [contrastBest, setContrastBest] = useState(0)
  const [astigChoices, setAstigChoices] = useState<string[]>([])
  const [colorQuestion, setColorQuestion] = useState(() => randomColorQuestion())
  const [colorIndex, setColorIndex] = useState(0)
  const [colorCorrect, setColorCorrect] = useState(0)
  const [amslerAnswers, setAmslerAnswers] = useState<Partial<Record<Eye, 'normal' | 'abnormal'>>>({})
  const [feedback, setFeedback] = useState<{ ok: boolean; msg: string } | null>(null)
  const [locked, setLocked] = useState(false)
  const [events, setEvents] = useState<{ id: number; source: string; text: string; time: string }[]>([])
  const [result, setResult] = useState<ResultData | null>(null)
  const [calibration, setCalibration] = useState(() => Number(localStorage.getItem('eyevault.pxPerCm') || 45))
  const [distance, setDistance] = useState(60)
  const [autoDistance, setAutoDistance] = useState(() => localStorage.getItem('eyevault.autoDistance') !== 'off')
  const [lockedDistance, setLockedDistance] = useState<{ cm: number; source: 'camera' | 'manual' } | null>(null)
  const [lensMode, setLensMode] = useState<LensMode>('naked')
  const [voiceEnabled, setVoiceEnabled] = useState(() => localStorage.getItem('eyevault.voice') === 'on')
  const [headEnabled] = useState(() => localStorage.getItem('eyevault.headAnswer') === 'on')
  const [saving, setSaving] = useState(false)
  const [reporting, setReporting] = useState(false)
  const [error, setError] = useState('')
  const logmarResultsRef = useRef<Partial<Record<Eye, LogmarResult>>>({})
  const sessionIdsRef = useRef<number[]>([])
  const eventIdRef = useRef(0)
  const lockedRef = useRef(false)
  const lensTouchedRef = useRef(false)

  useEffect(() => {
    localStorage.setItem('eyevault.pxPerCm', String(calibration))
  }, [calibration])

  useEffect(() => {
    localStorage.setItem('eyevault.distanceScale', String(distanceScale))
  }, [distanceScale])

  useEffect(() => {
    localStorage.setItem('eyevault.autoDistance', autoDistance ? 'on' : 'off')
  }, [autoDistance])

  useEffect(() => {
    localStorage.setItem('eyevault.voice', voiceEnabled ? 'on' : 'off')
  }, [voiceEnabled])

  useEffect(() => {
    let cancelled = false
    api
      .getProfile()
      .then((profile) => {
        if (cancelled || lensTouchedRef.current) return
        setLensMode(
          profile.wearsGlasses === 'frame'
            ? 'glasses'
            : profile.wearsGlasses === 'contact'
              ? 'contact'
              : 'naked',
        )
      })
      .catch(() => undefined)
    return () => {
      cancelled = true
    }
  }, [])

  const autoDistanceCm =
    autoDistance &&
    cameraEnabled &&
    phase === 'intro' &&
    vision.status === 'ready' &&
    vision.snapshot.face &&
    vision.snapshot.distance != null &&
    vision.snapshot.distance >= 35 &&
    vision.snapshot.distance <= 100
      ? Math.round(vision.snapshot.distance)
      : null

  useEffect(() => {
    if (autoDistanceCm == null) return undefined
    const timer = window.setTimeout(() => setDistance(autoDistanceCm), 650)
    return () => window.clearTimeout(timer)
  }, [autoDistanceCm])

  const effectiveDistance = lockedDistance?.cm ?? distance
  const effectiveDistanceSource =
    lockedDistance?.source ??
    (autoDistanceCm != null ? 'camera' : 'manual')
  const distanceCalibrated = Math.abs(distanceScale - 1) > 0.01

  const calibrateDistance = () => {
    const observed = vision.snapshot.distance
    if (!observed || observed <= 0) return
    const next = clamp((distanceScale * 60) / observed, 0.6, 1.6)
    setDistanceScale(Number(next.toFixed(3)))
    setDistance(60)
    setAutoDistance(true)
  }

  const resetDistanceCalibration = () => {
    setDistanceScale(1)
    localStorage.removeItem('eyevault.distanceScale')
  }

  useEffect(() => {
    if (!MODES[mode]) navigate('/screening', { replace: true })
  }, [mode, navigate])

  const pushEvent = (source: string, text: string) => {
    eventIdRef.current += 1
    setEvents((prev) => [{ id: eventIdRef.current, source, text, time: fmtTime() }, ...prev].slice(0, 6))
  }

  const launch = () => {
    sessionIdsRef.current = []
    logmarResultsRef.current = {}
    setLockedDistance({
      cm: distance,
      source:
        autoDistanceCm != null && Math.abs(distance - autoDistanceCm) <= 2
          ? 'camera'
          : 'manual',
    })
    setPhase('running')
    setEye(eyeMode === 'left' ? 'left' : 'right')
    setLevel(1)
    setDirection(randomDir())
    setHistory([])
    setContrastIndex(0)
    setContrastBest(0)
    setAstigChoices([])
    setColorQuestion(randomColorQuestion())
    setColorIndex(0)
    setColorCorrect(0)
    setAmslerAnswers({})
    setResult(null)
    setFeedback(null)
    setLocked(false)
    lockedRef.current = false
    setError('')
  }

  const continueEye = () => {
    setHistory([])
    setLevel(1)
    setDirection(randomDir())
    setFeedback(null)
    setLocked(false)
    lockedRef.current = false
    setPhase('running')
  }

  const saveScreening = async (
    payload: Omit<Screening, 'id'>,
  ): Promise<number | null> => {
    try {
      const saved = await api.createScreening(payload)
      sessionIdsRef.current.push(saved.id)
      return saved.id
    } catch (err) {
      setError(err instanceof Error ? err.message : '保存检测结果失败')
      return null
    }
  }

  const finishLogmar = async (hist: Trial[]) => {
    const logmar = estimateLogmar(hist, level)
    const decimal = Number((10 ** -logmar).toFixed(1))
    const confidence = confidenceFor(hist)
    const resultItem: LogmarResult = { eye, logmar, decimal, confidence, trials: hist.length }
    logmarResultsRef.current = { ...logmarResultsRef.current, [eye]: resultItem }
    setSaving(true)
    await saveScreening({
      type: 'logmar',
      eye,
      calibrationPxPerCm: calibration,
      distanceCm: effectiveDistance,
      distanceSource: effectiveDistanceSource,
      distanceValid: true,
      lensMode,
      metrics: { logmar, decimal, trials: hist.length, correct: hist.filter((h) => h.correct).length },
      score: Math.round(clamp((1.5 - logmar) / 1.7 * 100, 0, 100)),
      confidence,
      flags: { mode, calibration: true },
    })
    setSaving(false)
    if (eyeMode === 'both' && eye === 'right') {
      setEye('left')
      setPhase('switch')
    } else {
      setResult({ mode: 'logmar', logmar: logmarResultsRef.current })
      setPhase('result')
    }
  }

  const finishContrast = async (nextBest: number) => {
    setSaving(true)
    await saveScreening({
      type: 'contrast',
      eye: 'both',
      calibrationPxPerCm: calibration,
      distanceCm: effectiveDistance,
      distanceSource: effectiveDistanceSource,
      distanceValid: true,
      lensMode,
      metrics: { contrastLevel: nextBest, contrastMax: CONTRAST_LEVELS.length, trials: CONTRAST_TRIALS },
      score: Math.round((nextBest / CONTRAST_LEVELS.length) * 100),
      confidence: '中',
      flags: { mode, simplified: true },
    })
    setSaving(false)
    setResult({ mode: 'contrast', contrast: { level: nextBest, max: CONTRAST_LEVELS.length, trials: CONTRAST_TRIALS } })
    setPhase('result')
  }

  const finishAstig = async (choices: string[]) => {
    const nonNone = choices.filter((choice) => choice !== 'none')
    const counts: Record<string, number> = {}
    nonNone.forEach((choice) => {
      counts[choice] = (counts[choice] || 0) + 1
    })
    const directionValue = Object.entries(counts).sort((a, b) => b[1] - a[1])[0]?.[0] || null
    const reported = nonNone.length > 0
    const consistent = nonNone.length > 0 ? Object.values(counts).some((count) => count >= Math.ceil(nonNone.length / 2)) : true
    setSaving(true)
    await saveScreening({
      type: 'astigmatism',
      eye: 'both',
      calibrationPxPerCm: calibration,
      distanceCm: effectiveDistance,
      distanceSource: effectiveDistanceSource,
      distanceValid: true,
      lensMode,
      metrics: { reported, direction: directionValue, trials: choices.length, consistent },
      score: reported ? 58 : 76,
      confidence: '低',
      flags: { mode, subjective: true },
    })
    setSaving(false)
    setResult({ mode: 'astigmatism', astig: { reported, direction: directionValue, trials: choices.length, consistent } })
    setPhase('result')
  }

  const finishColor = async (correct: number) => {
    setSaving(true)
    await saveScreening({
      type: 'color',
      eye: 'both',
      calibrationPxPerCm: calibration,
      distanceCm: effectiveDistance,
      distanceSource: effectiveDistanceSource,
      distanceValid: true,
      lensMode,
      metrics: { correct, total: COLOR_TRIALS },
      score: Math.round((correct / COLOR_TRIALS) * 100),
      confidence: '低',
      flags: { mode, demo: true },
    })
    setSaving(false)
    setResult({ mode: 'color', color: { correct, total: COLOR_TRIALS } })
    setPhase('result')
  }

  const finishAmsler = async (answers: Partial<Record<Eye, 'normal' | 'abnormal'>>) => {
    setSaving(true)
    for (const eyeKey of ['right', 'left'] as Eye[]) {
      const answer = answers[eyeKey]
      if (!answer) continue
      await saveScreening({
        type: 'amsler',
        eye: eyeKey,
        calibrationPxPerCm: calibration,
        distanceCm: effectiveDistance,
        distanceSource: effectiveDistanceSource,
        distanceValid: true,
        lensMode,
        metrics: { answer },
        score: answer === 'normal' ? 85 : 25,
        confidence: '低',
        flags: { mode, screening: true },
      })
    }
    setSaving(false)
    setResult({ mode: 'amsler', amsler: answers })
    setPhase('result')
  }

  const handleAnswer = (answer: string, source: AnswerSource) => {
    if (phase !== 'running' || lockedRef.current) return
    pushEvent(source, answer)
    if (mode === 'logmar') {
      if (answer === 'clear') {
        setFeedback({ ok: true, msg: '已确认看清，请指向 E 的开口方向' })
        window.setTimeout(() => setFeedback(null), 900)
        return
      }
      if (!DIRS.includes(answer as Direction) && answer !== 'unclear') return
      lockedRef.current = true
      setLocked(true)
      const correct = answer === direction
      const entry: Trial = { level, correct, answer, direction }
      const nextHistory = [...history, entry]
      const nextLevel = clamp(Math.round((level + (correct ? -0.1 : 0.1)) * 10) / 10, -0.2, 1.5)
      setHistory(nextHistory)
      setLevel(nextLevel)
      setFeedback({ ok: correct, msg: correct ? '方向正确' : answer === 'unclear' ? '已记录看不清' : '方向有误' })
      window.setTimeout(() => {
        setFeedback(null)
        lockedRef.current = false
        setLocked(false)
        if (nextHistory.length >= LOGMAR_TRIALS) {
          void finishLogmar(nextHistory)
        } else {
          setDirection(randomDir())
        }
      }, 460)
      return
    }

    if (mode === 'contrast') {
      if (!DIRS.includes(answer as Direction) && answer !== 'unclear') return
      lockedRef.current = true
      setLocked(true)
      const correct = answer === direction
      const nextBest = correct ? Math.max(contrastBest, contrastIndex + 1) : contrastBest
      const nextIndex = correct
        ? Math.min(CONTRAST_LEVELS.length - 1, contrastIndex + 1)
        : Math.max(0, contrastIndex - 1)
      const nextTrial = history.length + 1
      setHistory((prev) => [...prev, { level: contrastIndex, correct, answer, direction }])
      setContrastBest(nextBest)
      setContrastIndex(nextIndex)
      setFeedback({ ok: correct, msg: correct ? '方向正确' : answer === 'unclear' ? '已记录看不清' : '方向有误' })
      window.setTimeout(() => {
        setFeedback(null)
        lockedRef.current = false
        setLocked(false)
        if (nextTrial >= CONTRAST_TRIALS) {
          void finishContrast(nextBest)
        } else {
          setDirection(randomDir())
        }
      }, 420)
      return
    }

    if (mode === 'astigmatism') {
      if (!DIRS.includes(answer as Direction) && answer !== 'none') return
      lockedRef.current = true
      setLocked(true)
      const nextChoices = [...astigChoices, answer]
      setAstigChoices(nextChoices)
      setFeedback({ ok: true, msg: answer === 'none' ? '已记录：无明显差异' : `已记录：${DIR_LABEL[answer] || answer}方` })
      window.setTimeout(() => {
        setFeedback(null)
        lockedRef.current = false
        setLocked(false)
        if (nextChoices.length >= ASTIG_TRIALS) {
          void finishAstig(nextChoices)
        }
      }, 420)
      return
    }

    if (mode === 'color') {
      if (!/^\d$/.test(answer)) return
      lockedRef.current = true
      setLocked(true)
      const digit = Number(answer)
      const correct = digit === colorQuestion.digit
      const nextCorrect = colorCorrect + (correct ? 1 : 0)
      const nextIndex = colorIndex + 1
      setColorCorrect(nextCorrect)
      setFeedback({ ok: correct, msg: correct ? `正确，是 ${digit}` : `不对，答案是 ${colorQuestion.digit}` })
      window.setTimeout(() => {
        setFeedback(null)
        lockedRef.current = false
        setLocked(false)
        if (nextIndex >= COLOR_TRIALS) {
          void finishColor(nextCorrect)
        } else {
          setColorIndex(nextIndex)
          setColorQuestion(randomColorQuestion())
        }
      }, 760)
      return
    }

    if (mode === 'amsler') {
      if (answer !== 'normal' && answer !== 'abnormal') return
      lockedRef.current = true
      setLocked(true)
      const nextAnswers = { ...amslerAnswers, [eye]: answer }
      setAmslerAnswers(nextAnswers)
      setFeedback({ ok: answer === 'normal', msg: answer === 'normal' ? '已记录：未见明显异常' : '已记录：有扭曲/缺损' })
      window.setTimeout(() => {
        setFeedback(null)
        lockedRef.current = false
        setLocked(false)
        if (eye === 'right') {
          setEye('left')
          setPhase('switch')
        } else {
          void finishAmsler(nextAnswers)
        }
      }, 520)
    }
  }

  useMultimodalAnswer({
    active: phase === 'running',
    locked,
    headEnabled,
    snapshot: vision.snapshot,
    onAnswer: handleAnswer,
  })

  const voice = useVoiceAnswer({
    active: phase === 'running',
    enabled: voiceEnabled,
    onAnswer: handleAnswer,
  })

  const letterLogmar = mode === 'contrast' ? 0.5 : level
  const letterPx = clamp(
    effectiveDistance * Math.tan(((5 * 10 ** letterLogmar) * Math.PI) / 10800) * calibration,
    4,
    340,
  )
  const caption = useMemo(() => {
    if (mode === 'logmar' || mode === 'contrast') {
      const distanceLabel = effectiveDistanceSource === 'camera' ? '自动锁定' : '手动'
      return `视标 ${Math.round(letterPx)}px · ${distanceLabel} ${effectiveDistance}cm · 摄像头实时 ${
        vision.snapshot.distance ? `${Math.round(vision.snapshot.distance)}cm` : '—'
      } · ${calibration.toFixed(1)}px/cm`
    }
    if (mode === 'astigmatism') return '四条方向等亮；请选择主观最清晰方向'
    if (mode === 'color') return `点阵图版 ${Math.min(colorIndex + 1, COLOR_TRIALS)} / ${COLOR_TRIALS}`
    return eye === 'right' ? '右眼 · 遮住左眼，注视中心黑点' : '左眼 · 遮住右眼，注视中心黑点'
  }, [
    mode,
    letterPx,
    effectiveDistance,
    effectiveDistanceSource,
    vision.snapshot.distance,
    calibration,
    colorIndex,
    eye,
  ])

  const generateReport = async () => {
    setReporting(true)
    setError('')
    try {
      const [profile, currentSummary] = await Promise.all([
        api.getProfile(),
        api.summary().catch(() => null),
      ])
      const current: Record<string, unknown> = {
        reportType: 'single',
        lensMode,
        distanceCm: effectiveDistance,
        distanceSource: effectiveDistanceSource,
        distanceCalibrated,
      }
      if (result?.mode === 'logmar') {
        current.logmarRight = result.logmar?.right?.logmar
        current.logmarLeft = result.logmar?.left?.logmar
      } else if (result?.mode === 'contrast') {
        current.contrastLevel = result.contrast?.level
        current.contrastMax = result.contrast?.max
      } else if (result?.mode === 'astigmatism') {
        current.astigmatism = {
          reported: result.astig?.reported,
          direction: result.astig?.direction,
          consistent: result.astig?.consistent,
        }
      } else if (result?.mode === 'color') {
        current.color = { correct: result.color?.correct, total: result.color?.total }
      } else if (result?.mode === 'amsler') {
        current.amsler = result.amsler
      }
      const report = await api.analyze({
        profile,
        current,
        history: buildReportHistory(currentSummary, sessionIdsRef.current.length),
        sessionIds: sessionIdsRef.current,
        scope: 'single',
      })
      navigate(`/analysis/${report.id}`)
    } catch (err) {
      setError(err instanceof Error ? err.message : '生成报告失败')
    } finally {
      setReporting(false)
    }
  }

  const restart = () => {
    logmarResultsRef.current = {}
    sessionIdsRef.current = []
    setLockedDistance(null)
    setResult(null)
    setPhase('intro')
    setError('')
  }

  const renderStage = () => {
    if (phase === 'intro') {
      return (
        <div style={{ maxWidth: 520, textAlign: 'center' }}>
          <div className="eyebrow">{meta.tag} · 检测说明</div>
          <h2 style={{ color: '#e7ede6', fontSize: 30, margin: '10px 0 12px' }}>{meta.title}</h2>
          <p style={{ color: 'rgba(231,237,230,.62)', fontSize: 13, lineHeight: 1.9 }}>{meta.intro}</p>
          <div style={{ display: 'flex', gap: 8, justifyContent: 'center', flexWrap: 'wrap', marginTop: 18 }}>
            <span className="tag" style={{ background: 'rgba(255,255,255,.06)', color: '#d7e7de', borderColor: 'rgba(255,255,255,.14)' }}>
              键盘 / 手势 / 头部
            </span>
            <span className="tag" style={{ background: 'rgba(255,255,255,.06)', color: '#d7e7de', borderColor: 'rgba(255,255,255,.14)' }}>
              语音 {voiceEnabled ? (voice.status === 'listening' ? '聆听中' : '已开启') : '可选'}
            </span>
          </div>
        </div>
      )
    }

    if (phase === 'switch') {
      return (
        <div style={{ textAlign: 'center', maxWidth: 420 }}>
          <div style={{ width: 42, height: 42, borderRadius: '50%', background: 'rgba(52,211,153,.14)', color: '#6ee7b7', display: 'grid', placeItems: 'center', margin: '0 auto 14px' }}>
            <Check size={20} />
          </div>
          <div className="mono" style={{ fontSize: 10, letterSpacing: '.16em', color: 'rgba(231,237,230,.5)' }}>
            {eye === 'left' ? 'RIGHT EYE DONE' : 'RIGHT EYE DONE'}
          </div>
          <h2 style={{ color: '#e7ede6', fontSize: 26, margin: '8px 0' }}>
            {mode === 'amsler' ? '请遮住右眼' : '请遮住右眼'}
          </h2>
          <p style={{ color: 'rgba(231,237,230,.6)', fontSize: 13, lineHeight: 1.8 }}>
            {mode === 'amsler'
              ? '用手掌轻轻遮住右眼，不要按压眼球；注视屏幕中心黑点，判断网格。'
              : '用手掌轻轻遮住右眼，不要按压眼球。确认左眼能看清屏幕后继续。'}
          </p>
          <button className="btn clay" style={{ marginTop: 18 }} onClick={continueEye}>
            开始左眼检测 <ArrowRight size={14} />
          </button>
        </div>
      )
    }

    if (phase === 'result' && result) {
      return (
        <ResultPanel
          result={result}
          onReport={generateReport}
          reporting={reporting}
          onRestart={restart}
          error={error}
          context={`${LENS_LABEL[lensMode]} · ${effectiveDistance}cm · ${effectiveDistanceSource === 'camera' ? '摄像头自动测距' : '手动距离'}`}
        />
      )
    }

    return (
      <>
        {mode === 'logmar' && (
          <div className="e-wrap" style={{ width: letterPx, height: letterPx }}>
            <EChart size={letterPx} direction={direction} />
          </div>
        )}
        {mode === 'contrast' && (
          <div className="e-wrap" style={{ width: letterPx, height: letterPx }}>
            <EChart
              size={letterPx}
              direction={direction}
              color={`rgba(248,250,252,${CONTRAST_LEVELS[contrastIndex]})`}
            />
          </div>
        )}
        {mode === 'astigmatism' && <AstigmatismDial />}
        {mode === 'color' && <ColorPlate digit={colorQuestion.digit} seed={colorQuestion.seed} />}
        {mode === 'amsler' && <AmslerGrid />}
        <div className="stage-caption">{caption}</div>
        {feedback && (
          <div className="answer-flash">
            <div style={{ borderLeft: `3px solid ${feedback.ok ? 'var(--pine)' : 'var(--clay)'}` }}>{feedback.msg}</div>
          </div>
        )}
      </>
    )
  }

  const renderConsole = () => {
    if (phase !== 'running') {
      return (
        <div className="console">
          <div className="tiny muted" style={{ lineHeight: 1.8 }}>
            {phase === 'intro'
              ? '检测过程中请保持头部稳定；摄像头会显示距离、姿态、手势与虹膜注视。'
              : phase === 'result'
                ? '结果已保存到本机档案。'
                : '准备好后继续另一只眼。'}
          </div>
        </div>
      )
    }
    if (mode === 'color') {
      return (
        <div className="console">
          <div className="tiny muted" style={{ marginBottom: 10 }}>点击数字 / 键盘数字键 / 语音说数字作答</div>
          <div className="answer-grid" style={{ gridTemplateColumns: 'repeat(5, 1fr)' }}>
            {[1, 2, 3, 4, 5, 6, 7, 8, 9].map((digit) => (
              <button key={digit} className="answer-btn" onClick={() => handleAnswer(String(digit), 'keyboard')}>
                {digit}
              </button>
            ))}
          </div>
          <div className="tiny muted" style={{ marginTop: 10 }}>
            这是原创点阵图版的筛查演示，不是标准 Ishihara 检查。
          </div>
        </div>
      )
    }
    if (mode === 'amsler') {
      return (
        <div className="console">
          <div className="tiny muted" style={{ marginBottom: 10 }}>当前：{eye === 'right' ? '右眼' : '左眼'}；线条看起来正常吗？也可说“正常”或“扭曲”。</div>
          <div style={{ display: 'flex', gap: 8 }}>
            <button className="btn secondary" style={{ flex: 1 }} onClick={() => handleAnswer('normal', 'keyboard')}>
              线条正常
            </button>
            <button className="btn clay" style={{ flex: 1 }} onClick={() => handleAnswer('abnormal', 'keyboard')}>
              有扭曲 / 缺损
            </button>
          </div>
        </div>
      )
    }
    if (mode === 'astigmatism') {
      return (
        <div className="console">
          <div className="tiny muted" style={{ marginBottom: 10 }}>选择主观最清晰的方向；没有差异也可以选“无差异”，或直接说出来。</div>
          <div className="answer-grid">
            <div />
            <button className="answer-btn" onClick={() => handleAnswer('up', 'keyboard')}>↑</button>
            <div />
            <button className="answer-btn" onClick={() => handleAnswer('left', 'keyboard')}>←</button>
            <button className="answer-btn wide" onClick={() => handleAnswer('none', 'keyboard')}>无差异</button>
            <button className="answer-btn" onClick={() => handleAnswer('right', 'keyboard')}>→</button>
            <div />
            <button className="answer-btn" onClick={() => handleAnswer('down', 'keyboard')}>↓</button>
            <div />
          </div>
        </div>
      )
    }
    return (
      <div className="console">
        <div className="tiny muted" style={{ marginBottom: 10 }}>
          键盘方向键 / 手势指向 / 点头摇头 / 语音说方向 / 点击按钮作答
        </div>
        <div className="answer-grid">
          <div />
          <button className="answer-btn" onClick={() => handleAnswer('up', 'keyboard')}>↑</button>
          <div />
          <button className="answer-btn" onClick={() => handleAnswer('left', 'keyboard')}>←</button>
          <button className="answer-btn wide" onClick={() => handleAnswer('unclear', 'keyboard')}>看不清</button>
          <button className="answer-btn" onClick={() => handleAnswer('right', 'keyboard')}>→</button>
          <div />
          <button className="answer-btn" onClick={() => handleAnswer('down', 'keyboard')}>↓</button>
          <div />
        </div>
      </div>
    )
  }

  return (
    <div>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, marginBottom: 14 }}>
        <Link className="btn ghost small" to="/screening">
          <ArrowLeft size={14} /> 返回检查单
        </Link>
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
          <span className="tag pine">{meta.tag}</span>
          <span className="tag">{mode === 'logmar' ? `${history.length} / ${LOGMAR_TRIALS} 次` : meta.stage}</span>
          <span className={`tag ${headEnabled ? 'gold' : ''}`} title="点头/摇头默认关闭，可在设置中开启">
            头部作答 {headEnabled ? '开' : '关'}
          </span>
          <span
            className={`tag ${
              !voiceEnabled
                ? ''
                : voice.status === 'listening'
                  ? 'success'
                  : voice.status === 'denied' || voice.status === 'error'
                    ? 'danger'
                    : 'gold'
            }`}
            title="语音作答可在检测说明页或设置中开启"
          >
            <Mic size={11} /> 语音{' '}
            {!voiceEnabled
              ? '关'
              : voice.status === 'listening'
                ? '聆听'
                : voice.status === 'denied'
                  ? '拒绝'
                  : voice.status === 'unsupported'
                    ? '不支持'
                    : voice.status === 'error'
                      ? '异常'
                      : '开'}
          </span>
          {phase === 'running' && (
            <span className="tag">{effectiveDistanceSource === 'camera' ? '自动' : '手动'} {effectiveDistance}cm</span>
          )}
          {saving && <span className="tag gold"><LoaderCircle size={12} /> 保存中</span>}
        </div>
      </div>

      {error && <div className="error-box" style={{ marginBottom: 12 }}>{error}</div>}

      <div className="screening-layout">
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div className="stage">{renderStage()}</div>
          {phase !== 'result' && (
            <>
              {phase === 'intro' && (
                <div className="card">
                  <div className="form-grid">
                    {mode === 'logmar' && (
                      <div className="field full">
                        <label>测试眼别</label>
                        <div className="chips">
                          {[
                            { value: 'both', label: '双眼分别' },
                            { value: 'right', label: '只测右眼' },
                            { value: 'left', label: '只测左眼' },
                          ].map((option) => (
                            <button
                              key={option.value}
                              className={`chip ${eyeMode === option.value ? 'on' : ''}`}
                              onClick={() => setEyeMode(option.value as EyeMode)}
                            >
                              {option.label}
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                    <div className="field full">
                      <label>本次检测状态</label>
                      <div className="chips">
                        {(Object.keys(LENS_LABEL) as LensMode[]).map((value) => (
                          <button
                            key={value}
                            className={`chip ${lensMode === value ? 'on' : ''}`}
                            onClick={() => {
                              lensTouchedRef.current = true
                              setLensMode(value)
                            }}
                          >
                            {LENS_LABEL[value]}
                          </button>
                        ))}
                      </div>
                    </div>
                    <div className="field">
                      <label>检测距离（cm）</label>
                      <div style={{ display: 'flex', gap: 6 }}>
                        <input
                          className="input mono"
                          type="number"
                          min={35}
                          max={100}
                          value={distance}
                          onChange={(event) => {
                            setAutoDistance(false)
                            setDistance(Number(event.target.value) || 60)
                          }}
                        />
                        <button
                          type="button"
                          className={`chip ${autoDistance ? 'on' : ''}`}
                          onClick={() => setAutoDistance((value) => !value)}
                          title="摄像头稳定识别后自动填入检测距离"
                          style={{ flexShrink: 0, whiteSpace: 'nowrap' }}
                        >
                          自动
                        </button>
                      </div>
                      <div className="tiny muted" style={{ marginTop: 6 }}>
                        {autoDistance ? '摄像头稳定 0.65s 后自动填入；可手动覆盖' : '手动输入，不读取摄像头距离'}
                      </div>
                    </div>
                    <div className="field">
                      <label>摄像头实时距离</label>
                      <div className="input mono" style={{ display: 'flex', alignItems: 'center' }}>
                        {vision.snapshot.distance ? `${Math.round(vision.snapshot.distance)} cm` : vision.status === 'ready' ? '等待人脸' : cameraEnabled ? '摄像头未就绪' : '已在设置中关闭'}
                      </div>
                      <div className="tiny muted" style={{ marginTop: 6 }}>
                        {autoDistanceCm != null ? `将自动锁定 ${autoDistanceCm}cm` : autoDistance ? '等待稳定人脸' : '手动模式'}
                      </div>
                    </div>
                    <div className="field full">
                      <label>摄像头距离标定（可选）</label>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                        <button
                          type="button"
                          className="btn secondary small"
                          disabled={!vision.snapshot.distance || vision.status !== 'ready'}
                          onClick={calibrateDistance}
                        >
                          我已在 60cm 处
                        </button>
                        {distanceCalibrated && (
                          <button type="button" className="btn ghost small" onClick={resetDistanceCalibration}>
                            恢复默认
                          </button>
                        )}
                        <span className="tiny muted">
                          当前校正 ×{distanceScale.toFixed(3)}
                          {distanceCalibrated ? '（已标定）' : '（默认）'}
                        </span>
                      </div>
                      <div className="tiny muted" style={{ marginTop: 6 }}>
                        坐直、正脸，保持约一臂距离后点击；用于补偿不同摄像头的视场角误差。
                      </div>
                    </div>
                    <div className="field full">
                      <label>语音作答</label>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                        <button
                          type="button"
                          className={`chip ${voiceEnabled ? 'on' : ''}`}
                          onClick={() => setVoiceEnabled((value) => !value)}
                        >
                          <Mic size={11} /> {voiceEnabled ? '已开启' : '已关闭'}
                        </button>
                        <span className="tiny muted">
                          Web Speech API · 说“上 / 下 / 左 / 右”“看不清”“无差异”；不支持时自动回退键盘。
                        </span>
                      </div>
                      {voiceEnabled && voice.status === 'unsupported' && (
                        <div className="tiny" style={{ color: 'var(--warning)', marginTop: 6 }}>
                          当前浏览器不支持语音识别，请使用 Chrome / Edge。
                        </div>
                      )}
                      {voiceEnabled && voice.status === 'denied' && (
                        <div className="tiny" style={{ color: 'var(--danger)', marginTop: 6 }}>
                          麦克风权限被拒绝，可在浏览器地址栏重新允许。
                        </div>
                      )}
                      {voiceEnabled && voice.status === 'error' && (
                        <div className="tiny" style={{ color: 'var(--warning)', marginTop: 6 }}>
                          语音识别暂不可用，键盘与手势仍可作答。
                        </div>
                      )}
                      {voiceEnabled && voice.status === 'listening' && voice.lastText && (
                        <div className="tiny muted" style={{ marginTop: 6 }}>
                          最近识别：{voice.lastText}
                        </div>
                      )}
                    </div>
                    <div className="field full">
                      <Calibration pxPerCm={calibration} onChange={setCalibration} />
                    </div>
                  </div>
                  <div style={{ display: 'flex', gap: 8, marginTop: 14, flexWrap: 'wrap' }}>
                    <button className="btn clay" onClick={launch}>
                      开始检测 <ArrowRight size={14} />
                    </button>
                    <span className="tiny muted" style={{ alignSelf: 'center' }}>
                      无摄像头也能用键盘完成。
                    </span>
                  </div>
                </div>
              )}
              {phase === 'running' && renderConsole()}
            </>
          )}
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <CameraView vision={vision} />
          <div className="card tight">
            <div className="card-title" style={{ marginBottom: 6 }}>
              <Eye size={14} /> 最近识别事件
            </div>
            {events.length ? (
              events.map((event) => (
                <div key={event.id} className="metric-row" style={{ padding: '6px 0' }}>
                  <span className="tiny" style={{ textTransform: 'uppercase', letterSpacing: '.08em' }}>{event.source}</span>
                  <span className="tiny mono muted">{event.text} · {event.time}</span>
                </div>
              ))
            ) : (
              <div className="tiny muted">尚无识别事件</div>
            )}
          </div>
          <div className="card tight">
            <div className="card-title" style={{ marginBottom: 6 }}>
              <Sparkles size={14} /> 安全提示
            </div>
            <p className="tiny muted" style={{ lineHeight: 1.8 }}>
              本检测为屏幕自测，受屏幕分辨率、距离、校准和环境光影响，不构成医疗诊断。若出现突然视力下降、闪光感、
              视野缺损或眼痛，请直接就医。
            </p>
          </div>
        </div>
      </div>
    </div>
  )
}

function ResultPanel({
  result,
  onReport,
  reporting,
  onRestart,
  error,
  context,
}: {
  result: ResultData
  onReport: () => void
  reporting: boolean
  onRestart: () => void
  error: string
  context: string
}) {
  return (
    <div style={{ width: '100%', maxWidth: 520, textAlign: 'center' }}>
      <div style={{ width: 46, height: 46, borderRadius: '50%', background: 'rgba(52,211,153,.14)', color: '#6ee7b7', display: 'grid', placeItems: 'center', margin: '0 auto 14px' }}>
        <CircleCheck size={22} />
      </div>
      <div className="eyebrow" style={{ color: 'rgba(231,237,230,.5)' }}>Session complete</div>
      <h2 style={{ color: '#e7ede6', fontSize: 28, margin: '6px 0 8px' }}>检测完成</h2>
      <p style={{ color: 'rgba(231,237,230,.6)', fontSize: 12 }}>结果已写入本机档案</p>
      <p style={{ color: 'rgba(231,237,230,.42)', fontSize: 11, marginTop: 4 }}>{context}</p>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: 10, marginTop: 18 }}>
        {result.mode === 'logmar' && (
          <>
            <ResultCell label="右眼" value={result.logmar?.right ? result.logmar.right.decimal.toFixed(1) : '—'} sub={result.logmar?.right ? `LogMAR ${result.logmar.right.logmar.toFixed(1)} · 置信${result.logmar.right.confidence}` : '未检测'} />
            <ResultCell label="左眼" value={result.logmar?.left ? result.logmar.left.decimal.toFixed(1) : '—'} sub={result.logmar?.left ? `LogMAR ${result.logmar.left.logmar.toFixed(1)} · 置信${result.logmar.left.confidence}` : '未检测'} />
          </>
        )}
        {result.mode === 'contrast' && (
          <ResultCell label="相对灰度等级" value={`${result.contrast?.level || 0}/${result.contrast?.max || 6}`} sub="简化筛查 · 非临床阈值" />
        )}
        {result.mode === 'astigmatism' && (
          <ResultCell label="主观报告" value={result.astig?.reported ? '有方向差异' : '无差异'} sub={result.astig?.direction ? `最清晰：${DIR_LABEL[result.astig.direction] || result.astig.direction}方` : '建议专业复核'} />
        )}
        {result.mode === 'color' && (
          <ResultCell label="识别正确" value={`${result.color?.correct || 0}/${result.color?.total || 3}`} sub="色觉筛查演示" />
        )}
        {result.mode === 'amsler' && (
          <>
            <ResultCell label="右眼" value={result.amsler?.right === 'abnormal' ? '异常' : '正常'} sub="Amsler 网格" />
            <ResultCell label="左眼" value={result.amsler?.left === 'abnormal' ? '异常' : '正常'} sub="Amsler 网格" />
          </>
        )}
      </div>

      {error && <div className="error-box" style={{ marginTop: 12, textAlign: 'left' }}>{error}</div>}

      <div style={{ display: 'flex', gap: 8, justifyContent: 'center', marginTop: 18, flexWrap: 'wrap' }}>
        <button className="btn clay" onClick={onReport} disabled={reporting}>
          {reporting ? <LoaderCircle size={14} className="spin" /> : <Sparkles size={14} />}
          {reporting ? '正在生成报告…' : '生成 AI 报告'}
        </button>
        <button className="btn secondary" onClick={onRestart}>
          <RotateCw size={14} /> 再测一次
        </button>
        <Link className="btn secondary" to="/screening">返回检查单</Link>
      </div>
      <div className="tiny" style={{ color: 'rgba(231,237,230,.45)', marginTop: 12 }}>
        结果仅供健康参考，不构成医疗诊断。
      </div>
    </div>
  )
}

function ResultCell({ label, value, sub }: { label: string; value: string; sub: string }) {
  return (
    <div style={{ border: '1px solid rgba(255,255,255,.1)', borderRadius: 4, padding: 13, background: 'rgba(255,255,255,.04)' }}>
      <div className="mono" style={{ fontSize: 9, letterSpacing: '.12em', color: 'rgba(231,237,230,.45)', textTransform: 'uppercase' }}>{label}</div>
      <div className="mono" style={{ fontSize: 27, marginTop: 5 }}>{value}</div>
      <div style={{ fontSize: 10, color: 'rgba(231,237,230,.5)', marginTop: 4 }}>{sub}</div>
    </div>
  )
}