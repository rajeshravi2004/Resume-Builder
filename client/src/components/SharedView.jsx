import { useEffect, useState } from 'react'
import { useParams } from 'react-router-dom'
import { getSharedResume } from '../lib/supabase'
import { ResumeCanvas } from './ResumeCanvas'

export function SharedView() {
  const { token } = useParams()
  const [state, setState] = useState({ loading: true, resume: null, error: '' })
  useEffect(() => {
    getSharedResume(token).then(resume => setState({ loading: false, resume, error: '' })).catch(() => setState({ loading: false, resume: null, error: 'This link could not be opened right now.' }))
  }, [token])
  if (state.loading) return <div className="app-loader"><p>Opening resume…</p></div>
  if (!state.resume) return <div className="shared-page"><div className="review-card"><h2>This link is no longer available</h2><p className="muted-line">{state.error || 'It may have expired or been revoked. Ask the person who sent it for a new link.'}</p></div></div>
  return <div className="shared-page"><header><strong>{state.resume.name}</strong><span>Shared read-only</span></header><div className="shared-sheet"><ResumeCanvas resume={state.resume} scale={0.9} /></div></div>
}
