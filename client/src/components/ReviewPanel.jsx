import { useMemo, useState } from 'react'
import { Check, ClipboardCheck, History, Lock, MessageSquare, RotateCcw, Save, Send, Trash2, Undo2 } from 'lucide-react'
import { SECTION_META, STATUSES, isLocked, selectActiveResume, useResumeStore } from '../store'
import { ConfirmModal } from './AppModal'

export const statusClass = status => `status-${String(status || 'Draft').toLowerCase().replace(/\s+/g, '-')}`
export const StatusBadge = ({ status }) => <span className={`status-pill ${statusClass(status)}`}>{status || 'Draft'}</span>

const when = value => new Date(value).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })

const describeChange = (version, resume) => {
  const parts = []
  const before = version.snapshot.data
  const after = resume.data
  const fields = Object.keys({ ...before.basics, ...after.basics }).filter(key => (before.basics[key] || '') !== (after.basics[key] || '')).length
  if (fields) parts.push(`${fields} profile ${fields === 1 ? 'field' : 'fields'}`)
  for (const key of Object.keys(SECTION_META)) {
    const a = before.sections[key] || []
    const b = after.sections[key] || []
    if (JSON.stringify(a) !== JSON.stringify(b)) parts.push(`${SECTION_META[key].label} ${b.length - a.length === 0 ? 'edited' : b.length - a.length > 0 ? `+${b.length - a.length}` : `${b.length - a.length}`}`)
  }
  if (version.snapshot.design.template !== resume.design.template) parts.push('template')
  return parts.length ? `Differs from now: ${parts.join(', ')}` : 'Same as the current version'
}

export function LockBanner() {
  const resume = useResumeStore(selectActiveResume)
  const setStatus = useResumeStore(s => s.setStatus)
  if (!isLocked(resume)) return null
  return <div className="lock-banner"><Lock size={16} /><p><strong>{resume.status}.</strong> Editing is locked so the reviewed version stays unchanged.</p><button className="button secondary compact" onClick={() => setStatus(resume.id, 'Draft')}><Undo2 size={14} /> Reopen as draft</button></div>
}

const STEPS = ['Draft', 'In review', 'Approved', 'Sent']

