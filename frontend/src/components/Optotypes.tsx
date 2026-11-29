import { useEffect, useMemo, useRef, useState } from 'react'

export type Direction = 'up' | 'down' | 'left' | 'right'

const ROTATION: Record<Direction, number> = { right: 0, down: 90, left: 180, up: 270 }

export function EChart({
  size,
  direction,
  color = '#f8fafc',
}: {
  size: number
  direction: Direction
  color?: string
}) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 5 5"
      aria-label={`E 字开口方向 ${direction}`}
      style={{ transform: `rotate(${ROTATION[direction]}deg)` }}
    >
      <g fill={color}>
        <rect x="0" y="0" width="5" height="1" />
        <rect x="0" y="2" width="3" height="1" />
        <rect x="0" y="4" width="5" height="1" />
        <rect x="0" y="0" width="1" height="5" />
      </g>
    </svg>
  )
}

export function AstigmatismDial() {
  const sectors = [
    { dir: 'up' as Direction, x: 50, y: 24, rot: 90 },
    { dir: 'right' as Direction, x: 76, y: 50, rot: 0 },
    { dir: 'down' as Direction, x: 50, y: 76, rot: 90 },
    { dir: 'left' as Direction, x: 24, y: 50, rot: 0 },
  ]
  return (
    <svg width={320} height={320} viewBox="0 0 100 100" className="astig-dial" role="img" aria-label="散光四方向视标">
      <circle cx="50" cy="50" r="46" fill="none" stroke="rgba(255,255,255,0.08)" />
      <circle cx="50" cy="50" r="30" fill="none" stroke="rgba(255,255,255,0.05)" />
      {sectors.map((sector) => (
        <g
          key={sector.dir}
          transform={`translate(${sector.x} ${sector.y}) rotate(${sector.rot})`}
          stroke="rgba(226,232,240,0.78)"
          strokeWidth={1.6}
        >
          {[-10, -5, 0, 5, 10].map((offset) => (
            <line key={offset} x1="-11" y1={offset} x2="11" y2={offset} />
          ))}
        </g>
      ))}
      {[
        { dir: '上', x: 50, y: 7 },
        { dir: '右', x: 93, y: 50 },
        { dir: '下', x: 50, y: 93 },
        { dir: '左', x: 7, y: 50 },
      ].map((label) => (
        <text
          key={label.dir}
          x={label.x}
          y={label.y}
          fill="rgba(148,163,184,0.65)"
          fontSize="5.5"
          textAnchor="middle"
          dominantBaseline="middle"
        >
          {label.dir}
        </text>
      ))}
      <circle cx="50" cy="50" r="1.1" fill="rgba(226,232,240,0.5)" />
    </svg>
  )
}

export function AmslerGrid() {
  return (
    <svg width={340} height={340} viewBox="0 0 200 200" className="amsler-grid" role="img" aria-label="Amsler 网格">
      <rect x="10" y="10" width="180" height="180" fill="#ffffff" rx="2" />
      {Array.from({ length: 19 }, (_, index) => {
        const p = 10 + (index + 1) * 9
        return (
          <g key={index} stroke="rgba(0,0,0,0.55)" strokeWidth="0.55">
            <line x1={p} y1="10" x2={p} y2="190" />
            <line x1="10" y1={p} x2="190" y2={p} />
          </g>
        )
      })}
      <circle cx="100" cy="100" r="2.2" fill="#111" />
      <circle cx="100" cy="100" r="6" fill="none" stroke="rgba(0,0,0,0.18)" strokeWidth="0.7" />
    </svg>
  )
}

const DIGIT_BITMAPS: Record<number, string[]> = {
  2: ['01110', '10001', '00001', '00010', '00100', '01000', '11111'],
  3: ['11110', '00001', '00001', '01110', '00001', '00001', '11110'],
  5: ['11111', '10000', '10000', '11110', '00001', '00001', '11110'],
  6: ['01110', '10000', '10000', '11110', '10001', '10001', '01110'],
  8: ['01110', '10001', '10001', '01110', '10001', '10001', '01110'],
  9: ['01110', '10001', '10001', '01111', '00001', '00001', '01110'],
}

function seeded(seed: number) {
  let state = seed % 2147483647
  if (state <= 0) state += 2147483646
  return () => {
    state = (state * 16807) % 2147483647
    return state / 2147483647
  }
}

function insideDigit(digit: number, x: number, y: number) {
  const bitmap = DIGIT_BITMAPS[digit]
  if (!bitmap) return false
  const col = Math.floor((x / 100) * 5)
  const row = Math.floor((y / 100) * 7)
  if (col < 0 || col > 4 || row < 0 || row > 6) return false
  return bitmap[row][col] === '1'
}

