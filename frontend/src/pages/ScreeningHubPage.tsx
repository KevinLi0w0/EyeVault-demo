import { useEffect, useMemo, useState } from 'react'
import {
  ArrowRight,
  ChartNoAxesColumn,
  CircleDot,
  Eye,
  Grid3x3,
  Palette,
  Timer,
} from 'lucide-react'
import { Link } from 'react-router-dom'
import { api } from '../api'
import type { Screening } from '../types'

const TESTS = [
  {
    type: 'logmar',
    title: '远视力检测',
    subtitle: 'LogMAR E 字视标',
    desc: '屏幕校准、自适应阶梯、双眼分别；支持键盘、手势、头部作答。',
    icon: Eye,
    minutes: '3–4',
    tone: 'pine',
  },
  {
    type: 'contrast',
    title: '对比敏感度',
    subtitle: '灰度阶梯',
    desc: '固定视标大小，逐级降低灰度；输出相对灰度等级。',
    icon: ChartNoAxesColumn,
    minutes: '1–2',
    tone: 'gold',
  },
  {
    type: 'astigmatism',
    title: '散光筛查',
    subtitle: '四方向主观报告',
    desc: '四条方向等亮，选择最清晰方向；不设“正确答案”。',
    icon: CircleDot,
    minutes: '1',
    tone: 'clay',
  },
  {
    type: 'color',
    title: '色觉测试',
    subtitle: '原创点阵图',
    desc: '3 张原创点阵数字图，用于色觉筛查演示。',
    icon: Palette,
    minutes: '1',
    tone: 'pine',
  },
  {
    type: 'amsler',
    title: '黄斑初筛',
    subtitle: 'Amsler 网格',
    desc: '双眼分别注视网格中心，记录扭曲/缺损/暗区。',
    icon: Grid3x3,
    minutes: '1',
    tone: 'clay',
  },
]

function lastLabel(record?: Screening): string {
  if (!record) return '未检测'
  const metrics = record.metrics || {}
  if (record.type === 'logmar' && metrics.logmar !== undefined) {
    return `LogMAR ${Number(metrics.logmar).toFixed(1)} · ${record.eye === 'right' ? '右眼' : record.eye === 'left' ? '左眼' : '双眼'}`
  }
  if (record.type === 'contrast' && metrics.contrastLevel !== undefined) {
    return `灰度 ${metrics.contrastLevel}/${metrics.contrastMax || 6}`
  }
  if (record.type === 'color' && metrics.correct !== undefined) {
    return `${metrics.correct}/${metrics.total} 正确`
  }
  if (record.type === 'amsler') {
    return `${record.eye === 'right' ? '右眼' : '左眼'} · ${metrics.answer === 'abnormal' ? '异常' : '未见异常'}`
  }
  if (record.type === 'astigmatism') {
    return metrics.reported ? '报告方向差异' : '未报告差异'
  }
  return '已完成'
}

export default function ScreeningHubPage() {
  const [screenings, setScreenings] = useState<Screening[]>([])
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    api
      .screenings()
      .then(setScreenings)
      .catch(() => undefined)
      .finally(() => setLoading(false))
  }, [])

  const latestByType = useMemo(() => {
    const map: Record<string, Screening | undefined> = {}
    for (const item of screenings) {
      if (!map[item.type]) map[item.type] = item
    }
    return map
  }, [screenings])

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
              background: 'rgba(31,92,69,.06)',
            }}
          >
            <Timer size={24} style={{ color: 'var(--pine)' }} />
          </div>
          <div style={{ flex: 1, minWidth: 220 }}>
            <div className="eyebrow">Checklist · 五项检查</div>
            <h2 style={{ marginTop: 4 }}>完成全部检查预计 8–12 分钟</h2>
            <p className="muted small" style={{ marginTop: 6 }}>
              建议在光线均匀、屏幕无强反光的环境下完成；检测结果只作健康参考。
            </p>
          </div>
          <div className="mono muted" style={{ fontSize: 12 }}>
            {screenings.length} 条记录
          </div>
        </div>
      </section>

      <section className="section">
        <div className="card" style={{ padding: 0, overflow: 'hidden' }}>
          <table className="table">
            <thead>
              <tr>
                <th>检查项目</th>
                <th>上次结果</th>
                <th>预计</th>
                <th>状态</th>
                <th style={{ textAlign: 'right' }}>操作</th>
              </tr>
            </thead>
            <tbody>
              {TESTS.map((test) => {
                const Icon = test.icon
                const record = latestByType[test.type]
                return (
                  <tr key={test.type}>
                    <td>
                      <div style={{ display: 'flex', gap: 11, alignItems: 'flex-start' }}>
                        <div
                          style={{
                            width: 36,
                            height: 36,
                            borderRadius: 4,
                            border: '1px solid var(--line)',
                            display: 'grid',
                            placeItems: 'center',
                            background: 'rgba(31,92,69,.05)',
                            flexShrink: 0,
                          }}
                        >
                          <Icon size={18} style={{ color: test.tone === 'clay' ? 'var(--clay)' : 'var(--pine)' }} />
                        </div>
                        <div>
                          <div style={{ fontWeight: 600 }}>{test.title}</div>
                          <div className="tiny muted">{test.subtitle}</div>
                          <div className="small muted" style={{ marginTop: 4, maxWidth: 460 }}>{test.desc}</div>
                        </div>
                      </div>
                    </td>
                    <td>
                      <div className="mono" style={{ fontSize: 12 }}>{loading ? '…' : lastLabel(record)}</div>
                      <div className="tiny muted">
                        {record?.completedAt ? new Date(record.completedAt).toLocaleDateString('zh-CN') : '还没有记录'}
                      </div>
                    </td>
                    <td className="mono" style={{ fontSize: 12 }}>{test.minutes} min</td>
                    <td>
                      <span className={`tag ${record ? 'success' : 'gold'}`}>{record ? '已检测' : '待完成'}</span>
                    </td>
                    <td style={{ textAlign: 'right' }}>
                      <Link className="btn small" to={`/screening/${test.type}`}>
                        开始 <ArrowRight size={13} />
                      </Link>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      </section>

      <section className="section">
        <div className="grid-3">
          <div className="card">
            <div className="card-title">检测前</div>
            <p className="small muted" style={{ lineHeight: 1.8 }}>
              关闭强反光光源；把屏幕亮度调到舒适；佩戴眼镜时保持与平时一致。远视力检测建议先做屏幕校准。
            </p>
          </div>
          <div className="card">
            <div className="card-title">检测中</div>
            <p className="small muted" style={{ lineHeight: 1.8 }}>
              保持头部稳定，距离约 50–70cm；摄像头会显示距离、姿态、手势与虹膜注视。键盘始终可用。
            </p>
          </div>
          <div className="card">
            <div className="card-title">检测后</div>
            <p className="small muted" style={{ lineHeight: 1.8 }}>
              结果写入档案；可生成带引用的 AI 报告。若出现突然视力下降、闪光感或眼痛，请直接就医。
            </p>
          </div>
        </div>
      </section>
    </div>
  )
}