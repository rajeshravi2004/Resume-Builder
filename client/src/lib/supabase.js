import { createClient } from '@supabase/supabase-js'

const url = import.meta.env.VITE_SUPABASE_URL
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY

export const isSupabaseConfigured = Boolean(url && anonKey)
export const supabase = isSupabaseConfigured
  ? createClient(url, anonKey, { auth: { persistSession: true, autoRefreshToken: true } })
  : null

export const loadCloudWorkspace = async userId => {
  if (!supabase || !userId) return null
  const { data, error } = await supabase.from('workspaces').select('data, updated_at').eq('user_id', userId).maybeSingle()
  if (error) throw error
  return data
}

export const saveCloudWorkspace = async (userId, workspace) => {
  if (!supabase || !userId) return
  const { error } = await supabase.from('workspaces').upsert({ user_id: userId, data: workspace, updated_at: new Date().toISOString() })
  if (error) throw error
}

export const getAdminStatus = async () => {
  if (!supabase) return false
  const { data, error } = await supabase.rpc('is_admin')
  if (error) return false
  return Boolean(data)
}

// ── Teams (needs supabase/drafts/20261223_teams_roles.sql applied) ───────────
const MISSING = ['42P01', 'PGRST205', 'PGRST202', '42883']
const fail = error => { if (error) throw error }

export const teamsAvailable = async () => {
  if (!supabase) return false
  const { error } = await supabase.from('orgs').select('id').limit(1)
  return !(error && (MISSING.includes(error.code) || /does not exist|schema cache/i.test(error.message || '')))
}

export const teams = {
  async list() {
    const { data, error } = await supabase.from('org_members').select('role, orgs(id, name)')
    fail(error)
    return (data || []).filter(row => row.orgs).map(row => ({ id: row.orgs.id, name: row.orgs.name, role: row.role }))
  },
  async create(name) { const { data, error } = await supabase.rpc('create_org', { p_name: name }); fail(error); return data },
  async members(orgId) { const { data, error } = await supabase.from('org_members').select('user_id, email, role, created_at').eq('org_id', orgId).order('created_at'); fail(error); return data || [] },
  async setRole(orgId, userId, role) { const { error } = await supabase.from('org_members').update({ role }).eq('org_id', orgId).eq('user_id', userId); fail(error) },
  async removeMember(orgId, userId) { const { error } = await supabase.from('org_members').delete().eq('org_id', orgId).eq('user_id', userId); fail(error) },
  async invites(orgId) { const { data, error } = await supabase.from('org_invites').select('id, email, role, expires_at, accepted_at').eq('org_id', orgId).is('accepted_at', null).order('created_at', { ascending: false }); fail(error); return data || [] },
  async invite(orgId, email, role) { const { data, error } = await supabase.rpc('create_invite', { target_org: orgId, p_email: email, p_role: role }); fail(error); return data },
  async cancelInvite(id) { const { error } = await supabase.from('org_invites').delete().eq('id', id); fail(error) },
  async accept(token) { const { data, error } = await supabase.rpc('accept_invite', { p_token: token }); fail(error); return data },
  async links(orgId) { const { data, error } = await supabase.from('share_links').select('id, resume_id, expires_at, revoked_at, created_at, snapshot').eq('org_id', orgId).order('created_at', { ascending: false }); fail(error); return data || [] },
  async createLink(orgId, resume, days) { const { data, error } = await supabase.rpc('create_share_link', { target_org: orgId, p_resume_id: resume.id, p_snapshot: resume, p_days: days }); fail(error); return data },
  async revokeLink(id) { const { error } = await supabase.rpc('revoke_share_link', { p_id: id }); fail(error) },
  async audit(orgId) { const { data, error } = await supabase.from('audit_log').select('id, actor_email, action, target, created_at').eq('org_id', orgId).order('created_at', { ascending: false }).limit(200); fail(error); return data || [] },
  async pull(orgId) { const { data, error } = await supabase.from('org_workspaces').select('data, version, updated_at').eq('org_id', orgId).single(); fail(error); return data },
  async push(orgId, workspace, expected) { const { data, error } = await supabase.rpc('save_org_workspace', { target_org: orgId, p_data: workspace, expected_version: expected }); fail(error); return data },
  async log(orgId, action, target) { await supabase.rpc('log_event', { target_org: orgId, p_action: action, p_target: target || null }) },
}

export const getSharedResume = async token => {
  if (!supabase) return null
  const { data, error } = await supabase.rpc('get_shared_resume', { p_token: token })
  fail(error)
  return data
}
