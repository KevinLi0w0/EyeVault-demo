export interface Point {
  x: number
  y: number
  scale?: number
}

export interface Level {
  id: number
  name: string
  desc: string
  tip: string
  icon: string
  path: (t: number) => Point
}

const clamp01 = (value: number) => Math.min(1, Math.max(0, value))
const smooth = (value: number) => value * value * (3 - 2 * value)

function circle(t: number, radius = 0.34): Point {
  return {
    x: 0.5 + radius * Math.cos(t * Math.PI * 2),
    y: 0.5 + radius * Math.sin(t * Math.PI * 2),
    scale: 1,
  }
}

function alongPolyline(t: number, points: Point[]): Point {
  const segments: { a: Point; b: Point; len: number }[] = []
  let total = 0
  for (let i = 0; i < points.length; i++) {
    const a = points[i]
    const b = points[(i + 1) % points.length]
    const len = Math.hypot(b.x - a.x, b.y - a.y)
    segments.push({ a, b, len })
    total += len
  }
  let distance = clamp01(t) * total
  for (const segment of segments) {
    if (distance <= segment.len) {
      const k = segment.len ? distance / segment.len : 0
      return {
        x: segment.a.x + (segment.b.x - segment.a.x) * k,
        y: segment.a.y + (segment.b.y - segment.a.y) * k,
        scale: 1,
      }
    }
    distance -= segment.len
  }
  return { ...points[0], scale: 1 }
}

function piecewise(t: number, points: Point[], hold = 0.08): Point {
  const segments: { a: Point; b: Point; hold: number }[] = []
  for (let i = 0; i < points.length - 1; i++) {
    segments.push({ a: points[i], b: points[i + 1], hold: i === 0 ? 0 : hold })
  }
  const totalHold = segments.reduce((sum, segment) => sum + segment.hold, 0)
  const travel = 1 - totalHold
  const unit = travel / segments.length
  let cursor = 0
  for (const segment of segments) {
    if (t < cursor + segment.hold) return { ...segment.a, scale: 1 }
    cursor += segment.hold
    if (t < cursor + unit) {
      const k = smooth(clamp01((t - cursor) / unit))
      return {
        x: segment.a.x + (segment.b.x - segment.a.x) * k,
        y: segment.a.y + (segment.b.y - segment.a.y) * k,
        scale: 1,
      }
    }
    cursor += unit
  }
  return { ...points[points.length - 1], scale: 1 }
}

const RECT = [
  { x: 0.16, y: 0.2 },
  { x: 0.84, y: 0.2 },
  { x: 0.84, y: 0.8 },
  { x: 0.16, y: 0.8 },
]

const STAR = (() => {
  const points: Point[] = []
  for (let i = 0; i < 10; i++) {
    const radius = i % 2 === 0 ? 0.36 : 0.16
    const angle = -Math.PI / 2 + (i * Math.PI) / 5
    points.push({ x: 0.5 + radius * Math.cos(angle), y: 0.5 + radius * Math.sin(angle) })
  }
  return points
})()

const FIVE = [
  { x: 0.5, y: 0.5 },
  { x: 0.18, y: 0.22 },
  { x: 0.5, y: 0.5 },
  { x: 0.82, y: 0.22 },
  { x: 0.5, y: 0.5 },
  { x: 0.82, y: 0.78 },
  { x: 0.5, y: 0.5 },
  { x: 0.18, y: 0.78 },
  { x: 0.5, y: 0.5 },
]

function randomPath(seed: number) {
  let state = seed % 2147483647
  if (state <= 0) state += 2147483646
  const random = () => {
    state = (state * 16807) % 2147483647
    return state / 2147483647
  }
  const points = Array.from({ length: 7 }, () => ({
    x: 0.2 + random() * 0.6,
    y: 0.2 + random() * 0.6,
  }))
  points.push({ ...points[0] })
  const catmull = (p0: Point, p1: Point, p2: Point, p3: Point, k: number): Point => {
    const k2 = k * k
    const k3 = k2 * k
    return {
      x: 0.5 * (2 * p1.x + (-p0.x + p2.x) * k + (2 * p0.x - 5 * p1.x + 4 * p2.x - p3.x) * k2 + (-p0.x + 3 * p1.x - 3 * p2.x + p3.x) * k3),
      y: 0.5 * (2 * p1.y + (-p0.y + p2.y) * k + (2 * p0.y - 5 * p1.y + 4 * p2.y - p3.y) * k2 + (-p0.y + 3 * p1.y - 3 * p2.y + p3.y) * k3),
      scale: 1,
    }
  }
  return (t: number) => {
    const n = points.length - 1
    const scaled = clamp01(t) * n
    const index = Math.min(n - 1, Math.floor(scaled))
    const local = scaled - index
    return catmull(
      points[Math.max(0, index - 1)],
      points[index],
      points[index + 1],
      points[Math.min(n, index + 2)],
      local,
    )
  }
}

