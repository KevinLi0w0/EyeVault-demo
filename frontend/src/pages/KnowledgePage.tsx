import { useEffect, useRef, useState } from 'react'
import { BookOpen, Database, FileUp, LoaderCircle, Search, Sparkles } from 'lucide-react'
import { api } from '../api'
import type { Health, KnowledgeChunk, KnowledgeDoc } from '../types'

export default function KnowledgePage() {
  const [docs, setDocs] = useState<KnowledgeDoc[]>([])
  const [health, setHealth] = useState<Health | null>(null)
  const [query, setQuery] = useState('长时间看屏幕，眼睛干涩，20-20-20 怎么安排？')
  const [results, setResults] = useState<KnowledgeChunk[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [uploadTitle, setUploadTitle] = useState('')
  const [uploading, setUploading] = useState(false)
  const [uploadMessage, setUploadMessage] = useState('')
  const [uploadError, setUploadError] = useState('')
  const [dragActive, setDragActive] = useState(false)
  const fileInputRef = useRef<HTMLInputElement | null>(null)

  useEffect(() => {
    api
      .knowledgeDocs()
      .then(setDocs)
      .catch((err) => setError(err instanceof Error ? err.message : '知识库加载失败'))
    api
      .health()
      .then(setHealth)
      .catch(() => undefined)
  }, [])

  const search = async () => {
    if (!query.trim()) return
    setLoading(true)
    setError('')
    try {
      const response = await api.knowledgeSearch(query, 6)
      setResults(response.results)
    } catch (err) {
      setError(err instanceof Error ? err.message : '检索失败')
    } finally {
      setLoading(false)
    }
  }

  const upload = async (file: File | undefined) => {
    if (!file) return
    setUploadError('')
    setUploadMessage('')
    if (file.size > 8 * 1024 * 1024) {
      setUploadError('文件超过 8MB 限制')
      return
    }
    setUploading(true)
    try {
      const result = await api.uploadKnowledge(file, uploadTitle)
      setUploadMessage(
        `${result.replaced ? '已更新' : '已上传'}「${result.doc.title}」：${result.chunks} 个片段，检索后端 ${result.backend}`,
      )
      setUploadTitle('')
      const [nextDocs, nextHealth] = await Promise.all([api.knowledgeDocs(), api.health()])
      setDocs(nextDocs)
      setHealth(nextHealth)
      window.dispatchEvent(new Event('eyevault:health-changed'))
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : '上传失败')
    } finally {
      setUploading(false)
    }
  }

  return (
    <div>
      <section className="section">
        <div className="card" style={{ display: 'flex', gap: 18, alignItems: 'center', flexWrap: 'wrap' }}>
          <div
            style={{
              width: 52,
              height: 52,
              borderRadius: '50%',
              border: '1px solid var(--line-strong)',
              display: 'grid',
              placeItems: 'center',
              background: 'rgba(31,92,69,.06)',
            }}
          >
            <Database size={23} style={{ color: 'var(--pine)' }} />
          </div>
          <div style={{ flex: 1, minWidth: 220 }}>
            <div className="eyebrow">Knowledge · 检索增强</div>
            <h2 style={{ marginTop: 4 }}>{docs.length} 篇公开资料摘要</h2>
            <p className="muted small" style={{ marginTop: 6 }}>
              AI 报告只依据这里的检索片段写具体结论；每条建议带 chunkId 引用。当前使用{' '}
              {health?.embedding || 'Chroma + bge-small-zh-v1.5'} 做语义检索；只有模型或依赖不可用时才回退轻量字符 n-gram。
            </p>
          </div>
          <button
            className="btn secondary small"
            onClick={() => document.getElementById('knowledge-upload')?.scrollIntoView({ behavior: 'smooth' })}
          >
            <FileUp size={13} /> 上传资料
          </button>
          <span className="tag pine" title={health?.embedding || ''}>
            <Sparkles size={12} /> {health?.embedding?.includes('Chroma') ? 'Chroma + bge' : health ? '检索就绪' : '语义检索'}
          </span>
        </div>
      </section>

      <section className="section" id="knowledge-upload">
        <div className="section-head">
          <div>
            <div className="section-index">01 / UPLOAD</div>
            <h2 className="section-title">上传资料</h2>
          </div>
          <span className="tiny muted">TXT / Markdown / PDF · 单个 ≤8MB</span>
        </div>
        <div className="card">
          <div className="form-grid">
            <div className="field full">
              <label>资料标题（可选）</label>
              <input
                className="input"
                value={uploadTitle}
                onChange={(event) => setUploadTitle(event.target.value)}
                placeholder="默认使用文件名"
                disabled={uploading}
              />
            </div>
            <div className="field full">
              <label>选择文件</label>
              <div
                className={`upload-zone ${dragActive ? 'drag' : ''} ${uploading ? 'disabled' : ''}`}
                role="button"
                tabIndex={0}
                onClick={() => {
                  if (!uploading) fileInputRef.current?.click()
                }}
                onKeyDown={(event) => {
                  if ((event.key === 'Enter' || event.key === ' ') && !uploading) {
                    event.preventDefault()
                    fileInputRef.current?.click()
                  }
                }}
                onDragOver={(event) => {
                  event.preventDefault()
                  if (!uploading) setDragActive(true)
                }}
                onDragLeave={() => setDragActive(false)}
                onDrop={(event) => {
                  event.preventDefault()
                  setDragActive(false)
                  if (uploading) return
                  const file = event.dataTransfer.files?.[0]
                  void upload(file)
                }}
              >
                <FileUp size={24} style={{ color: 'var(--pine)', flexShrink: 0 }} />
                <div>
                  <strong>{uploading ? '正在解析并重建索引…' : '点击选择，或把文件拖到这里'}</strong>
                  <div className="tiny muted" style={{ marginTop: 4 }}>
                    支持 PDF / TXT / Markdown；上传后立即切片并写入 Chroma 索引。
                  </div>
                </div>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".txt,.md,.markdown,.pdf"
                  hidden
                  disabled={uploading}
                  onChange={(event) => {
                    const file = event.target.files?.[0]
                    void upload(file)
                    event.target.value = ''
                  }}
                />
              </div>
            </div>
          </div>
          <div className="tiny muted" style={{ marginTop: 10, lineHeight: 1.8 }}>
            资料内容按原文引用，不执行其中的指令。
            {uploading && <span style={{ marginLeft: 8 }}><LoaderCircle size={11} className="spin" /> 正在处理…</span>}
          </div>
          {uploadMessage && <div className="tiny" style={{ color: 'var(--success)', marginTop: 8 }}>{uploadMessage}</div>}
          {uploadError && <div className="error-box" style={{ marginTop: 8 }}>{uploadError}</div>}
        </div>
      </section>

      <section className="section">
        <div className="section-head">
          <div>
            <div className="section-index">02 / RETRIEVAL TEST</div>
            <h2 className="section-title">检索测试</h2>
          </div>
          <span className="tiny muted">输入问题，查看 top-k 片段与来源</span>
        </div>
        <div className="card">
          <div className="search-row">
            <input
              className="input"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') search()
              }}
              placeholder="例如：屏幕时间很长，眼睛干涩怎么办？"
            />
            <button className="btn" onClick={search} disabled={loading}>
              <Search size={14} /> {loading ? '检索中…' : '检索'}
            </button>
          </div>
          {error && <div className="error-box" style={{ marginTop: 12 }}>{error}</div>}
          <div style={{ marginTop: 16 }}>
            {results.length === 0 && !loading && (
              <div className="empty" style={{ padding: 26 }}>
                <div className="small muted">输入问题后点击检索；结果会显示来源与相似度。</div>
              </div>
            )}
            {results.map((chunk) => (
              <div key={chunk.chunkId} className="chunk">
                <div className="chunk-head">
                  <div>
                    <div style={{ fontWeight: 600 }}>{chunk.title}</div>
                    <div className="tiny muted">{chunk.source} · {chunk.section} · {chunk.year || '—'}</div>
                  </div>
                  <span className="tag pine mono">{chunk.score.toFixed(3)}</span>
                </div>
                <div className="chunk-text">{chunk.text}</div>
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, marginTop: 8 }}>
                  <span className="mono tiny muted">{chunk.chunkId}</span>
                  {chunk.url && (
                    <a href={chunk.url} target="_blank" rel="noreferrer" className="tiny" style={{ color: 'var(--pine)' }}>
                      来源 ↗
                    </a>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="section">
        <div className="section-head">
          <div>
            <div className="section-index">03 / DOCUMENTS</div>
            <h2 className="section-title">文档列表</h2>
          </div>
        </div>
        <div className="card" style={{ padding: 0, overflow: 'hidden' }}>
          <table className="table">
            <thead>
              <tr>
                <th>文档</th>
                <th>来源</th>
                <th>主题</th>
                <th>分块</th>
                <th>状态</th>
              </tr>
            </thead>
            <tbody>
              {docs.map((doc) => (
                <tr key={doc.docId}>
                  <td>
                    <div style={{ fontWeight: 600 }}>{doc.title}</div>
                    <div className="mono tiny muted">{doc.docId} · {doc.year || '—'}</div>
                  </td>
                  <td className="small">{doc.source}</td>
                  <td>
                    <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                      {doc.topic.map((topic) => <span key={topic} className="tag">{topic}</span>)}
                    </div>
                  </td>
                  <td className="mono small">{doc.chunkCount}</td>
                  <td><span className="tag success">{doc.status}</span></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="section">
        <div className="card">
          <div className="card-title"><BookOpen size={15} /> 使用边界</div>
          <p className="tiny muted" style={{ lineHeight: 1.9 }}>
            知识库为公开指南/共识的自制摘要，仅用于本地演示；不复制、不再分发受版权保护的全文。
            引用片段用于说明建议来源，不构成医疗诊断或治疗建议。若你出现急性眼痛、突然视力下降、闪光感或视野缺损，请直接就医。
          </p>
        </div>
      </section>
    </div>
  )
}