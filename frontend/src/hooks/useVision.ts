import { useCallback, useEffect, useRef, useState } from 'react'
import { FaceLandmarker, FilesetResolver, HandLandmarker } from '@mediapipe/tasks-vision'
import type { VisionSnapshot } from '../types'

type Landmark = { x: number; y: number; z?: number }

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value))
const dist2 = (a: Landmark, b: Landmark) => Math.hypot(a.x - b.x, a.y - b.y)

const initialSnapshot: VisionSnapshot = {
  face: false,
  hand: false,
  distance: null,
  pose: null,
  gaze: null,
  gesture: null,
  eyeAspect: 0,
  fps: 0,
}

let modelsPromise: Promise<{ face: FaceLandmarker; hand: HandLandmarker }> | null = null

async function createModels() {
  const base = import.meta.env.BASE_URL || '/'
  const fileset = await FilesetResolver.forVisionTasks(`${base}wasm`)
  const faceOptions = {
    runningMode: 'VIDEO' as const,
    numFaces: 1,
    outputFaceBlendshapes: false,
  }
  const handOptions = {
    runningMode: 'VIDEO' as const,
    numHands: 1,
  }
  let face: FaceLandmarker
  let hand: HandLandmarker
  try {
    face = await FaceLandmarker.createFromOptions(fileset, {
      ...faceOptions,
      baseOptions: { modelAssetPath: `${base}models/face_landmarker.task`, delegate: 'GPU' },
    })
  } catch {
    face = await FaceLandmarker.createFromOptions(fileset, {
      ...faceOptions,
      baseOptions: { modelAssetPath: `${base}models/face_landmarker.task`, delegate: 'CPU' },
    })
  }
  try {
    hand = await HandLandmarker.createFromOptions(fileset, {
      ...handOptions,
      baseOptions: { modelAssetPath: `${base}models/hand_landmarker.task`, delegate: 'GPU' },
    })
  } catch {
    hand = await HandLandmarker.createFromOptions(fileset, {
      ...handOptions,
      baseOptions: { modelAssetPath: `${base}models/hand_landmarker.task`, delegate: 'CPU' },
    })
  }
  return { face, hand }
}

function loadModels() {
  if (!modelsPromise) {
    modelsPromise = createModels().catch((error) => {
      modelsPromise = null
      throw error
    })
  }
  return modelsPromise
}

export function distanceCm(
  landmarks: Landmark[],
  videoWidth: number,
  scale = 1,
): number | null {
  if (!landmarks?.length || !videoWidth) return null
  const left = landmarks[468]
  const right = landmarks[473]
  if (!left || !right) return null
  const px = dist2(left, right) * videoWidth
  if (!px || px < 1) return null
  const focalPx = videoWidth * 0.85
  return clamp(((focalPx * 63) / px / 10) * scale, 20, 150)
}

export function headPose(landmarks: Landmark[]) {
  if (!landmarks || landmarks.length < 400) return null
  const left = landmarks[33]
  const right = landmarks[263]
  const nose = landmarks[1]
  const chin = landmarks[152]
  const forehead = landmarks[10]
  if (!left || !right || !nose) return null
  const faceW = dist2(left, right) || 1
  const eyeMid = { x: (left.x + right.x) / 2, y: (left.y + right.y) / 2 }
  const faceH = Math.abs((chin?.y || 0) - (forehead?.y || 0)) || 1
  const yaw = clamp((((nose.x - eyeMid.x) / faceW) * 120), -60, 60)
  const pitch = clamp((((nose.y - eyeMid.y) / faceH) - 0.28) * 140, -45, 45)
  const roll = clamp((Math.atan2(right.y - left.y, right.x - left.x) * 180) / Math.PI, -45, 45)
  return { yaw, pitch, roll }
}

