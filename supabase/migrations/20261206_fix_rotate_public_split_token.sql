-- FamiCash: fix rotate_public_split_token search_path for pgcrypto in Supabase (extensions schema)
create extension if not exists pgcrypto with schema extensions;

create or replace function public.rotate_public_split_token(p_group_id uuid)
returns text
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_token text;
begin
  if not (public.is_group_admin(p_group_id) or public.is_super_admin()) then
    raise exception 'Apenas o administrador do grupo pode gerar ou renovar o link público de rateio.';
  end if;

  v_token := encode(extensions.gen_random_bytes(16), 'hex');

  update public.family_groups
  set public_split_token = v_token
  where id = p_group_id
    and space_kind = 'group';

  return v_token;
end;
$$;

revoke all on function public.rotate_public_split_token(uuid) from public;
grant execute on function public.rotate_public_split_token(uuid) to authenticated;
