import { useEffect, useRef, useState } from 'react'
import type { AnswerSource } from '../types'

export type VoiceStatus = 'idle' | 'listening' | 'unsupported' | 'denied' | 'error'

interface SpeechRecognitionAlternativeLike {
  transcript: string
  confidence: number
}

interface SpeechRecognitionResultLike {
  isFinal: boolean
  length: number
  [index: number]: SpeechRecognitionAlternativeLike
}

interface SpeechRecognitionResultListLike {
  length: number
  [index: number]: SpeechRecognitionResultLike
}

interface SpeechRecognitionEventLike {
  resultIndex: number
  results: SpeechRecognitionResultListLike
}

interface SpeechRecognitionErrorEventLike {
  error: string
  message?: string
}

interface SpeechRecognitionLike {
  lang: string
  continuous: boolean
  interimResults: boolean
  maxAlternatives: number
  onstart: (() => void) | null
  onresult: ((event: SpeechRecognitionEventLike) => void) | null
  onerror: ((event: SpeechRecognitionErrorEventLike) => void) | null
  onend: (() => void) | null
  start: () => void
  stop: () => void
  abort: () => void
}

type SpeechRecognitionCtor = new () => SpeechRecognitionLike

function getSpeechRecognition(): SpeechRecognitionCtor | null {
  if (typeof window === 'undefined') return null
  const scope = window as Window & {
    SpeechRecognition?: SpeechRecognitionCtor
    webkitSpeechRecognition?: SpeechRecognitionCtor
  }
  return scope.SpeechRecognition || scope.webkitSpeechRecognition || null
}

/**
 * Map a short Chinese utterance to the same answer codes used by the
 * keyboard / gesture / head channels. Returns null when the utterance is not
 * a recognisable answer (small talk, ambient speech, etc.).
 */
export function parseVoiceAnswer(raw: string): string | null {
  const text = raw.replace(/[\s,，。.!！?？、;；:：'"“”‘’]/g, '')
  if (!text) return null

  if (/(看不清|看不见|看不清楚|不清楚|模糊|认不出|认不清)/.test(text)) return 'unclear'
  if (/(无差异|没差异|没有差异|一样|差不多|没区别|没有区别)/.test(text)) return 'none'
  if (/(没有扭曲|无扭曲|没扭曲|正常|没问题)/.test(text)) return 'normal'
  if (/(有扭曲|扭曲|缺损|变形|暗区|异常)/.test(text)) return 'abnormal'

  // Direction words take priority over "clear" so that "右边清楚" is a
  // direction answer, while a bare "清晰" still means confirm-clear.
  if (/(上|上面|上方|向上)/.test(text)) return 'up'
  if (/(下|下面|下方|向下)/.test(text)) return 'down'
  if (/(左|左边|左方|向左)/.test(text)) return 'left'
  if (/(右|右边|右方|向右)/.test(text)) return 'right'
  if (/(清晰|清楚|看清|看得清|看得很清)/.test(text)) return 'clear'

  const digit = text.match(/[1-9]/)
  if (digit) return digit[0]
  const chineseDigits: Record<string, string> = {
    一: '1',
    二: '2',
    两: '2',
    三: '3',
    四: '4',
    五: '5',
    六: '6',
    七: '7',
    八: '8',
    九: '9',
  }
  for (const [word, value] of Object.entries(chineseDigits)) {
    if (text.includes(word)) return value
  }
  return null
}

export function useVoiceAnswer({
  active,
  enabled,
  onAnswer,
}: {
  active: boolean
  enabled: boolean
  onAnswer: (answer: string, source: AnswerSource) => void
}) {
  const [status, setStatus] = useState<VoiceStatus>('idle')
  const [lastText, setLastText] = useState('')
  const onAnswerRef = useRef(onAnswer)
  const shouldRunRef = useRef(false)
  const lastEmitRef = useRef<{ answer: string; at: number } | null>(null)
  onAnswerRef.current = onAnswer

  useEffect(() => {
    if (!active || !enabled) {
      shouldRunRef.current = false
      setStatus('idle')
      return undefined
    }
    const Ctor = getSpeechRecognition()
    if (!Ctor) {
      setStatus('unsupported')
      return undefined
    }

    shouldRunRef.current = true
    lastEmitRef.current = null
    const recognition = new Ctor()
    let stopped = false
    let fatal = false
    let restartTimer = 0

    recognition.lang = 'zh-CN'
    recognition.continuous = true
    recognition.interimResults = false
    recognition.maxAlternatives = 3

    recognition.onstart = () => {
      if (!stopped) setStatus('listening')
    }

    recognition.onresult = (event) => {
      if (stopped) return
      const alternatives: string[] = []
      for (let index = event.resultIndex; index < event.results.length; index += 1) {
        const result = event.results[index]
        if (!result?.isFinal) continue
        for (let alt = 0; alt < result.length; alt += 1) {
          const transcript = result[alt]?.transcript?.trim()
          if (transcript) alternatives.push(transcript)
        }
      }
      for (const transcript of alternatives) {
        setLastText(transcript)
        const answer = parseVoiceAnswer(transcript)
        if (!answer) continue
        const now = Date.now()
        const previous = lastEmitRef.current
        if (previous?.answer === answer && now - previous.at < 1200) break
        lastEmitRef.current = { answer, at: now }
        onAnswerRef.current(answer, 'voice')
        break
      }
    }

    recognition.onerror = (event) => {
      if (stopped) return
      if (event.error === 'not-allowed' || event.error === 'service-not-allowed') {
        fatal = true
        setStatus('denied')
      } else if (event.error === 'audio-capture' || event.error === 'network') {
        fatal = true
        setStatus('error')
      } else if (event.error === 'no-speech') {
        setStatus('listening')
      } else if (event.error !== 'aborted') {
        setStatus('error')
      }
    }

    recognition.onend = () => {
      if (stopped || fatal || !shouldRunRef.current) {
        if (!fatal) setStatus('idle')
        return
      }
      restartTimer = window.setTimeout(() => {
        if (stopped || fatal || !shouldRunRef.current) return
        try {
          recognition.start()
        } catch {
          setStatus('error')
        }
      }, 220)
    }

    try {
      recognition.start()
    } catch {
      setStatus('error')
    }

    return () => {
      stopped = true
      shouldRunRef.current = false
      window.clearTimeout(restartTimer)
      try {
        recognition.abort()
      } catch {
        /* ignore */
      }
    }
  }, [active, enabled])

  return { status, lastText }
}