export function gazeOffset(landmarks: Landmark[], pose: { yaw: number; pitch: number } | null) {
  if (!landmarks || landmarks.length < 478) return null
  const eye = (inner: number, outer: number, iris: number, top: number, bottom: number) => {
    const i = landmarks[inner]
    const o = landmarks[outer]
    const p = landmarks[iris]
    const t = landmarks[top]
    const b = landmarks[bottom]
    if (!i || !o || !p) return null
    const cx = (i.x + o.x) / 2
    const cy = ((t?.y ?? p.y) + (b?.y ?? p.y)) / 2
    const w = Math.abs(o.x - i.x) || 1
    const h = Math.abs((b?.y ?? p.y) - (t?.y ?? p.y)) || 1
    return {
      x: clamp(((p.x - cx) / w) * 2.6, -1, 1),
      y: clamp(((p.y - cy) / h) * 1.7, -1, 1),
    }
  }
  const a = eye(133, 33, 468, 159, 145)
  const b = eye(362, 263, 473, 386, 374)
  if (!a || !b) return null
  let x = (a.x + b.x) / 2
  let y = (a.y + b.y) / 2
  if (pose) {
    x = clamp(x - pose.yaw / 80, -1, 1)
    y = clamp(y - pose.pitch / 80, -1, 1)
  }
  return { x, y }
}

export function classifyHand(landmarks: Landmark[]) {
  if (!landmarks || landmarks.length < 21) return null
  const wrist = landmarks[0]
  const chains = [
    { name: 'index', tip: 8, pip: 6 },
    { name: 'middle', tip: 12, pip: 10 },
    { name: 'ring', tip: 16, pip: 14 },
    { name: 'pinky', tip: 20, pip: 18 },
  ]
  const extended: Record<string, boolean> = {}
  for (const finger of chains) {
    extended[finger.name] = dist2(landmarks[finger.tip], wrist) > dist2(landmarks[finger.pip], wrist) * 1.08
  }
  extended.thumb = dist2(landmarks[4], landmarks[5]) > dist2(landmarks[3], landmarks[5]) * 1.15
  const upCount = ['index', 'middle', 'ring', 'pinky'].filter((name) => extended[name]).length
  if (upCount >= 4) return { type: 'open', direction: null }
  if (upCount === 0 && !extended.thumb) return { type: 'fist', direction: null }
  if (extended.index && upCount <= 2 && !extended.middle) {
    const mcp = landmarks[5]
    const tip = landmarks[8]
    const dx = -(tip.x - mcp.x)
    const dy = tip.y - mcp.y
    if (Math.hypot(dx, dy) < 0.03) return { type: 'other', direction: null }
    const direction =
      Math.abs(dx) > Math.abs(dy) * 0.7 ? (dx > 0 ? 'right' : 'left') : dy > 0 ? 'down' : 'up'
    return { type: 'point', direction }
  }
  return { type: 'other', direction: null }
}