export const ReviewPanel = () => {
  const resume = useResumeStore(selectActiveResume)
  const audit = useResumeStore(s => s.audit)
  const setStatus = useResumeStore(s => s.setStatus)
  const saveVersion = useResumeStore(s => s.saveVersion)
  const restoreVersion = useResumeStore(s => s.restoreVersion)
  const addComment = useResumeStore(s => s.addComment)
  const toggleComment = useResumeStore(s => s.toggleComment)
  const removeComment = useResumeStore(s => s.removeComment)
  const [note, setNote] = useState('')
  const [comment, setComment] = useState('')
  const [label, setLabel] = useState('')
  const [restore, setRestore] = useState(null)
  const activity = useMemo(() => audit.filter(item => item.target === resume?.name).slice(0, 8), [audit, resume?.name])
  if (!resume) return null

  const locked = isLocked(resume)
  const comments = resume.comments || []
  const open = comments.filter(item => !item.resolved).length
  const versions = resume.versions || []
  const stepIndex = Math.max(0, STEPS.indexOf(resume.status === 'Changes requested' ? 'In review' : resume.status))
  const go = status => { setStatus(resume.id, status, note); setNote('') }

  return <div className="review-page">
    <header className="review-head"><div><span className="eyebrow">Review & history</span><h1>{resume.name}</h1><p>Move this resume through review, keep a record of every version, and discuss changes with your team.</p></div><StatusBadge status={resume.status} /></header>

    <div className="review-grid">
      <div className="review-main">
        <section className="review-card">
          <div className="review-card-head"><span className="metric-icon indigo"><ClipboardCheck size={18} /></span><div><h2>Approval</h2><p>Reviewed resumes are locked until they are reopened.</p></div></div>
          <ol className="status-steps">{STEPS.map((step, index) => <li key={step} className={index < stepIndex ? 'done' : index === stepIndex ? 'current' : ''}><span>{index < stepIndex ? <Check size={13} /> : index + 1}</span>{step}</li>)}</ol>
          {resume.status === 'Changes requested' && <div className="status-note warn">Changes were requested{resume.statusNote ? `: ${resume.statusNote}` : '.'}</div>}
          {['Draft', 'Changes requested'].includes(resume.status) && <><label className="field full"><span>Message for the reviewer (optional)</span><textarea rows={2} value={note} onChange={e => setNote(e.target.value)} placeholder="What should they look at?" /></label><div className="review-actions"><button className="button primary" onClick={() => go('In review')}><Send size={15} /> Send for review</button></div></>}
          {resume.status === 'In review' && <><label className="field full"><span>Decision note (optional)</span><textarea rows={2} value={note} onChange={e => setNote(e.target.value)} placeholder="Add a short note" /></label><div className="review-actions"><button className="button primary" onClick={() => go('Approved')}><Check size={15} /> Approve</button><button className="button secondary" onClick={() => go('Changes requested')}>Request changes</button></div></>}
          {resume.status === 'Approved' && <div className="review-actions"><button className="button primary" onClick={() => go('Sent')}><Send size={15} /> Mark as sent</button><button className="button secondary" onClick={() => go('Draft')}><Undo2 size={15} /> Reopen as draft</button></div>}
          {resume.status === 'Sent' && <div className="review-actions"><button className="button secondary" onClick={() => go('Draft')}><Undo2 size={15} /> Reopen as draft</button></div>}
          {resume.statusAt && <small className="muted-line">Last status change {when(resume.statusAt)}</small>}
        </section>

        <section className="review-card">
          <div className="review-card-head"><span className="metric-icon amber"><MessageSquare size={18} /></span><div><h2>Comments</h2><p>{comments.length ? `${open} open · ${comments.length - open} resolved` : 'Notes and questions about this resume.'}</p></div></div>
          {comments.length ? <ul className="comment-list">{comments.map(item => <li key={item.id} className={item.resolved ? 'resolved' : ''}><span className="avatar tone-1">{(item.author || 'Y').slice(0, 1).toUpperCase()}</span><div><p><strong>{item.author}</strong><small>{when(item.at)}</small></p><p>{item.text}</p><div className="comment-actions"><button onClick={() => toggleComment(resume.id, item.id)}>{item.resolved ? 'Reopen' : 'Resolve'}</button><button onClick={() => removeComment(resume.id, item.id)}><Trash2 size={12} /> Delete</button></div></div></li>)}</ul> : <div className="empty-inline">No comments yet.</div>}
          <form className="comment-form" onSubmit={e => { e.preventDefault(); addComment(resume.id, comment); setComment('') }}><textarea rows={2} value={comment} onChange={e => setComment(e.target.value)} placeholder="Write a comment" /><button className="button primary compact" disabled={!comment.trim()}>Comment</button></form>
        </section>
      </div>

      <div className="review-side">
        <section className="review-card">
          <div className="review-card-head"><span className="metric-icon green"><History size={18} /></span><div><h2>Version history</h2><p>{versions.length} saved {versions.length === 1 ? 'version' : 'versions'}. A version is saved automatically when the status changes.</p></div></div>
          <form className="version-form" onSubmit={e => { e.preventDefault(); saveVersion(resume.id, label.trim() || 'Saved version'); setLabel('') }}><input value={label} onChange={e => setLabel(e.target.value)} placeholder="Name this version (optional)" /><button className="button secondary compact"><Save size={14} /> Save version</button></form>
          {versions.length ? <ul className="version-list">{versions.map(version => <li key={version.id}><div><strong>{version.label}</strong><small>{when(version.at)} · {version.by}</small><em>{describeChange(version, resume)}</em></div><button className="button secondary compact" disabled={locked} title={locked ? 'Reopen the resume to restore' : 'Restore this version'} onClick={() => setRestore(version)}><RotateCcw size={13} /> Restore</button></li>)}</ul> : <div className="empty-inline">No versions yet. Save one before a big change.</div>}
        </section>
        <section className="review-card">
          <div className="review-card-head"><div><h2>Recent activity</h2><p>Everything that happened to this resume.</p></div></div>
          {activity.length ? <ul className="activity-list">{activity.map(item => <li key={item.id}><span>{item.action}</span><small>{item.actor} · {when(item.at)}</small></li>)}</ul> : <div className="empty-inline">Nothing yet.</div>}
        </section>
      </div>
    </div>
    {restore && <ConfirmModal tone="primary" title="Restore this version?" description={`“${restore.label}” from ${when(restore.at)} will replace the current content. The current content is saved first, so you can undo this.`} confirmLabel="Restore version" onClose={() => setRestore(null)} onConfirm={() => { restoreVersion(resume.id, restore.id); setRestore(null) }} />}
  </div>
}

export { STATUSES }
