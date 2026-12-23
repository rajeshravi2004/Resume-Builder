-- Supabase grants EXECUTE on new public functions to anon by default. Only the share-link reader should be public.
revoke execute on function public.org_role_of(uuid) from anon;
revoke execute on function public.org_can(uuid, public.org_role[]) from anon;
revoke execute on function public.log_event(uuid, text, text) from anon;
revoke execute on function public.create_org(text) from anon;
revoke execute on function public.save_org_workspace(uuid, jsonb, integer) from anon;
revoke execute on function public.create_invite(uuid, text, public.org_role) from anon;
revoke execute on function public.accept_invite(text) from anon;
revoke execute on function public.create_share_link(uuid, text, jsonb, integer) from anon;
revoke execute on function public.revoke_share_link(uuid) from anon;
revoke execute on function public.strip_review_fields(jsonb) from anon;