export function useVision({
  enabled = true,
  distanceScale = 1,
}: { enabled?: boolean; distanceScale?: number } = {}) {
  const videoRef = useRef<HTMLVideoElement | null>(null)
  const distanceScaleRef = useRef(distanceScale)
  distanceScaleRef.current = distanceScale
  const streamRef = useRef<MediaStream | null>(null)
  const latestRef = useRef<{ face: Landmark[] | null; hand: Landmark[] | null; at: number }>({
    face: null,
    hand: null,
    at: 0,
  })
  const [status, setStatus] = useState<'idle' | 'loading' | 'ready' | 'error'>('idle')
  const [error, setError] = useState('')
  const [snapshot, setSnapshot] = useState<VisionSnapshot>(initialSnapshot)
  const [runId, setRunId] = useState(0)

  const restart = useCallback(() => setRunId((value) => value + 1), [])

  const attachVideo = useCallback((node: HTMLVideoElement | null) => {
    if (!node) {
      if (videoRef.current && !videoRef.current.isConnected) {
        try {
          videoRef.current.srcObject = null
        } catch {
          /* noop */
        }
        videoRef.current = null
      }
      return
    }
    videoRef.current = node
    if (streamRef.current && node.srcObject !== streamRef.current) {
      node.srcObject = streamRef.current
      node.muted = true
      node.play?.().catch(() => undefined)
    }
  }, [])

  useEffect(() => {
    if (!enabled) {
      setStatus('idle')
      return undefined
    }
    let cancelled = false
    let raf = 0
    let stream: MediaStream | null = null
    let smoothDistance: number | null = null
    let lastVideoTime = -1
    let lastUi = 0
    let frames = 0
    let fpsAt = performance.now()
    let fpsValue = 0

    const boot = async () => {
      try {
        setStatus('loading')
        setError('')
        if (!navigator.mediaDevices?.getUserMedia) {
          throw new Error('浏览器不支持摄像头，请使用 Chrome / Edge 最新版')
        }
        stream = await navigator.mediaDevices.getUserMedia({
          audio: false,
          video: { width: { ideal: 1280 }, height: { ideal: 720 }, facingMode: 'user' },
        })
        if (cancelled) {
          stream.getTracks().forEach((track) => track.stop())
          return
        }
        const models = await loadModels()
        if (cancelled) return
        streamRef.current = stream
        const video = videoRef.current
        if (video) {
          video.srcObject = stream
          video.muted = true
          await video.play().catch(() => undefined)
        }
        setStatus('ready')

        const tick = () => {
          if (cancelled) return
          raf = requestAnimationFrame(tick)
          const videoEl = videoRef.current
          if (!videoEl || videoEl.readyState < 2 || videoEl.videoWidth === 0) return
          if (videoEl.currentTime === lastVideoTime) return
          lastVideoTime = videoEl.currentTime
          const ts = performance.now()

          let faceLandmarks: Landmark[] | null = null
          let handLandmarks: Landmark[] | null = null
          try {
            const faceResult = models.face.detectForVideo(videoEl, ts) as {
              faceLandmarks?: Landmark[][]
            }
            faceLandmarks = faceResult.faceLandmarks?.[0] || null
          } catch {
            /* skip frame */
          }
          try {
            const handResult = models.hand.detectForVideo(videoEl, ts) as {
              landmarks?: Landmark[][]
            }
            handLandmarks = handResult.landmarks?.[0] || null
          } catch {
            /* skip frame */
          }

          const distance = faceLandmarks
            ? distanceCm(faceLandmarks, videoEl.videoWidth, distanceScaleRef.current)
            : null
          if (distance != null) {
            smoothDistance = smoothDistance == null ? distance : smoothDistance * 0.82 + distance * 0.18
          } else {
            smoothDistance = null
          }
          const pose = faceLandmarks ? headPose(faceLandmarks) : null
          const gaze = faceLandmarks ? gazeOffset(faceLandmarks, pose) : null
          const gesture = handLandmarks ? classifyHand(handLandmarks) : null

          latestRef.current = { face: faceLandmarks, hand: handLandmarks, at: ts }
          frames += 1
          if (ts - fpsAt > 1000) {
            fpsValue = Math.round((frames * 1000) / (ts - fpsAt))
            frames = 0
            fpsAt = ts
          }

          if (ts - lastUi > 110) {
            lastUi = ts
            setSnapshot({
              face: Boolean(faceLandmarks),
              hand: Boolean(handLandmarks),
              distance: smoothDistance,
              pose,
              gaze,
              gesture,
              eyeAspect: 0,
              fps: fpsValue,
            })
          }
        }
        raf = requestAnimationFrame(tick)
      } catch (err) {
        if (cancelled) return
        const name = err instanceof DOMException ? err.name : ''
        let message = err instanceof Error ? err.message : '摄像头启动失败'
        if (name === 'NotAllowedError' || name === 'SecurityError') {
          message = '摄像头权限被拒绝，请在浏览器地址栏允许摄像头后重试'
        } else if (name === 'NotFoundError') {
          message = '未找到可用摄像头'
        } else if (name === 'NotReadableError') {
          message = '摄像头被其他应用占用'
        }
        setError(message)
        setStatus('error')
      }
    }

    boot()
    return () => {
      cancelled = true
      cancelAnimationFrame(raf)
      if (stream) stream.getTracks().forEach((track) => track.stop())
      if (streamRef.current === stream) streamRef.current = null
      latestRef.current = { face: null, hand: null, at: 0 }
      setStatus('idle')
    }
  }, [enabled, runId])

  return { videoRef, attachVideo, latestRef, status, error, snapshot, restart }
}