import { useEffect, useMemo, useState } from 'react'
import {
  Activity,
  BookOpen,
  ClipboardList,
  FolderArchive,
  LayoutDashboard,
  Settings,
} from 'lucide-react'
import {
  Link,
  Navigate,
  Outlet,
  Route,
  Routes,
  useLocation,
  useNavigate,
} from 'react-router-dom'
import { api } from './api'
import type { Health, Profile } from './types'
import OnboardingPage from './pages/OnboardingPage'
import DashboardPage from './pages/DashboardPage'
import ScreeningHubPage from './pages/ScreeningHubPage'
import ScreeningPage from './pages/ScreeningPage'
import TrainingPage from './pages/TrainingPage'
import TrainingPlayPage from './pages/TrainingPlayPage'
import RecordsPage from './pages/RecordsPage'
import AnalysisPage from './pages/AnalysisPage'
import KnowledgePage from './pages/KnowledgePage'
import SettingsPage from './pages/SettingsPage'

const NAV = [
  { to: '/dashboard', label: '今日工作台', icon: LayoutDashboard, index: '01' },
  { to: '/screening', label: '检查单', icon: ClipboardList, index: '02' },
  { to: '/training', label: '训练处方', icon: Activity, index: '03' },
  { to: '/records', label: '眼健康档案', icon: FolderArchive, index: '04' },
  { to: '/knowledge', label: '知识库', icon: BookOpen, index: '05' },
  { to: '/settings', label: '设置', icon: Settings, index: '06' },
]

const TITLES: Record<string, { title: string; eyebrow: string }> = {
  '/dashboard': { title: '今日工作台', eyebrow: 'Dashboard · 今日用眼状态' },
  '/screening': { title: '检查单', eyebrow: 'Screening · 五项检查' },
  '/training': { title: '训练处方', eyebrow: 'Training · 眼动放松' },
  '/records': { title: '眼健康档案', eyebrow: 'Records · 趋势与历史' },
  '/knowledge': { title: '知识库', eyebrow: 'Knowledge · 检索与来源' },
  '/settings': { title: '设置', eyebrow: 'Settings · 画像与隐私' },
}

function ScrollToTop() {
  const { pathname } = useLocation()
  useEffect(() => {
    window.scrollTo(0, 0)
  }, [pathname])
  return null
}

