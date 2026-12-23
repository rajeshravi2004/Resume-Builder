import { useMemo, useState } from 'react'
import { BarChart3, Download, FileText, ShieldCheck, Tag } from 'lucide-react'
import { STATUSES, useResumeStore } from '../store'
import { analyzeResume } from '../lib/ats'
import { StatusBadge } from './ReviewPanel'

const when = value => new Date(value).toLocaleString(undefined, { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })

export const InsightsPage = () => {
  const resumes = useResumeStore(s => s.resumes)
  const profiles = useResumeStore(s => s.profiles)
  const audit = useResumeStore(s => s.audit)
  const [filter, setFilter] = useState('')

  const scores = useMemo(() => resumes.map(resume => ({ resume, score: analyzeResume(resume).overall })), [resumes])
  const average = scores.length ? Math.round(scores.reduce((sum, item) => sum + item.score, 0) / scores.length) : 0
  const byStatus = STATUSES.map(status => ({ status, count: resumes.filter(item => (item.status || 'Draft') === status).length }))
  const maxCount = Math.max(1, ...byStatus.map(item => item.count))
  const tags = useMemo(() => { const map = new Map(); resumes.forEach(item => (item.tags || []).forEach(tag => map.set(tag, (map.get(tag) || 0) + 1))); return [...map.entries()].sort((a, b) => b[1] - a[1]) }, [resumes])
  const needsWork = [...scores].sort((a, b) => a.score - b.score).slice(0, 4)
  const rows = audit.filter(item => `${item.action} ${item.target} ${item.actor}`.toLowerCase().includes(filter.toLowerCase()))

  const exportCsv = () => {
    const escape = value => `"${String(value ?? '').replace(/"/g, '""')}"`
    const csv = ['When,Who,Action,Target', ...audit.map(item => [item.at, item.actor, item.action, item.target].map(escape).join(','))].join('\n')
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }))
    const anchor = document.createElement('a'); anchor.href = url; anchor.download = 'resume-studio-activity.csv'; anchor.click(); URL.revokeObjectURL(url)
  }

  return <div className="insights-page">
    <header className="review-head"><div><span className="eyebrow">Insights & activity</span><h1>How your workspace is doing</h1><p>Quality, progress and a record of every important action.</p></div></header>
    <section className="metric-strip four">
      <div><span className="metric-icon amber"><FileText size={18} /></span><p><strong>{resumes.length}</strong><small>Resumes</small></p></div>
      <div><span className="metric-icon green"><BarChart3 size={18} /></span><p><strong>{average}</strong><small>Average ATS score</small></p></div>
      <div><span className="metric-icon indigo"><ShieldCheck size={18} /></span><p><strong>{resumes.filter(item => item.status === 'In review').length}</strong><small>In review</small></p></div>
      <div><span className="metric-icon green"><ShieldCheck size={18} /></span><p><strong>{resumes.filter(item => ['Approved', 'Sent'].includes(item.status)).length}</strong><small>Approved or sent</small></p></div>
    </section>

    <div className="insight-grid">
      <section className="review-card"><div className="review-card-head"><div><h2>Resumes by status</h2><p>Where everything is right now.</p></div></div>{byStatus.map(item => <div className="bar-row" key={item.status}><StatusBadge status={item.status} /><i><b style={{ width: `${(item.count / maxCount) * 100}%` }} /></i><span>{item.count}</span></div>)}</section>
      <section className="review-card"><div className="review-card-head"><div><h2>Lowest ATS scores</h2><p>Open these first to improve them.</p></div></div>{needsWork.length ? <ul className="activity-list">{needsWork.map(({ resume, score }) => <li key={resume.id}><span>{resume.name}</span><small>{profiles.find(p => p.id === resume.profileId)?.name} · ATS {score}</small></li>)}</ul> : <div className="empty-inline">No resumes yet.</div>}</section>
      <section className="review-card"><div className="review-card-head"><span className="metric-icon amber"><Tag size={18} /></span><div><h2>Tags</h2><p>How your resumes are organised.</p></div></div>{tags.length ? <div className="tag-cloud">{tags.map(([tag, count]) => <span className="tag-chip" key={tag}>{tag} · {count}</span>)}</div> : <div className="empty-inline">Add tags from the library to group resumes.</div>}</section>
    </div>

    <section className="review-card activity-card">
      <div className="review-card-head"><div><h2>Activity log</h2><p>{audit.length} recorded {audit.length === 1 ? 'action' : 'actions'}. The most recent 500 are kept.</p></div><div className="library-tools"><input className="log-filter" value={filter} onChange={e => setFilter(e.target.value)} placeholder="Filter activity" aria-label="Filter activity" /><button className="button secondary compact" onClick={exportCsv} disabled={!audit.length}><Download size={14} /> Export CSV</button></div></div>
      {rows.length ? <div className="log-table"><table><thead><tr><th>When</th><th>Who</th><th>Action</th><th>Resume</th></tr></thead><tbody>{rows.slice(0, 100).map(item => <tr key={item.id}><td>{when(item.at)}</td><td>{item.actor}</td><td>{item.action}</td><td>{item.target}</td></tr>)}</tbody></table></div> : <div className="empty-inline">{audit.length ? 'No activity matches your filter.' : 'Actions like creating, approving and exporting will appear here.'}</div>}
    </section>
  </div>
}
