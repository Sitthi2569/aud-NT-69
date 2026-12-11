-- =====================================================================
-- 002: บัญชีครูประจำชั้น + การให้สิทธิ์ (รันต่อจาก setup.sql — รันซ้ำได้)
-- ระบบพัฒนาผลสัมฤทธิ์ NT ออนไลน์ ปีการศึกษา 2569 · ผู้พัฒนาเว็บ : นายสิทธิ แก้วรอด
-- ครูประจำชั้นเห็นเฉพาะนักเรียน/ผลสอบของห้องตนเอง และรีเซ็ตคะแนนห้องตนเองได้
-- ครูที่ได้สิทธิ์ "จัดการคลังข้อสอบ" แก้ไขคลังข้อสอบ/ชุดข้อสอบได้
-- =====================================================================

create table if not exists public.teachers (
  user_id         uuid primary key references auth.users(id) on delete cascade,
  username        text unique not null,
  full_name       text default '',
  class           text default '',
  rooms           text default '',
  can_manage_bank boolean default false,
  created         timestamptz default now()
);
alter table public.teachers enable row level security;

-- ---------------------------------------------------------------- สิทธิ์
create or replace function public.is_staff() returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_admin() or exists (select 1 from public.teachers where user_id = auth.uid());
$$;

create or replace function public.can_manage_bank() returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_admin() or exists (select 1 from public.teachers where user_id = auth.uid() and can_manage_bank);
$$;

create or replace function public.can_see_room(p_class text, p_room text) returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_admin() or exists (
    select 1 from public.teachers t
    where t.user_id = auth.uid()
      and (coalesce(btrim(t.class), '') = '' or btrim(t.class) = btrim(coalesce(p_class, '')))
      and btrim(coalesce(p_room, '')) in (select btrim(x) from unnest(string_to_array(t.rooms, ',')) x where btrim(x) <> ''));
$$;

-- ---------------------------------------------------------------- RLS เพิ่มเติมสำหรับครู
drop policy if exists teacher_select on public.students;
drop policy if exists teacher_insert on public.students;
drop policy if exists teacher_update on public.students;
drop policy if exists teacher_delete on public.students;
create policy teacher_select on public.students for select to authenticated using (public.can_see_room(class, room));
create policy teacher_insert on public.students for insert to authenticated with check (public.can_see_room(class, room));
create policy teacher_update on public.students for update to authenticated using (public.can_see_room(class, room)) with check (public.can_see_room(class, room));
create policy teacher_delete on public.students for delete to authenticated using (public.can_see_room(class, room));

drop policy if exists teacher_select on public.results;
drop policy if exists teacher_delete on public.results;
create policy teacher_select on public.results for select to authenticated using (public.can_see_room(class, room));
create policy teacher_delete on public.results for delete to authenticated using (public.can_see_room(class, room));

drop policy if exists staff_select on public.questions;
drop policy if exists bank_write on public.questions;
create policy staff_select on public.questions for select to authenticated using (public.is_staff());
create policy bank_write on public.questions for all to authenticated using (public.can_manage_bank()) with check (public.can_manage_bank());

drop policy if exists staff_select on public.quizzes;
drop policy if exists bank_write on public.quizzes;
create policy staff_select on public.quizzes for select to authenticated using (public.is_staff());
create policy bank_write on public.quizzes for all to authenticated using (public.can_manage_bank()) with check (public.can_manage_bank());

drop policy if exists staff_select on public.settings;
create policy staff_select on public.settings for select to authenticated using (public.is_staff());

drop policy if exists admin_all on public.teachers;
drop policy if exists own_select on public.teachers;
create policy admin_all on public.teachers for all to authenticated using (public.is_admin()) with check (public.is_admin());
create policy own_select on public.teachers for select to authenticated using (user_id = auth.uid());

grant select, insert, update, delete on public.teachers to authenticated;
revoke all on public.teachers from anon;

-- รูปภาพ: ผู้ดูแล และครูที่มีสิทธิ์จัดการคลังข้อสอบ
drop policy if exists "nt images admin insert" on storage.objects;
drop policy if exists "nt images admin update" on storage.objects;
drop policy if exists "nt images admin delete" on storage.objects;
create policy "nt images admin insert" on storage.objects for insert to authenticated
  with check (bucket_id = 'nt-images' and public.can_manage_bank());
create policy "nt images admin update" on storage.objects for update to authenticated
  using (bucket_id = 'nt-images' and public.can_manage_bank());
create policy "nt images admin delete" on storage.objects for delete to authenticated
  using (bucket_id = 'nt-images' and public.can_manage_bank());

-- ---------------------------------------------------------------- RPC
create or replace function public.my_role() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare t teachers;
begin
  if is_admin() then
    return jsonb_build_object('role', 'admin', 'name', 'ผู้ดูแลระบบ', 'class', '', 'rooms', '[]'::jsonb, 'canBank', true);
  end if;
  select * into t from teachers where user_id = auth.uid();
  if not found then return null; end if;
  return jsonb_build_object('role', 'teacher', 'name', coalesce(nullif(t.full_name, ''), t.username), 'username', t.username,
    'class', t.class, 'canBank', t.can_manage_bank,
    'rooms', coalesce((select jsonb_agg(btrim(x)) from unnest(string_to_array(t.rooms, ',')) x where btrim(x) <> ''), '[]'::jsonb));
end $$;

