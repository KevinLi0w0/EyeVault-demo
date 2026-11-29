import { useEffect, useRef } from 'react'
import type { AnswerSource, VisionSnapshot } from '../types'

interface Options {
  active: boolean
  locked?: boolean
  headEnabled?: boolean
  snapshot: VisionSnapshot
  onAnswer: (answer: string, source: AnswerSource) => void
}

export function useMultimodalAnswer({
  active,
  locked = false,
  headEnabled = false,
  snapshot,
  onAnswer,
}: Options) {
  const onAnswerRef = useRef(onAnswer)
  onAnswerRef.current = onAnswer
  const lockedRef = useRef(locked)
  lockedRef.current = locked
  const candidateRef = useRef<{ key: string; since: number } | null>(null)
  const stableRef = useRef<string | null>(null)
  const cooldownRef = useRef(0)
  const yawBufRef = useRef<{ v: number; t: number }[]>([])
  const pitchBufRef = useRef<{ v: number; t: number }[]>([])
  const lastPoseAtRef = useRef(0)

  // Keyboard is always available and has priority.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (!active || lockedRef.current) return
      const map: Record<string, string> = {
        ArrowUp: 'up',
        ArrowDown: 'down',
        ArrowLeft: 'left',
        ArrowRight: 'right',
      }
      if (map[event.key]) {
        event.preventDefault()
        onAnswerRef.current(map[event.key], 'keyboard')
      } else if (event.key === ' ' || event.key === 'Enter') {
        event.preventDefault()
        onAnswerRef.current('clear', 'keyboard')
      } else if (event.key === 'Backspace') {
        event.preventDefault()
        onAnswerRef.current('unclear', 'keyboard')
      } else if (/^[0-9]$/.test(event.key)) {
        onAnswerRef.current(event.key, 'keyboard')
      } else if (event.key.toLowerCase() === 'n') {
        onAnswerRef.current('normal', 'keyboard')
      } else if (event.key.toLowerCase() === 'a') {
        onAnswerRef.current('abnormal', 'keyboard')
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [active])

  // Stable hand gesture -> answer.
  useEffect(() => {
    if (!active || locked) {
      candidateRef.current = null
      stableRef.current = null
      return
    }
    const gesture = snapshot.gesture
    if (!gesture) {
      candidateRef.current = null
      stableRef.current = null
      return
    }
    const key = `${gesture.type}:${gesture.direction || ''}`
    if (candidateRef.current?.key !== key) {
      candidateRef.current = { key, since: Date.now() }
      return
    }
    if (Date.now() - candidateRef.current.since < 620) return
    if (stableRef.current === key) return
    if (Date.now() < cooldownRef.current) return
    stableRef.current = key
    cooldownRef.current = Date.now() + 1800
    if (gesture.type === 'point' && gesture.direction) {
      onAnswerRef.current(gesture.direction, 'hand')
    } else if (gesture.type === 'open') {
      onAnswerRef.current('clear', 'hand')
    } else if (gesture.type === 'fist') {
      onAnswerRef.current('unclear', 'hand')
    }
  }, [snapshot.gesture, active, locked])

  // Head nod / shake -> answer.
  useEffect(() => {
    if (!active || locked || !headEnabled) {
      yawBufRef.current = []
      pitchBufRef.current = []
      return
    }
    const pose = snapshot.pose
    if (!pose) {
      yawBufRef.current = []
      pitchBufRef.current = []
      return
    }
    const now = Date.now()
    lastPoseAtRef.current = now
    yawBufRef.current.push({ v: pose.yaw, t: now })
    pitchBufRef.current.push({ v: pose.pitch, t: now })
    while (yawBufRef.current.length && now - yawBufRef.current[0].t > 1600) yawBufRef.current.shift()
    while (pitchBufRef.current.length && now - pitchBufRef.current[0].t > 1600) pitchBufRef.current.shift()
    if (now < cooldownRef.current) return
    const yawValues = yawBufRef.current.map((item) => item.v)
    const pitchValues = pitchBufRef.current.map((item) => item.v)
    const yawRange = yawValues.length > 4 ? Math.max(...yawValues) - Math.min(...yawValues) : 0
    const pitchRange = pitchValues.length > 4 ? Math.max(...pitchValues) - Math.min(...pitchValues) : 0
    // Experimental: default off. Deliberate, larger motion + longer cooldown
    // to avoid triggering on normal posture adjustments.
    if (yawRange > 34) {
      cooldownRef.current = now + 2600
      yawBufRef.current = []
      pitchBufRef.current = []
      onAnswerRef.current('unclear', 'head')
    } else if (pitchRange > 30) {
      cooldownRef.current = now + 2600
      yawBufRef.current = []
      pitchBufRef.current = []
      onAnswerRef.current('clear', 'head')
    }
  }, [snapshot.pose, active, locked, headEnabled])
}