function makeDots(digit: number, seed: number) {
  const random = seeded(seed)
  const dots: { x: number; y: number; r: number; color: string }[] = []
  for (let i = 0; i < 760; i++) {
    const x = 5 + random() * 90
    const y = 5 + random() * 90
    const inside = insideDigit(digit, x, y)
    const hue = inside ? 128 + random() * 16 : 14 + random() * 20
    const saturation = inside ? 62 + random() * 10 : 70
    const lightness = inside ? 42 + random() * 10 : 54 + random() * 8
    dots.push({
      x,
      y,
      r: 1.6 + random() * 2.5,
      color: `hsl(${hue} ${saturation}% ${lightness}%)`,
    })
  }
  return dots
}

export function ColorPlate({ digit, seed }: { digit: number; seed: number }) {
  const dots = useMemo(() => makeDots(digit, seed), [digit, seed])
  return (
    <svg width={320} height={320} viewBox="0 0 100 100" className="color-plate" role="img" aria-label="色觉点阵图">
      <rect width="100" height="100" fill="#d8ad61" />
      {dots.map((dot, index) => (
        <circle key={index} cx={dot.x} cy={dot.y} r={dot.r} fill={dot.color} opacity="0.93" />
      ))}
    </svg>
  )
}

export function randomColorQuestion() {
  const digits = Object.keys(DIGIT_BITMAPS).map(Number)
  const digit = digits[Math.floor(Math.random() * digits.length)]
  return { digit, seed: Math.floor(Math.random() * 99991) + 7 }
}

export function Calibration({
  pxPerCm,
  onChange,
}: {
  pxPerCm: number
  onChange: (value: number) => void
}) {
  const wrapRef = useRef<HTMLDivElement | null>(null)
  const [maxPxPerCm, setMaxPxPerCm] = useState(70)

  useEffect(() => {
    const node = wrapRef.current
    if (!node) return undefined
    const measure = () => {
      const available = Math.max(240, node.clientWidth - 4)
      const next = Math.max(30, Math.min(70, Math.floor((available / 8.56) * 2) / 2))
      setMaxPxPerCm(next)
      if (pxPerCm > next) onChange(next)
    }
    measure()
    if (typeof ResizeObserver === 'undefined') return undefined
    const observer = new ResizeObserver(measure)
    observer.observe(node)
    return () => observer.disconnect()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pxPerCm])

  const width = Math.max(120, 8.56 * Math.min(pxPerCm, maxPxPerCm))
  const limited = maxPxPerCm < 70
  return (
    <div className="card tight" style={{ background: 'rgba(255,253,248,.72)', minWidth: 0, overflow: 'hidden' }}>
      <div ref={wrapRef} style={{ minWidth: 0 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, alignItems: 'baseline' }}>
          <div className="card-title" style={{ marginBottom: 4 }}>
            屏幕校准
          </div>
          <div className="mono muted" style={{ fontSize: 11 }}>{pxPerCm.toFixed(0)} px/cm</div>
        </div>
        <div className="tiny muted" style={{ lineHeight: 1.7, marginBottom: 10 }}>
          横放一张银行卡（宽 8.56cm），拖动滑块直到标尺与卡片等宽。可跳过，但结果会标记“未校准”。
        </div>
        <div style={{ width: '100%', overflow: 'hidden', padding: '4px 0 10px' }}>
          <div style={{ position: 'relative', width, height: 26, minWidth: 120, margin: '0 auto' }}>
            <div style={{ position: 'absolute', left: 0, right: 0, top: '50%', height: 2, background: 'var(--pine)' }} />
            <div style={{ position: 'absolute', left: 0, top: '50%', transform: 'translateY(-50%)', width: 2, height: 16, background: 'var(--pine)' }} />
            <div style={{ position: 'absolute', right: 0, top: '50%', transform: 'translateY(-50%)', width: 2, height: 16, background: 'var(--pine)' }} />
            <div className="mono tiny" style={{ position: 'absolute', left: 0, right: 0, top: 0, textAlign: 'center', color: 'var(--pine)' }}>
              8.56 cm
            </div>
          </div>
        </div>
        <input
          type="range"
          min={30}
          max={maxPxPerCm}
          step={0.5}
          value={Math.min(pxPerCm, maxPxPerCm)}
          onChange={(event) => onChange(Number(event.target.value))}
          style={{ width: '100%', accentColor: 'var(--pine)' }}
        />
        {limited && (
          <div className="tiny" style={{ color: 'var(--clay)', marginTop: 6, lineHeight: 1.6 }}>
            当前窗口最多显示 {maxPxPerCm.toFixed(0)} px/cm。若实物银行卡更宽，请横屏或拉宽窗口后再校准。
          </div>
        )}
      </div>
    </div>
  )
}