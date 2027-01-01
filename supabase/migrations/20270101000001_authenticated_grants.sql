-- Hosted projects may not grant new public tables to API roles by default.
-- RLS still determines which rows each signed-in user can access.
grant usage on schema public to authenticated;

grant select on public.profiles, public.workspaces, public.workspace_members,
  public.workspace_invites, public.collections, public.items,
  public.environments, public.item_revisions, public.comments to authenticated;

grant insert on public.workspace_invites, public.collections, public.items,
  public.environments, public.comments to authenticated;

grant update on public.profiles, public.workspaces, public.workspace_members,
  public.collections, public.items, public.environments to authenticated;

grant delete on public.workspaces, public.workspace_members,
  public.workspace_invites, public.collections, public.items,
  public.environments, public.comments to authenticated;

grant execute on function public.role_rank(public.workspace_role),
  public.has_role(uuid, public.workspace_role), public.create_workspace(text),
  public.accept_pending_invites() to authenticated;