create or replace function public.admin_get_result(p_id text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare r results;
begin
  select * into r from results where id = p_id;
  if not found then raise exception 'ไม่พบผลการสอบ'; end if;
  if not can_see_room(r.class, r.room) then raise exception 'SESSION_EXPIRED'; end if;
  return nt_build_result(r, true);
end $$;

create or replace function public.admin_list_teachers() returns jsonb
language plpgsql stable security definer set search_path = public, auth as $$
begin
  if not public.is_admin() then raise exception 'SESSION_EXPIRED'; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'user_id', t.user_id, 'username', t.username, 'full_name', t.full_name, 'class', t.class, 'rooms', t.rooms,
      'can_manage_bank', t.can_manage_bank, 'created', t.created, 'last_sign_in_at', u.last_sign_in_at)
      order by t.class, t.rooms, t.username)
    from public.teachers t join auth.users u on u.id = t.user_id), '[]'::jsonb);
end $$;

create or replace function public.admin_save_teacher(
  p_user_id uuid, p_username text, p_password text, p_full_name text, p_class text, p_rooms text, p_can_bank boolean)
returns uuid
language plpgsql volatile security definer set search_path = public, auth as $$
declare
  uid uuid := p_user_id;
  uname text := lower(btrim(coalesce(p_username, '')));
  mail text;
  rooms_clean text := array_to_string(array(
      select distinct btrim(x) from unnest(string_to_array(coalesce(p_rooms, ''), ',')) x where btrim(x) <> '' order by 1), ',');
begin
  if not public.is_admin() then raise exception 'SESSION_EXPIRED'; end if;
  if rooms_clean = '' then raise exception 'กรุณาระบุห้องที่รับผิดชอบอย่างน้อย 1 ห้อง'; end if;
  if uid is null then
    if uname !~ '^[a-z0-9._-]{3,30}$' then
      raise exception 'ชื่อผู้ใช้ต้องเป็นภาษาอังกฤษตัวเล็ก/ตัวเลข 3-30 ตัวอักษร (a-z 0-9 . _ -)';
    end if;
    if uname = 'admin' then raise exception 'ใช้ชื่อผู้ใช้ admin ไม่ได้'; end if;
    if length(coalesce(p_password, '')) < 6 then raise exception 'รหัสผ่านต้องยาวอย่างน้อย 6 ตัวอักษร'; end if;
    mail := uname || '@nt-aud69.local';
    if exists (select 1 from auth.users where email = mail) or exists (select 1 from public.teachers where username = uname) then
      raise exception 'ชื่อผู้ใช้ % มีอยู่แล้ว', uname;
    end if;
    uid := gen_random_uuid();
    insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
                            raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
                            confirmation_token, email_change, email_change_token_new, recovery_token)
    values ('00000000-0000-0000-0000-000000000000', uid, 'authenticated', 'authenticated', mail,
            extensions.crypt(p_password, extensions.gen_salt('bf')), now(),
            '{"provider":"email","providers":["email"]}', jsonb_build_object('name', p_full_name), now(), now(), '', '', '', '');
    insert into auth.identities (id, user_id, provider_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
    values (gen_random_uuid(), uid, uid::text,
            jsonb_build_object('sub', uid::text, 'email', mail, 'email_verified', true), 'email', now(), now(), now());
    insert into public.teachers(user_id, username, full_name, class, rooms, can_manage_bank)
    values (uid, uname, coalesce(p_full_name, ''), coalesce(btrim(p_class), ''), rooms_clean, coalesce(p_can_bank, false));
  else
    if exists (select 1 from public.admins where user_id = uid) then raise exception 'แก้ไขบัญชีผู้ดูแลระบบที่นี่ไม่ได้'; end if;
    update public.teachers set full_name = coalesce(p_full_name, ''), class = coalesce(btrim(p_class), ''),
           rooms = rooms_clean, can_manage_bank = coalesce(p_can_bank, false)
    where user_id = uid;
    if not found then raise exception 'ไม่พบบัญชีครู'; end if;
    if coalesce(p_password, '') <> '' then
      if length(p_password) < 6 then raise exception 'รหัสผ่านต้องยาวอย่างน้อย 6 ตัวอักษร'; end if;
      update auth.users set encrypted_password = extensions.crypt(p_password, extensions.gen_salt('bf')), updated_at = now()
      where id = uid;
    end if;
  end if;
  return uid;
end $$;

create or replace function public.admin_delete_teacher(p_user_id uuid) returns boolean
language plpgsql volatile security definer set search_path = public, auth as $$
begin
  if not public.is_admin() then raise exception 'SESSION_EXPIRED'; end if;
  if exists (select 1 from public.admins where user_id = p_user_id) then raise exception 'ลบบัญชีผู้ดูแลระบบไม่ได้'; end if;
  if not exists (select 1 from public.teachers where user_id = p_user_id) then raise exception 'ไม่พบบัญชีครู'; end if;
  delete from auth.users where id = p_user_id;
  return true;
end $$;

revoke all on function public.admin_list_teachers() from public, anon;
revoke all on function public.admin_save_teacher(uuid, text, text, text, text, text, boolean) from public, anon;
revoke all on function public.admin_delete_teacher(uuid) from public, anon;
revoke all on function public.my_role() from public, anon;
grant execute on function public.my_role() to authenticated;
grant execute on function public.admin_list_teachers() to authenticated;
grant execute on function public.admin_save_teacher(uuid, text, text, text, text, text, boolean) to authenticated;
grant execute on function public.admin_delete_teacher(uuid) to authenticated;
grant execute on function public.is_staff() to authenticated;
grant execute on function public.can_manage_bank() to authenticated;
grant execute on function public.can_see_room(text, text) to authenticated;
