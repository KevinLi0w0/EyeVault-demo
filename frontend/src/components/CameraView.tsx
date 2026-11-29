import { useEffect, useRef } from 'react'
import type { MutableRefObject } from 'react'
import type { VisionSnapshot } from '../types'

type Landmark = { x: number; y: number }

const HAND_CONNECTIONS = [
  [0, 1],
  [1, 2],
  [2, 3],
  [3, 4],
  [0, 5],
  [5, 6],
  [6, 7],
  [7, 8],
  [5, 9],
  [9, 10],
  [10, 11],
  [11, 12],
  [9, 13],
  [13, 14],
  [14, 15],
  [15, 16],
  [13, 17],
  [17, 18],
  [18, 19],
  [19, 20],
  [0, 17],
]

interface VisionApi {
  attachVideo: (node: HTMLVideoElement | null) => void
  latestRef: MutableRefObject<{
    face: Landmark[] | null
    hand: Landmark[] | null
    at: number
  }>
  status: 'idle' | 'loading' | 'ready' | 'error'
  error: string
  snapshot: VisionSnapshot
  restart: () => void
}

function draw(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  latest: VisionApi['latestRef']['current'],
  video: HTMLVideoElement | null,
) {
  ctx.clearRect(0, 0, width, height)
  if (!video || !video.videoWidth || !latest.face) return
  const vw = video.videoWidth
  const vh = video.videoHeight
  const scale = Math.max(width / vw, height / vh)
  const dw = vw * scale
  const dh = vh * scale
  const ox = (width - dw) / 2
  const oy = (height - dh) / 2
  const project = (point: Landmark) => ({
    x: ox + point.x * dw,
    y: oy + point.y * dh,
  })

  ctx.fillStyle = 'rgba(111, 207, 151, 0.65)'
  for (const point of latest.face) {
    const q = project(point)
    ctx.beginPath()
    ctx.arc(q.x, q.y, 0.9, 0, Math.PI * 2)
    ctx.fill()
  }

  ctx.strokeStyle = 'rgba(111, 207, 151, 0.95)'
  ctx.lineWidth = 1.4
  for (const index of [468, 473]) {
    const point = latest.face[index]
    if (!point) continue
    const q = project(point)
    ctx.beginPath()
    ctx.arc(q.x, q.y, 4.5, 0, Math.PI * 2)
    ctx.stroke()
  }

  if (latest.hand) {
    ctx.strokeStyle = 'rgba(230, 178, 92, 0.95)'
    ctx.lineWidth = 1.3
    for (const [a, b] of HAND_CONNECTIONS) {
      const pa = latest.hand[a]
      const pb = latest.hand[b]
      if (!pa || !pb) continue
      const qa = project(pa)
      const qb = project(pb)
      ctx.beginPath()
      ctx.moveTo(qa.x, qa.y)
      ctx.lineTo(qb.x, qb.y)
      ctx.stroke()
    }
    ctx.fillStyle = 'rgba(240, 199, 120, 0.95)'
    for (const point of latest.hand) {
      const q = project(point)
      ctx.beginPath()
      ctx.arc(q.x, q.y, 1.8, 0, Math.PI * 2)
      ctx.fill()
    }
  }
}

export function CameraView({ vision }: { vision: VisionApi }) {
  const { attachVideo, latestRef, status, error, snapshot, restart } = vision
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const videoElRef = useRef<HTMLVideoElement | null>(null)

  useEffect(() => {
    let raf = 0
    const loop = () => {
      const canvas = canvasRef.current
      const video = videoElRef.current
      if (canvas && video) {
        const dpr = Math.min(2, window.devicePixelRatio || 1)
        const width = Math.round(canvas.clientWidth * dpr)
        const height = Math.round(canvas.clientHeight * dpr)
        if (width > 0 && height > 0 && (canvas.width !== width || canvas.height !== height)) {
          canvas.width = width
          canvas.height = height
        }
        const ctx = canvas.getContext('2d')
        if (ctx) draw(ctx, canvas.width, canvas.height, latestRef.current, video)
      }
      raf = requestAnimationFrame(loop)
    }
    raf = requestAnimationFrame(loop)
    return () => cancelAnimationFrame(raf)
  }, [latestRef])

  const setVideo = (node: HTMLVideoElement | null) => {
    videoElRef.current = node
    attachVideo(node)
  }

  return (
    <div className="monitor-card">
      <div className="camera-wrap">
        <video ref={setVideo} autoPlay playsInline muted />
        <canvas ref={canvasRef} style={{ pointerEvents: 'none' }} />
        {status !== 'ready' && (
          <div className="camera-empty">
            {status === 'error' ? (
              <div>
                <div style={{ color: '#ffb4a6', marginBottom: 8 }}>{error}</div>
                <button className="btn secondary small" onClick={restart}>
                  重试摄像头
                </button>
              </div>
            ) : (
              <div>
                <div className="mono" style={{ fontSize: 11, letterSpacing: '.14em', marginBottom: 6 }}>
                  CAMERA · MODEL
                </div>
                正在启动摄像头与 MediaPipe…
                <br />
                无摄像头时可直接用键盘作答。
              </div>
            )}
          </div>
        )}
      </div>
      <div className="monitor-stats">
        <div className="monitor-stat">
          <span>距离</span>
          <strong>{snapshot.distance ? `${Math.round(snapshot.distance)} cm` : '—'}</strong>
        </div>
        <div className="monitor-stat">
          <span>姿态</span>
          <strong>
            {snapshot.pose ? `Y${Math.round(snapshot.pose.yaw)}° P${Math.round(snapshot.pose.pitch)}°` : '—'}
          </strong>
        </div>
        <div className="monitor-stat">
          <span>手势</span>
          <strong>
            {snapshot.gesture
              ? snapshot.gesture.type === 'point'
                ? `指向 ${snapshot.gesture.direction || ''}`
                : snapshot.gesture.type === 'open'
                  ? '张开手'
                  : snapshot.gesture.type === 'fist'
                    ? '握拳'
                    : '识别中'
              : '—'}
          </strong>
        </div>
        <div className="monitor-stat">
          <span>注视 / FPS</span>
          <strong>
            {snapshot.gaze ? `${snapshot.gaze.x.toFixed(2)}, ${snapshot.gaze.y.toFixed(2)}` : '—'}
            {snapshot.fps ? ` · ${snapshot.fps}` : ''}
          </strong>
        </div>
      </div>
      <div className="monitor-note">
        {snapshot.face ? '人脸已识别 · 视频帧只在本地推理' : '未检测到人脸 · 请正对摄像头，或用键盘作答'}
      </div>
    </div>
  )
}