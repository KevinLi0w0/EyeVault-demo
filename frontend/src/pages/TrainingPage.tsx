import { useEffect, useMemo, useState } from 'react'
import { Activity, ArrowRight, Clock, Lock, Sparkles, Star } from 'lucide-react'
import { Link } from 'react-router-dom'
import { api } from '../api'
import { DURATION, LEVELS } from '../lib/levels'
import type { Training } from '../types'

export default function TrainingPage() {
  const [sessions, setSessions] = useState<Training[]>([])
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    api
      .training()
      .then(setSessions)
      .catch(() => undefined)
      .finally(() => setLoading(false))
  }, [])

  const bestStars = useMemo(() => {
    const map: Record<number, number> = {}
    for (const session of sessions) {
      map[session.levelId] = Math.max(map[session.levelId] || 0, session.stars)
    }
    return map
  }, [sessions])

  const unlocked = useMemo(() => {
    let max = 1
    for (const level of LEVELS) {
      if ((bestStars[level.id] || 0) >= 1) max = Math.max(max, Math.min(10, level.id + 1))
    }
    return max
  }, [bestStars])

  return (
    <div>
      <section className="section">
        <div className="card" style={{ display: 'flex', gap: 20, alignItems: 'center', flexWrap: 'wrap' }}>
          <div
            style={{
              width: 54,
              height: 54,
              borderRadius: '50%',
              border: '1px solid var(--line-strong)',
              display: 'grid',
              placeItems: 'center',
              background: 'rgba(196,107,74,.08)',
            }}
          >
            <Activity size={24} style={{ color: 'var(--clay)' }} />
          </div>
          <div style={{ flex: 1, minWidth: 220 }}>
            <div className="eyebrow">Training · 眼动放松</div>
            <h2 style={{ marginTop: 4 }}>10 关，由浅入深</h2>
            <p className="muted small" style={{ marginTop: 6 }}>
              每关 {DURATION} 秒。头部尽量不动，只转动眼睛跟随光点；感到酸胀请立即停止。
            </p>
          </div>
          <div style={{ display: 'flex', gap: 18 }}>
            <div>
              <div className="stat-label">已完成</div>
              <div className="mono" style={{ fontSize: 23 }}>{sessions.length} 次</div>
            </div>
            <div>
              <div className="stat-label">累计星星</div>
              <div className="mono" style={{ fontSize: 23, color: 'var(--gold)' }}>
                {sessions.reduce((sum, item) => sum + item.stars, 0)}
              </div>
            </div>
          </div>
        </div>
      </section>

      <section className="section">
        <div className="grid-3">
          {LEVELS.map((level) => {
            const stars = bestStars[level.id] || 0
            const locked = level.id > unlocked
            const content = (
              <div className={`card level-card ${locked ? 'locked' : ''}`} style={{ height: '100%' }}>
                <div className="level-index">{String(level.id).padStart(2, '0')}</div>
                <div style={{ display: 'flex', gap: 12, alignItems: 'flex-start' }}>
                  <div
                    style={{
                      width: 44,
                      height: 44,
                      borderRadius: 4,
                      border: '1px solid var(--line)',
                      display: 'grid',
                      placeItems: 'center',
                      fontFamily: 'var(--serif)',
                      fontSize: 21,
                      color: 'var(--pine)',
                      background: 'rgba(31,92,69,.05)',
                      flexShrink: 0,
                    }}
                  >
                    {level.icon}
                  </div>
                  <div style={{ minWidth: 0 }}>
                    <div style={{ display: 'flex', gap: 7, alignItems: 'center', flexWrap: 'wrap' }}>
                      <h3 style={{ fontSize: 17 }}>{level.name}</h3>
                      {stars > 0 && (
                        <span className="tag gold">
                          <Star size={11} /> {stars}
                        </span>
                      )}
                      {locked && (
                        <span className="tag">
                          <Lock size={11} /> 未解锁
                        </span>
                      )}
                    </div>
                    <p className="small muted" style={{ marginTop: 5, lineHeight: 1.7 }}>{level.desc}</p>
                  </div>
                </div>
                <div className="rule" style={{ margin: '14px 0 10px' }} />
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span className="stars">{'★'.repeat(stars)}{'☆'.repeat(3 - stars)}</span>
                  <span className="tiny" style={{ color: locked ? 'var(--muted)' : 'var(--pine)', display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                    {locked ? '先完成上一关' : '开始'} {!locked && <ArrowRight size={12} />}
                  </span>
                </div>
              </div>
            )
            return locked ? (
              <div key={level.id}>{content}</div>
            ) : (
              <Link key={level.id} to={`/training/${level.id}`}>
                {content}
              </Link>
            )
          })}
        </div>
      </section>

      <section className="section">
        <div className="card">
          <div className="card-title">
            <Sparkles size={15} /> 训练边界
          </div>
          <p className="small muted" style={{ lineHeight: 1.9 }}>
            眼动训练作为用眼行为干预，不宣称治疗近视、散光或眼病。单次训练 {DURATION} 秒；若出现眼痛、眩晕、
            明显酸胀或视物异常，请立即停止并闭眼休息。斜视、眼部术后恢复期人群请先咨询医生。
          </p>
          <div style={{ display: 'flex', gap: 8, marginTop: 12, flexWrap: 'wrap' }}>
            <span className="tag"><Clock size={11} /> 30 秒 / 关</span>
            <span className="tag">头部不动</span>
            <span className="tag">可随时暂停</span>
          </div>
        </div>
      </section>
    </div>
  )
}