export const DURATION = 30

export const LEVELS: Level[] = [
  {
    id: 1,
    name: '水平扫视',
    desc: '左右方向的热身，适合长时间屏幕后第一组训练。',
    tip: '头部保持不动，只让视线跟随光点。',
    icon: '↔',
    path: (t) => ({ x: 0.5 + 0.36 * Math.sin(t * Math.PI * 4), y: 0.5, scale: 1 }),
  },
  {
    id: 2,
    name: '垂直扫视',
    desc: '上下方向活动，缓解垂直方向运动不足。',
    tip: '不要抬头或低头，只移动眼睛。',
    icon: '↕',
    path: (t) => ({ x: 0.5, y: 0.5 + 0.36 * Math.sin(t * Math.PI * 4), scale: 1 }),
  },
  {
    id: 3,
    name: '对角线交叉',
    desc: '斜向切换，训练眼外肌的协调。',
    tip: '动作放慢，保持呼吸。',
    icon: '⤢',
    path: (t) => {
      const k = Math.sin(t * Math.PI * 4)
      const flip = Math.floor(t * 4) % 2 === 0 ? 1 : -1
      return { x: 0.5 + 0.35 * k, y: 0.5 + 0.35 * k * flip, scale: 1 }
    },
  },
  {
    id: 4,
    name: '顺时针圆环',
    desc: '全方向连续运动，适合放松眼外肌。',
    tip: '光点经过边缘时不要追得太急。',
    icon: '◯',
    path: (t) => circle(t),
  },
  {
    id: 5,
    name: '五点注视',
    desc: '在中心与四个角之间切换，训练注视稳定性。',
    tip: '在每一个点短暂停留，再移动。',
    icon: '⁙',
    path: (t) => piecewise(t, FIVE, 0.09),
  },
  {
    id: 6,
    name: '八字形轨迹',
    desc: '水平与垂直连续切换，训练斜向协调。',
    tip: '保持肩膀放松，不要跟着转头。',
    icon: '∞',
    path: (t) => ({
      x: 0.5 + 0.35 * Math.sin(t * Math.PI * 2),
      y: 0.5 + 0.26 * Math.sin(t * Math.PI * 4),
      scale: 1,
    }),
  },
  {
    id: 7,
    name: '矩形巡迹',
    desc: '沿着屏幕四角移动，模拟日常扫视。',
    tip: '到角点时稍作停留。',
    icon: '▭',
    path: (t) => alongPolyline(t, RECT),
  },
  {
    id: 8,
    name: '螺旋追踪',
    desc: '从外圈到内圈，练习渐进式跟随。',
    tip: '光点变小不代表距离变近；屏幕距离不变。',
    icon: '◎',
    path: (t) => {
      const radius = 0.36 * (1 - 0.76 * t)
      const angle = t * Math.PI * 5
      return {
        x: 0.5 + radius * Math.cos(angle),
        y: 0.5 + radius * Math.sin(angle),
        scale: 1.3 - t * 0.85,
      }
    },
  },
  {
    id: 9,
    name: '星形追踪',
    desc: '多方向快速扫视，提升视线切换。',
    tip: '如果感到眩晕，立即停止并闭眼休息。',
    icon: '☆',
    path: (t) => alongPolyline(t, STAR),
  },
  {
    id: 10,
    name: '随机弧线',
    desc: '不可预测的平滑轨迹，训练综合跟随。',
    tip: '每一次开始都会生成新的路径。',
    icon: '∿',
    path: (t) => randomPath(20261126 + 977)(t),
  },
]

export function getPath(level: Level, seed?: number): (t: number) => Point {
  if (level.id === 10) {
    return randomPath(seed || 20261126 + 977)
  }
  return level.path
}

export function scoreToStars(score: number): number {
  if (score >= 85) return 3
  if (score >= 65) return 2
  if (score >= 40) return 1
  return 0
}