function Layout() {
  const location = useLocation()
  const navigate = useNavigate()
  const [profile, setProfile] = useState<Profile | null>(null)
  const [health, setHealth] = useState<Health | null>(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let cancelled = false
    const refreshHealth = () => {
      api
        .health()
        .then((h) => !cancelled && setHealth(h))
        .catch(() => undefined)
    }
    Promise.all([api.getProfile(), api.health()])
      .then(([p, h]) => {
        if (cancelled) return
        setProfile(p)
        setHealth(h)
        if (!p.onboarded && location.pathname !== '/onboarding') {
          navigate('/onboarding', { replace: true })
        }
      })
      .catch(() => {
        /* backend may be starting */
      })
      .finally(() => !cancelled && setLoading(false))
    window.addEventListener('eyevault:health-changed', refreshHealth)
    return () => {
      cancelled = true
      window.removeEventListener('eyevault:health-changed', refreshHealth)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const meta = useMemo(() => {
    if (location.pathname.startsWith('/screening/')) {
      return { title: '检测执行', eyebrow: 'Screening · 实时记录' }
    }
    if (location.pathname.startsWith('/training/')) {
      return { title: '训练执行', eyebrow: 'Training · 专注跟随' }
    }
    if (location.pathname.startsWith('/analysis/')) {
      return { title: 'AI 解读报告', eyebrow: 'Analysis · 证据与计划' }
    }
    return TITLES[location.pathname] || { title: 'EyeVault', eyebrow: '明眸档案' }
  }, [location.pathname])

  if (loading) {
    return (
      <div className="shell">
        <aside className="sidebar">
          <Brand />
        </aside>
        <main className="main">
          <div className="skeleton" style={{ height: 42, width: '40%', marginBottom: 18 }} />
          <div className="card">
            <div className="skeleton" style={{ height: 18, width: '60%', marginBottom: 12 }} />
            <div className="skeleton" style={{ height: 80 }} />
          </div>
        </main>
      </div>
    )
  }

  return (
    <div className="shell">
      <aside className="sidebar">
        <Brand />
        <nav className="nav">
          <div className="nav-label">Workspace</div>
          {NAV.map((item) => {
            const Icon = item.icon
            const active = location.pathname === item.to || location.pathname.startsWith(item.to + '/')
            return (
              <Link key={item.to} to={item.to} className={`nav-item ${active ? 'active' : ''}`}>
                <Icon size={15} strokeWidth={1.8} />
                <span>{item.label}</span>
                <span className="nav-index">{item.index}</span>
              </Link>
            )
          })}
        </nav>
        <div className="sidebar-foot">
          <div className="privacy-badge">
            <span className={`status-dot ${health?.aiMode === 'mock' ? 'mock' : ''}`} />
            <div>
              <div style={{ color: 'var(--ink)', fontWeight: 600 }}>
                {health?.aiMode === 'real' ? 'DeepSeek 已连接' : '演示模式'}
              </div>
              <div>{health ? `${health.knowledgeDocs} 篇知识库 · 数据仅存本机` : '数据仅存本机'}</div>
            </div>
          </div>
          <div style={{ padding: '0 4px' }}>
            视频帧只在浏览器内推理，不上传。
            <br />
            本作品仅供健康参考。
          </div>
        </div>
      </aside>

      <main className="main">
        <div className="topbar">
          <div className="topbar-title">
            <div className="eyebrow">{meta.eyebrow}</div>
            <h1 className="page-title">{meta.title}</h1>
          </div>
          <div className="topbar-meta">
            <span className="tag pine">
              <span className="status-dot" /> 本地演示
            </span>
            <span className={`tag ${health?.aiMode === 'real' ? 'success' : 'gold'}`}>
              {health?.aiMode === 'real' ? '真实 AI' : 'Mock 报告'}
            </span>
          </div>
        </div>
        <Outlet />
      </main>

      <nav className="mobile-nav">
        {NAV.slice(0, 5).map((item) => {
          const Icon = item.icon
          const active = location.pathname === item.to || location.pathname.startsWith(item.to + '/')
          return (
            <Link key={item.to} to={item.to} className={active ? 'active' : ''}>
              <Icon size={18} strokeWidth={1.8} />
              <span>{item.label.replace('今日', '').replace('眼健康', '')}</span>
            </Link>
          )
        })}
      </nav>
      {profile && !profile.onboarded && location.pathname !== '/onboarding' && (
        <Navigate to="/onboarding" replace />
      )}
    </div>
  )
}

function Brand() {
  return (
    <Link to="/dashboard" className="brand">
      <div className="brand-mark">E</div>
      <div>
        <div className="brand-name">明眸档案</div>
        <div className="brand-sub">EyeVault</div>
      </div>
    </Link>
  )
}

export default function App() {
  return (
    <>
      <ScrollToTop />
      <Routes>
        <Route path="/" element={<Navigate to="/dashboard" replace />} />
        <Route path="/onboarding" element={<OnboardingPage />} />
        <Route element={<Layout />}>
          <Route path="/dashboard" element={<DashboardPage />} />
          <Route path="/screening" element={<ScreeningHubPage />} />
          <Route path="/screening/:type" element={<ScreeningPage />} />
          <Route path="/training" element={<TrainingPage />} />
          <Route path="/training/:id" element={<TrainingPlayPage />} />
          <Route path="/records" element={<RecordsPage />} />
          <Route path="/analysis/:id" element={<AnalysisPage />} />
          <Route path="/knowledge" element={<KnowledgePage />} />
          <Route path="/settings" element={<SettingsPage />} />
          <Route path="*" element={<NotFound />} />
        </Route>
      </Routes>
    </>
  )
}

function NotFound() {
  return (
    <div className="empty">
      <div className="empty-icon">?</div>
      <h2>这一页还没有对焦</h2>
      <p className="muted small" style={{ marginTop: 6 }}>
        返回工作台继续。
      </p>
      <Link className="btn secondary" to="/dashboard" style={{ marginTop: 14 }}>
        回到工作台
      </Link>
    </div>
  )
}