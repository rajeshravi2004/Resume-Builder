import { useCallback, useEffect, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { Copy, Link2, RefreshCw, ShieldCheck, Trash2, UserPlus, Users } from 'lucide-react'
import { isSupabaseConfigured, teams, teamsAvailable } from '../lib/supabase'
import { selectActiveResume, useResumeStore } from '../store'
import { ConfirmModal, NoticeModal } from './AppModal'

export const ROLES = [
  { id: 'owner', label: 'Owner', note: 'Everything, including deleting the team' },
  { id: 'admin', label: 'Admin', note: 'Manage people, roles, links and the activity log' },
  { id: 'editor', label: 'Editor', note: 'Edit resumes and create share links' },
  { id: 'reviewer', label: 'Reviewer', note: 'Comment and change review status only' },
  { id: 'viewer', label: 'Viewer', note: 'Read only' },
]
const MANAGE = ['owner', 'admin']
const EDIT = ['owner', 'admin', 'editor']
const when = value => value ? new Date(value).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' }) : '—'
const copyText = text => navigator.clipboard?.writeText(text)

export function InviteAccept() {
  const { token } = useParams()
  const navigate = useNavigate()
  const [error, setError] = useState('')
  useEffect(() => {
    teams.accept(token).then(() => navigate('/team', { replace: true })).catch(err => setError(err.message || 'This invite could not be accepted.'))
  }, [token, navigate])
  return <div className="review-page"><div className="review-card">{error ? <><h2>Invite not accepted</h2><p className="muted-line">{error} Ask the person who invited you to send a new link, and make sure you are signed in with the email they invited.</p></> : <p className="muted-line">Joining the team…</p>}</div></div>
}

export function TeamPage() {
  const resume = useResumeStore(selectActiveResume)
  const replaceWorkspace = useResumeStore(s => s.replaceWorkspace)
  const [available, setAvailable] = useState(undefined)
  const [orgs, setOrgs] = useState([])
  const [orgId, setOrgId] = useState('')
  const [data, setData] = useState({ members: [], invites: [], links: [], audit: [] })
  const [newName, setNewName] = useState('')
  const [invite, setInvite] = useState({ email: '', role: 'editor' })
  const [days, setDays] = useState('14')
  const [shown, setShown] = useState(null)
  const [confirm, setConfirm] = useState(null)
  const [notice, setNotice] = useState(null)
  const [busy, setBusy] = useState(false)

  const org = orgs.find(item => item.id === orgId)
  const role = org?.role
  const canManage = MANAGE.includes(role)
  const canEdit = EDIT.includes(role)

  const run = useCallback(async (task, fallback = 'Something went wrong.') => {
    setBusy(true)
    try { return await task() } catch (error) { setNotice({ title: 'That did not work', description: error?.message === 'conflict' ? 'Someone else saved the team workspace first. Load it, then try again.' : (error?.message || fallback) }) } finally { setBusy(false) }
  }, [])

  const refreshOrgs = useCallback(async preferred => {
    const list = await teams.list()
    setOrgs(list)
    setOrgId(current => preferred || (list.some(item => item.id === current) ? current : list[0]?.id || ''))
  }, [])

  useEffect(() => {
    if (!isSupabaseConfigured) { setAvailable(false); return }
    teamsAvailable().then(async ok => { setAvailable(ok); if (ok) await refreshOrgs().catch(() => {}) })
  }, [refreshOrgs])

  const refreshOrg = useCallback(async () => {
    if (!orgId) return
    const mine = orgs.find(item => item.id === orgId)?.role
    const admin = MANAGE.includes(mine)
    const [members, invites, links, audit] = await Promise.all([
      teams.members(orgId), admin ? teams.invites(orgId) : [], EDIT.includes(mine) ? teams.links(orgId) : [], admin ? teams.audit(orgId) : [],
    ])
    setData({ members, invites, links, audit })
  }, [orgId, orgs])
  useEffect(() => { refreshOrg().catch(() => {}) }, [refreshOrg])

  if (available === undefined) return <div className="review-page"><p className="muted-line">Checking team access…</p></div>

  if (!available) return <div className="review-page">
    <header className="review-head"><div><span className="eyebrow">Team</span><h1>Teams</h1><p>Invite people to a shared workspace, give each a role, and share read-only resume links.</p></div></header>
    <div className="review-card"><div className="review-card-head"><span className="metric-icon indigo"><Users size={18} /></span><div><h2>{isSupabaseConfigured ? 'Teams are not switched on yet' : 'Teams need a cloud account'}</h2><p>{isSupabaseConfigured ? 'The database needs the teams update before this page can work. An admin applies supabase/drafts/20261223_teams_roles.sql after reviewing it.' : 'This copy runs locally without Supabase. Add the Supabase keys and sign in to use teams.'}</p></div></div></div>
  </div>

  const createOrg = event => {
    event.preventDefault()
    if (!newName.trim()) return
    run(async () => { const id = await teams.create(newName.trim()); setNewName(''); await refreshOrgs(id) })
  }
  const sendInvite = event => {
    event.preventDefault()
    run(async () => {
      const token = await teams.invite(orgId, invite.email, invite.role)
      setShown({ email: invite.email, url: `${location.origin}/invite/${token}` })
      setInvite({ email: '', role: 'editor' })
      await refreshOrg()
    })
  }
  const makeLink = () => run(async () => {
    const token = await teams.createLink(orgId, resume, days === 'never' ? null : Number(days))
    setShown({ email: resume.name, url: `${location.origin}/shared/${token}` })
    await refreshOrg()
  })
  const push = () => run(async () => {
    const state = useResumeStore.getState()
    let version = 0
    try { version = (await teams.pull(orgId)).version } catch { /* new team has no row yet */ }
    await teams.push(orgId, { profiles: state.profiles, resumes: state.resumes, activeProfileId: state.activeProfileId, activeResumeId: state.activeResumeId, audit: state.audit }, version)
    await teams.log(orgId, 'Saved the workspace to the team', `${state.resumes.length} resumes`)
    setNotice({ title: 'Saved to the team', description: 'Everyone in the team can now load this workspace.' })
    await refreshOrg()
  })
  const pull = () => run(async () => {
    const remote = await teams.pull(orgId)
    replaceWorkspace(remote.data || {})
    await teams.log(orgId, 'Loaded the team workspace')
    setNotice({ title: 'Team workspace loaded', description: 'Your workspace now matches the team copy.' })
  })

  return <div className="review-page">
    <header className="review-head">
      <div><span className="eyebrow">Team</span><h1>{org ? org.name : 'Teams'}</h1><p>Invite people, set what each can do, share read-only links and keep a record of changes.</p></div>
      {org && <span className="status-pill status-sent">Your role: {ROLES.find(item => item.id === role)?.label}</span>}
    </header>

    <div className="review-grid">
      <div className="review-main">
        <section className="review-card">
          <div className="review-card-head"><span className="metric-icon indigo"><Users size={18} /></span><div><h2>Your teams</h2><p>Pick a team, or start a new one.</p></div></div>
          {orgs.length > 0 && <div className="team-tabs">{orgs.map(item => <button key={item.id} className={item.id === orgId ? 'active' : ''} onClick={() => setOrgId(item.id)}>{item.name}</button>)}</div>}
          <form className="version-form" onSubmit={createOrg}><input value={newName} onChange={e => setNewName(e.target.value)} placeholder="Team name" aria-label="Team name" maxLength={80} /><button className="button secondary compact" disabled={busy || !newName.trim()}>Create team</button></form>
          {orgs.length === 0 && <p className="empty-inline">You are not in a team yet. Create one, or open an invite link someone sent you.</p>}
        </section>

        {org && <section className="review-card">
          <div className="review-card-head"><span className="metric-icon green"><ShieldCheck size={18} /></span><div><h2>Members</h2><p>{data.members.length} {data.members.length === 1 ? 'person' : 'people'} in this team.</p></div></div>
          <ul className="member-list">{data.members.map(member => <li key={member.user_id}>
            <div><strong>{member.email || 'Member'}</strong><small>Joined {when(member.created_at)}</small></div>
            {canManage && member.role !== 'owner' ? <select className="library-select" value={member.role} aria-label={`Role for ${member.email}`} onChange={e => run(async () => { await teams.setRole(orgId, member.user_id, e.target.value); await refreshOrg() })}>{ROLES.filter(item => item.id !== 'owner').map(item => <option key={item.id} value={item.id}>{item.label}</option>)}</select> : <span className="status-pill">{ROLES.find(item => item.id === member.role)?.label}</span>}
            {canManage && member.role !== 'owner' && <button className="icon-button" aria-label={`Remove ${member.email}`} onClick={() => setConfirm({ title: `Remove ${member.email || 'this member'}?`, description: 'They lose access to the team workspace straight away.', label: 'Remove', action: () => run(async () => { await teams.removeMember(orgId, member.user_id); await refreshOrg() }) })}><Trash2 size={16} /></button>}
          </li>)}</ul>
          <details className="role-help"><summary>What each role can do</summary><ul>{ROLES.map(item => <li key={item.id}><strong>{item.label}</strong> {item.note}</li>)}</ul></details>
        </section>}

        {org && canManage && <section className="review-card">
          <div className="review-card-head"><span className="metric-icon amber"><UserPlus size={18} /></span><div><h2>Invite someone</h2><p>They sign in with the invited email and open the link. It works for 7 days.</p></div></div>
          <form className="invite-form" onSubmit={sendInvite}><input type="email" required value={invite.email} onChange={e => setInvite({ ...invite, email: e.target.value })} placeholder="name@company.com" aria-label="Email to invite" /><select className="library-select" value={invite.role} onChange={e => setInvite({ ...invite, role: e.target.value })} aria-label="Role">{ROLES.filter(item => item.id !== 'owner').map(item => <option key={item.id} value={item.id}>{item.label}</option>)}</select><button className="button primary compact" disabled={busy}>Create invite link</button></form>
          {data.invites.length > 0 && <ul className="member-list">{data.invites.map(item => <li key={item.id}><div><strong>{item.email}</strong><small>{ROLES.find(r => r.id === item.role)?.label} · expires {when(item.expires_at)}</small></div><button className="button secondary compact" onClick={() => run(async () => { await teams.cancelInvite(item.id); await refreshOrg() })}>Cancel</button></li>)}</ul>}
        </section>}
      </div>

      <div className="review-side">
        {shown && <section className="review-card link-ready"><div className="review-card-head"><span className="metric-icon green"><Link2 size={18} /></span><div><h2>Link ready</h2><p>Copy it now. For safety it is shown only once. ({shown.email})</p></div></div><input readOnly value={shown.url} onFocus={e => e.target.select()} aria-label="Link" /><div className="review-actions"><button className="button primary compact" onClick={() => { copyText(shown.url); setNotice({ title: 'Copied', description: 'The link is on your clipboard.' }) }}><Copy size={15} /> Copy link</button><button className="button secondary compact" onClick={() => setShown(null)}>Done</button></div></section>}

        {org && <section className="review-card">
          <div className="review-card-head"><span className="metric-icon indigo"><RefreshCw size={18} /></span><div><h2>Team workspace</h2><p>Share your people and resumes with the team, or load theirs.</p></div></div>
          <div className="review-actions">
            <button className="button primary compact" disabled={busy || !canEdit} onClick={() => setConfirm({ title: 'Replace the team copy?', description: 'This saves your current workspace over the team workspace. If someone else saved first, nothing is overwritten and you will be asked to load theirs.', label: 'Save to team', tone: 'primary', action: push })}>Save my workspace to team</button>
            <button className="button secondary compact" disabled={busy} onClick={() => setConfirm({ title: 'Load the team workspace?', description: 'Your current workspace on this device is replaced by the team copy. Save to team first if you want to keep your changes.', label: 'Load team workspace', action: pull })}>Load team workspace</button>
          </div>
          {!canEdit && <span className="muted-line">Your role can load the team workspace but not save to it.</span>}
        </section>}

        {org && canEdit && <section className="review-card">
          <div className="review-card-head"><span className="metric-icon green"><Link2 size={18} /></span><div><h2>Share a resume</h2><p>Read-only link to a frozen copy of “{resume?.name || 'your resume'}”. Later edits are not shown.</p></div></div>
          <div className="invite-form"><select className="library-select" value={days} onChange={e => setDays(e.target.value)} aria-label="Link lifetime"><option value="7">Expires in 7 days</option><option value="14">Expires in 14 days</option><option value="30">Expires in 30 days</option><option value="never">Never expires</option></select><button className="button primary compact" disabled={busy || !resume} onClick={makeLink}>Create link</button></div>
          {data.links.length > 0 && <ul className="member-list">{data.links.map(link => <li key={link.id}><div><strong>{link.snapshot?.name || 'Resume'}</strong><small>{link.revoked_at ? 'Revoked' : link.expires_at && new Date(link.expires_at) < new Date() ? 'Expired' : link.expires_at ? `Expires ${when(link.expires_at)}` : 'No expiry'}</small></div>{!link.revoked_at && <button className="button secondary compact" onClick={() => setConfirm({ title: 'Revoke this link?', description: 'Anyone who has it will no longer be able to open the resume.', label: 'Revoke link', action: () => run(async () => { await teams.revokeLink(link.id); await refreshOrg() }) })}>Revoke</button>}</li>)}</ul>}
        </section>}

        {org && canManage && <section className="review-card">
          <div className="review-card-head"><div><h2>Team activity</h2><p>Recorded on the server, so it cannot be edited.</p></div></div>
          {data.audit.length === 0 ? <p className="empty-inline">Nothing recorded yet.</p> : <ul className="activity-list">{data.audit.slice(0, 30).map(row => <li key={row.id}><span>{row.action}{row.target ? ` · ${row.target}` : ''}</span><small>{row.actor_email || 'System'} · {when(row.created_at)}</small></li>)}</ul>}
        </section>}
      </div>
    </div>
    {confirm && <ConfirmModal title={confirm.title} description={confirm.description} confirmLabel={confirm.label} tone={confirm.tone} onClose={() => setConfirm(null)} onConfirm={() => { const action = confirm.action; setConfirm(null); action() }} />}
    {notice && <NoticeModal title={notice.title} description={notice.description} onClose={() => setNotice(null)} />}
  </div>
}
