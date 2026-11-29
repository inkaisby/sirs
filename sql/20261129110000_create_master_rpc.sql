-- ==============================================================================
-- Function: get_master_users_list (Non-sensitive user fields for Admin Master View)
-- ==============================================================================
create or replace function public.get_master_users_list()
returns table (
  id uuid,
  username text,
  role text,
  created_at timestamptz,
  updated_at timestamptz
)
language sql
security definer
set search_path = public
as $$
  select id, username, role, created_at, updated_at
  from public.app_users
  order by created_at desc;
$$;

grant execute on function public.get_master_users_list() to anon, authenticated, service_role;
