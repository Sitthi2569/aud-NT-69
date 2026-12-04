-- =====================================================================
-- ระบบพัฒนาผลสัมฤทธิ์ NT ออนไลน์ ปีการศึกษา 2569
-- โรงเรียนอนุบาลอุดรธานี  สพป.อุดรธานี เขต 1
-- ผู้พัฒนาเว็บ : นายสิทธิ แก้วรอด
-- ฐานข้อมูล Supabase (PostgreSQL)  —  รันไฟล์นี้ใน SQL Editor ครั้งเดียว (รันซ้ำได้)
-- =====================================================================

create extension if not exists pgcrypto with schema extensions;

-- ---------------------------------------------------------------- TABLES
create table if not exists public.settings (
  key   text primary key,
  value text default '',
  note  text default ''
);

create table if not exists public.students (
  student_id text primary key,
  prefix     text default '',
  first_name text default '',
  last_name  text default '',
  class      text default '',
  room       text default '',
  sex        text default '',
  no         text default ''
);

create table if not exists public.questions (
  id            text primary key default ('Q' || substr(md5(random()::text || clock_timestamp()::text), 1, 10)),
  subject       text default '',
  grade         text default '',
  type          text default 'mc' check (type in ('mc','fill')),
  difficulty    text default 'ปานกลาง',
  tags          text default '',
  question      text default '',
  image         text default '',
  choice1       text default '',
  choice2       text default '',
  choice3       text default '',
  choice4       text default '',
  answer        text default '',
  points        numeric default 1,
  explanation   text default '',
  explain_image text default '',
  status        text default 'active',
  created       timestamptz default now(),
  updated       timestamptz default now()
);
create index if not exists questions_subject_idx on public.questions(subject, grade);

create table if not exists public.quizzes (
  id                text primary key default ('QZ' || substr(md5(random()::text || clock_timestamp()::text), 1, 10)),
  title             text not null,
  subject           text default '',
  grade             text default '',
  description       text default '',
  mode              text default 'random' check (mode in ('random','fixed')),
  question_ids      text default '',
  filter_json       jsonb default '{}'::jsonb,
  time_limit        int default 0,
  show_answer       text default 'full',
  shuffle_questions boolean default true,
  shuffle_choices   boolean default true,
  max_attempts      int default 0,
  max_switches      int default 3,
  allowed_classes   text default '',
  open_at           timestamptz,
  close_at          timestamptz,
  active            boolean default true,
  created           timestamptz default now(),
  updated           timestamptz default now()
);

create table if not exists public.results (
  id             text primary key,
  "timestamp"    timestamptz default now(),
  student_id     text,
  student_name   text default '',
  class          text default '',
  room           text default '',
  quiz_id        text,
  quiz_title     text default '',
  subject        text default '',
  score          numeric default 0,
  total          numeric default 0,
  percent        numeric default 0,
  correct        int default 0,
  num_questions  int default 0,
  duration_sec   int default 0,
  tab_switches   int default 0,
  auto_submitted text default '',
  detail_json    jsonb default '[]'::jsonb
);
create index if not exists results_student_idx on public.results(student_id);
create index if not exists results_quiz_idx on public.results(quiz_id);

create table if not exists public.exam_sessions (
  token      uuid primary key default gen_random_uuid(),
  student_id text not null,
  quiz_id    text not null,
  qids       text[] not null,
  started    timestamptz default now()
);

create table if not exists public.admins (
  user_id uuid primary key references auth.users(id) on delete cascade
);

-- ---------------------------------------------------------------- SECURITY (RLS)
create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.admins where user_id = auth.uid());
$$;

do $$
declare t text;
begin
  foreach t in array array['settings','students','questions','quizzes','results','exam_sessions','admins'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists admin_all on public.%I', t);
    if t <> 'exam_sessions' then
      execute format('create policy admin_all on public.%I for all to authenticated using (public.is_admin()) with check (public.is_admin())', t);
    end if;
  end loop;
end $$;
-- นักเรียน (anon) ไม่มีสิทธิ์อ่านตารางโดยตรง — เข้าถึงผ่านฟังก์ชัน RPC ด้านล่างเท่านั้น

-- ---------------------------------------------------------------- HELPERS
create or replace function public.nt_norm(s text) returns text
language sql immutable as $$
  select lower(regexp_replace(translate(coalesce(s,''), '๐๑๒๓๔๕๖๗๘๙', '0123456789'), '[\s,]', '', 'g'));
$$;

create or replace function public.nt_is_correct(q public.questions, ans text) returns boolean
language plpgsql immutable as $$
begin
  if ans is null or btrim(ans) = '' then return false; end if;
  if q.type = 'fill' then
    return exists (select 1 from unnest(string_to_array(q.answer, '|')) x where public.nt_norm(x) = public.nt_norm(ans));
  end if;
  return btrim(ans) = btrim(q.answer);
end $$;

create or replace function public.nt_quiz_reason(q public.quizzes) returns text
language sql stable as $$
  select case
    when not coalesce(q.active, false) then 'ปิดการสอบ'
    when q.open_at is not null and now() < q.open_at then 'ยังไม่เปิดสอบ'
    when q.close_at is not null and now() > q.close_at then 'หมดเวลาสอบแล้ว'
    else null end;
$$;

create or replace function public.nt_class_allowed(q public.quizzes, st public.students) returns boolean
language sql stable as $$
  select coalesce(btrim(q.allowed_classes), '') = ''
      or exists (select 1 from regexp_split_to_table(q.allowed_classes, '[,\s]+') x
                 where x <> '' and (x = btrim(st.class) or x = btrim(st.class) || '/' || btrim(st.room)));
$$;

create or replace function public.nt_review_mode(q public.quizzes) returns text
language sql stable as $$
  select case
    when coalesce(q.show_answer,'full') in ('full','items') then coalesce(q.show_answer,'full')
    when q.show_answer = 'after_close' and q.close_at is not null and now() > q.close_at then 'full'
    else 'score' end;
$$;

create or replace function public.nt_count_questions(q public.quizzes) returns int
language plpgsql stable as $$
declare f jsonb := coalesce(q.filter_json, '{}'::jsonb); s int;
begin
  if q.mode = 'fixed' then
    return coalesce(array_length(array_remove(string_to_array(q.question_ids, ','), ''), 1), 0);
  end if;
  s := coalesce((f->>'easy')::int,0) + coalesce((f->>'medium')::int,0) + coalesce((f->>'hard')::int,0);
  if s > 0 then return s; end if;
  return coalesce((f->>'total')::int, 0);
end $$;

-- สุ่มข้อสอบจากคลังตามเงื่อนไข
create or replace function public.nt_pick(f jsonb) returns text[]
language plpgsql volatile security definer set search_path = public as $$
declare
  e int := coalesce((f->>'easy')::int,0);
  m int := coalesce((f->>'medium')::int,0);
  h int := coalesce((f->>'hard')::int,0);
  n int := coalesce((f->>'total')::int,0);
  v_tags text[] := coalesce(array(select jsonb_array_elements_text(coalesce(f->'tags','[]'::jsonb))), '{}');
  res text[];
begin
  create temp table if not exists _pool(id text, difficulty text) on commit drop;
  truncate _pool;
  insert into _pool
    select id, difficulty from questions qq
    where coalesce(status,'active') <> 'inactive'
      and (coalesce(f->>'subject','') = '' or qq.subject = f->>'subject')
      and (coalesce(f->>'grade','') = '' or qq.grade = f->>'grade')
      and (cardinality(v_tags) = 0 or exists (
            select 1 from unnest(string_to_array(qq.tags, ',')) t where btrim(t) = any(v_tags)));
  if e + m + h > 0 then
    res := array(select id from (select id from _pool where difficulty = 'ง่าย' order by random() limit e) a)
        || array(select id from (select id from _pool where difficulty = 'ปานกลาง' order by random() limit m) b)
        || array(select id from (select id from _pool where difficulty = 'ยาก' order by random() limit h) c);
  else
    res := array(select id from _pool order by random() limit (case when n > 0 then n else null end));
  end if;
  return res;
end $$;

create or replace function public.nt_student_name(s public.students) returns text
language sql immutable as $$ select coalesce(s.prefix,'') || coalesce(s.first_name,'') || ' ' || coalesce(s.last_name,''); $$;

-- ผลการสอบ + เฉลยรายข้อ ตามการตั้งค่าการแสดงเฉลย
create or replace function public.nt_build_result(r public.results, force_full boolean default false) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  qz quizzes; mode text; items jsonb := '[]'::jsonb;
begin
  select * into qz from quizzes where id = r.quiz_id;
  mode := case when force_full then 'full' when qz.id is null then 'score' else nt_review_mode(qz) end;
  if mode <> 'score' then
    select coalesce(jsonb_agg(
      case when mode = 'full' then jsonb_build_object(
        'no', d.ord, 'id', d.e->>'q', 'correct', (d.e->>'c')::int = 1, 'points', d.e->'p', 'type', coalesce(q.type,'mc'),
        'question', coalesce(q.question, '(ข้อสอบถูกลบแล้ว)'), 'image', coalesce(q.image,''),
        'choices', case when q.type = 'fill' or q.id is null then '[]'::jsonb else (
            select coalesce(jsonb_agg(jsonb_build_object('k', c.k, 't', c.t) order by c.k), '[]'::jsonb)
            from (values (1,q.choice1),(2,q.choice2),(3,q.choice3),(4,q.choice4)) c(k,t) where btrim(coalesce(c.t,'')) <> '') end,
        'studentAnswer', coalesce(d.e->>'a',''),
        'answer', case when q.type = 'fill' then split_part(q.answer,'|',1) else coalesce(q.answer,'') end,
        'explanation', coalesce(q.explanation,''), 'explainImage', coalesce(q.explain_image,''), 'difficulty', coalesce(q.difficulty,''))
      else jsonb_build_object('no', d.ord, 'id', d.e->>'q', 'correct', (d.e->>'c')::int = 1, 'points', d.e->'p', 'type', coalesce(q.type,'mc'))
      end order by d.ord), '[]'::jsonb)
    into items
    from jsonb_array_elements(coalesce(r.detail_json,'[]'::jsonb)) with ordinality d(e, ord)
    left join questions q on q.id = d.e->>'q';
  end if;
  return jsonb_build_object(
    'id', r.id, 'timestamp', r."timestamp", 'studentId', r.student_id, 'studentName', r.student_name,
    'class', r.class, 'room', r.room, 'quizTitle', r.quiz_title, 'subject', r.subject,
    'score', r.score, 'total', r.total, 'percent', r.percent, 'correct', r.correct,
    'numQuestions', r.num_questions, 'duration', r.duration_sec, 'switches', r.tab_switches,
    'auto', r.auto_submitted, 'mode', mode, 'items', items);
end $$;

-- ---------------------------------------------------------------- PUBLIC RPC (นักเรียน)
create or replace function public.get_app_info() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'title',        coalesce((select value from settings where key='APP_TITLE'), 'ระบบพัฒนาผลสัมฤทธิ์ NT ออนไลน์'),
    'year',         coalesce((select value from settings where key='ACADEMIC_YEAR'), '2569'),
    'school',       coalesce((select value from settings where key='SCHOOL_NAME'), 'โรงเรียนอนุบาลอุดรธานี'),
    'area',         coalesce((select value from settings where key='AREA_NAME'), 'สำนักงานเขตพื้นที่การศึกษาประถมศึกษาอุดรธานี เขต 1'),
    'developer',    coalesce((select value from settings where key='DEVELOPER'), 'นายสิทธิ แก้วรอด'),
    'announcement', coalesce((select value from settings where key='ANNOUNCEMENT'), ''),
    'logo',         coalesce((select value from settings where key='LOGO_URL'), ''),
    'version',      '2.0.0-supabase');
$$;

create or replace function public.student_login(p_sid text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  sid text := btrim(translate(coalesce(p_sid,''), '๐๑๒๓๔๕๖๗๘๙', '0123456789'));
  st students; quizzes_j jsonb; hist jsonb;
begin
  if sid = '' then raise exception 'กรุณากรอกเลขประจำตัวนักเรียน'; end if;
  select * into st from students where student_id = sid;
  if not found then raise exception 'ไม่พบเลขประจำตัวนักเรียน % ในระบบ กรุณาติดต่อครูประจำชั้น', sid; end if;

  select coalesce(jsonb_agg(x order by x->>'subject', x->>'title'), '[]'::jsonb) into quizzes_j from (
    select jsonb_build_object(
      'id', q.id, 'title', q.title, 'subject', q.subject, 'grade', q.grade, 'description', q.description,
      'numQuestions', nt_count_questions(q), 'timeLimit', q.time_limit,
      'used', u.used, 'maxAttempts', q.max_attempts,
      'canTake', nt_quiz_reason(q) is null and (q.max_attempts = 0 or u.used < q.max_attempts),
      'reason', coalesce(nt_quiz_reason(q), case when q.max_attempts > 0 and u.used >= q.max_attempts then 'ครบจำนวนครั้งที่สอบได้แล้ว' else '' end),
      'best', coalesce(u.best, -1), 'openAt', q.open_at, 'closeAt', q.close_at) x
    from quizzes q
    cross join lateral (select count(*)::int used, max(percent) best from results r where r.student_id = sid and r.quiz_id = q.id) u
    where q.active and nt_class_allowed(q, st)
  ) s;

  select coalesce(jsonb_agg(jsonb_build_object(
      'id', r.id, 'timestamp', r."timestamp", 'quizTitle', r.quiz_title, 'subject', r.subject,
      'score', r.score, 'total', r.total, 'percent', r.percent, 'correct', r.correct, 'numQuestions', r.num_questions,
      'review', coalesce(nt_review_mode(q), 'score')) order by r."timestamp" desc), '[]'::jsonb)
  into hist
  from results r left join quizzes q on q.id = r.quiz_id
  where r.student_id = sid;

  return jsonb_build_object(
    'student', jsonb_build_object('id', st.student_id, 'name', nt_student_name(st), 'prefix', st.prefix,
               'firstName', st.first_name, 'lastName', st.last_name, 'class', st.class, 'room', st.room),
    'quizzes', quizzes_j, 'history', hist, 'info', get_app_info());
end $$;

create or replace function public.start_quiz(p_sid text, p_quiz text) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  st students; qz quizzes; ids text[]; reason text; used int; tok uuid; qs jsonb;
begin
  select * into st from students where student_id = btrim(p_sid);
  if not found then raise exception 'ไม่พบข้อมูลนักเรียน'; end if;
  select * into qz from quizzes where id = p_quiz;
  if not found then raise exception 'ไม่พบชุดข้อสอบ'; end if;
  reason := nt_quiz_reason(qz);
  if reason is not null then raise exception '%', reason; end if;
  if not nt_class_allowed(qz, st) then raise exception 'ชุดข้อสอบนี้ไม่ได้เปิดให้ชั้นเรียนของนักเรียน'; end if;
  if qz.max_attempts > 0 then
    select count(*) into used from results where student_id = st.student_id and quiz_id = qz.id;
    if used >= qz.max_attempts then raise exception 'นักเรียนสอบครบ % ครั้งแล้ว', qz.max_attempts; end if;
  end if;

  if qz.mode = 'fixed' then
    ids := array(select btrim(x) from unnest(string_to_array(qz.question_ids, ',')) with ordinality t(x, o)
                 where exists (select 1 from questions q where q.id = btrim(t.x)) order by o);
  else
    ids := nt_pick(qz.filter_json);
  end if;
  if coalesce(cardinality(ids),0) = 0 then raise exception 'ชุดข้อสอบนี้ยังไม่มีข้อสอบ กรุณาแจ้งครู'; end if;
  if qz.shuffle_questions then
    ids := array(select x from unnest(ids) x order by random());
  end if;

  insert into exam_sessions(student_id, quiz_id, qids) values (st.student_id, qz.id, ids) returning token into tok;

  select jsonb_agg(jsonb_build_object(
      'id', q.id, 'type', coalesce(q.type,'mc'), 'question', q.question, 'image', coalesce(q.image,''),
      'points', q.points,
      'choices', case when q.type = 'fill' then '[]'::jsonb else (
          select coalesce(jsonb_agg(jsonb_build_object('k', c.k, 't', c.t)
                 order by case when qz.shuffle_choices then random() else c.k end), '[]'::jsonb)
          from (values (1,q.choice1),(2,q.choice2),(3,q.choice3),(4,q.choice4)) c(k,t)
          where btrim(coalesce(c.t,'')) <> '') end)
    order by t.o)
  into qs
  from unnest(ids) with ordinality t(id, o) join questions q on q.id = t.id;

  return jsonb_build_object(
    'token', tok, 'startedAt', floor(extract(epoch from now()) * 1000),
    'quiz', jsonb_build_object('id', qz.id, 'title', qz.title, 'subject', qz.subject,
                               'timeLimit', qz.time_limit, 'maxSwitches', qz.max_switches),
    'questions', qs);
end $$;

create or replace function public.submit_quiz(p_token text, p_answers jsonb, p_meta jsonb default '{}'::jsonb)
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  r results; ses exam_sessions; st students; qz quizzes; q questions;
  qid text; a text; ok boolean; p numeric;
  v_score numeric := 0; v_total numeric := 0; v_correct int := 0;
  detail jsonb := '[]'::jsonb; v_started timestamptz;
begin
  -- ส่งซ้ำ → คืนผลเดิม
  select * into r from results where id = p_token;
  if found then return nt_build_result(r); end if;

  begin
    select * into ses from exam_sessions where token = p_token::uuid for update;
  exception when invalid_text_representation then ses := null;
  end;
  if ses.token is null then
    if coalesce(p_meta->>'sid','') <> '' and coalesce(p_meta->>'quizId','') <> '' and jsonb_typeof(p_meta->'qids') = 'array' then
      ses.student_id := p_meta->>'sid'; ses.quiz_id := p_meta->>'quizId';
      ses.qids := array(select jsonb_array_elements_text(p_meta->'qids'));
      ses.started := now();
    else
      raise exception 'เซสชันการสอบหมดอายุ กรุณาเริ่มสอบใหม่';
    end if;
  end if;
  -- ป้องกันการใช้ meta ปลอม: ข้อสอบต้องมีอยู่จริงและนักเรียนต้องมีอยู่จริง
  select * into st from students where student_id = ses.student_id;
  if not found then raise exception 'ไม่พบข้อมูลนักเรียน'; end if;
  select * into qz from quizzes where id = ses.quiz_id;
  v_started := coalesce(ses.started, now());

  foreach qid in array ses.qids loop
    select * into q from questions where id = qid;
    continue when not found;
    p := coalesce(q.points, 1);
    a := coalesce(p_answers->>qid, '');
    ok := nt_is_correct(q, a);
    v_total := v_total + p;
    if ok then v_score := v_score + p; v_correct := v_correct + 1; end if;
    detail := detail || jsonb_build_array(jsonb_build_object('q', qid, 'a', a, 'c', case when ok then 1 else 0 end, 'p', p));
  end loop;

  insert into results(id, "timestamp", student_id, student_name, class, room, quiz_id, quiz_title, subject,
                      score, total, percent, correct, num_questions, duration_sec, tab_switches, auto_submitted, detail_json)
  values (p_token, now(), st.student_id, nt_student_name(st), st.class, st.room, ses.quiz_id,
          coalesce(qz.title,''), coalesce(qz.subject,''),
          v_score, v_total, case when v_total > 0 then round(v_score / v_total * 100, 2) else 0 end,
          v_correct, jsonb_array_length(detail), extract(epoch from now() - v_started)::int,
          coalesce((p_meta->>'switches')::int, 0), coalesce(p_meta->>'auto', ''), detail)
  on conflict (id) do nothing
  returning * into r;
  if r.id is null then select * into r from results where id = p_token; end if;

  delete from exam_sessions where token::text = p_token;
  delete from exam_sessions where started < now() - interval '2 days';
  return nt_build_result(r);
end $$;

create or replace function public.get_my_result(p_sid text, p_id text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare r results;
begin
  select * into r from results where id = p_id and student_id = btrim(p_sid);
  if not found then raise exception 'ไม่พบผลการสอบ'; end if;
  return nt_build_result(r);
end $$;

-- ---------------------------------------------------------------- ADMIN RPC
create or replace function public.am_i_admin() returns boolean
language sql stable security definer set search_path = public as $$ select public.is_admin(); $$;

create or replace function public.admin_get_result(p_id text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare r results;
begin
  if not is_admin() then raise exception 'SESSION_EXPIRED'; end if;
  select * into r from results where id = p_id;
  if not found then raise exception 'ไม่พบผลการสอบ'; end if;
  return nt_build_result(r, true);
end $$;

-- ---------------------------------------------------------------- GRANTS
grant usage on schema public to anon, authenticated;
grant select, insert, update, delete on public.settings, public.students, public.questions, public.quizzes,
  public.results, public.admins to authenticated;
revoke all on public.settings, public.students, public.questions, public.quizzes, public.results,
  public.exam_sessions, public.admins from anon;
revoke all on public.exam_sessions from authenticated;
revoke all on function public.nt_pick(jsonb) from public, anon, authenticated;
revoke all on function public.nt_build_result(public.results, boolean) from public, anon, authenticated;
grant execute on function public.get_app_info() to anon, authenticated;
grant execute on function public.student_login(text) to anon, authenticated;
grant execute on function public.start_quiz(text, text) to anon, authenticated;
grant execute on function public.submit_quiz(text, jsonb, jsonb) to anon, authenticated;
grant execute on function public.get_my_result(text, text) to anon, authenticated;
grant execute on function public.am_i_admin() to authenticated;
grant execute on function public.admin_get_result(text) to authenticated;

-- ---------------------------------------------------------------- STORAGE (รูปข้อสอบ)
insert into storage.buckets (id, name, public)
values ('nt-images', 'nt-images', true)
on conflict (id) do update set public = true;

drop policy if exists "nt images admin insert" on storage.objects;
drop policy if exists "nt images admin update" on storage.objects;
drop policy if exists "nt images admin delete" on storage.objects;
create policy "nt images admin insert" on storage.objects for insert to authenticated
  with check (bucket_id = 'nt-images' and public.is_admin());
create policy "nt images admin update" on storage.objects for update to authenticated
  using (bucket_id = 'nt-images' and public.is_admin());
create policy "nt images admin delete" on storage.objects for delete to authenticated
  using (bucket_id = 'nt-images' and public.is_admin());

-- ---------------------------------------------------------------- DEFAULT SETTINGS
insert into public.settings(key, value, note) values
  ('APP_TITLE', 'ระบบพัฒนาผลสัมฤทธิ์ NT ออนไลน์', 'ชื่อระบบ'),
  ('ACADEMIC_YEAR', '2569', 'ปีการศึกษา'),
  ('SCHOOL_NAME', 'โรงเรียนอนุบาลอุดรธานี', 'ชื่อโรงเรียน'),
  ('AREA_NAME', 'สำนักงานเขตพื้นที่การศึกษาประถมศึกษาอุดรธานี เขต 1', 'สังกัด'),
  ('DEVELOPER', 'นายสิทธิ แก้วรอด', 'ผู้พัฒนาเว็บ'),
  ('ANNOUNCEMENT', 'ขอให้นักเรียนตั้งใจทำแบบทดสอบ อ่านโจทย์ให้ละเอียด และห้ามสลับหน้าจอระหว่างสอบ', 'ประกาศหน้าแรก'),
  ('LOGO_URL', '', 'URL โลโก้โรงเรียน')
on conflict (key) do nothing;

-- ---------------------------------------------------------------- ADMIN ACCOUNT
-- บัญชีผู้ดูแลระบบ: อีเมล admin@nt-aud69.local  รหัสผ่าน 41010112  (เปลี่ยนรหัสผ่านได้ในหน้า "ตั้งค่า")
do $$
declare uid uuid;
begin
  select id into uid from auth.users where email = 'admin@nt-aud69.local';
  if uid is null then
    uid := gen_random_uuid();
    insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
                            raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
                            confirmation_token, email_change, email_change_token_new, recovery_token)
    values ('00000000-0000-0000-0000-000000000000', uid, 'authenticated', 'authenticated', 'admin@nt-aud69.local',
            extensions.crypt('41010112', extensions.gen_salt('bf')), now(),
            '{"provider":"email","providers":["email"]}', '{"name":"ผู้ดูแลระบบ NT"}', now(), now(), '', '', '', '');
    insert into auth.identities (id, user_id, provider_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
    values (gen_random_uuid(), uid, uid::text,
            jsonb_build_object('sub', uid::text, 'email', 'admin@nt-aud69.local', 'email_verified', true),
            'email', now(), now(), now());
  end if;
  insert into public.admins(user_id) values (uid) on conflict do nothing;
end $$;

-- ---------------------------------------------------------------- ข้อสอบตัวอย่าง (เฉพาะเมื่อคลังข้อสอบยังว่าง)
do $$
begin
  if not exists (select 1 from public.questions) then
    insert into public.questions(id, subject, grade, type, difficulty, tags, question, choice1, choice2, choice3, choice4, answer, points, explanation) values
    ('Q0001','คณิตศาสตร์','ป.3','mc','ง่าย','จำนวนและการดำเนินการ','245 + 378 มีค่าเท่าใด','513','613','623','523','3',1,'บวกหลักหน่วย 5+8 = 13 ทด 1, หลักสิบ 4+7+1 = 12 ทด 1, หลักร้อย 2+3+1 = 6 จึงได้ 623'),
    ('Q0002','คณิตศาสตร์','ป.3','mc','ง่าย','จำนวนและการดำเนินการ,โจทย์ปัญหา','แม่มีเงิน 500 บาท ซื้อผลไม้ 185 บาท แม่เหลือเงินกี่บาท','315','325','415','385','1',1,'500 − 185 = 315 บาท'),
    ('Q0003','คณิตศาสตร์','ป.3','mc','ง่าย','จำนวนและการดำเนินการ','8 × 7 มีค่าเท่าใด','54','56','63','48','2',1,'สูตรคูณแม่ 8 : 8 × 7 = 56'),
    ('Q0004','คณิตศาสตร์','ป.3','mc','ปานกลาง','จำนวนและการดำเนินการ','72 ÷ 9 มีค่าเท่าใด','7','8','9','6','2',1,'เพราะ 9 × 8 = 72 ดังนั้น 72 ÷ 9 = 8'),
    ('Q0005','คณิตศาสตร์','ป.3','mc','ง่าย','การวัด','1 เมตร เท่ากับกี่เซนติเมตร','10','100','1,000','50','2',1,'1 เมตร = 100 เซนติเมตร'),
    ('Q0006','คณิตศาสตร์','ป.3','mc','ปานกลาง','การวัด,เวลา','นาฬิกาบอกเวลา 8 นาฬิกา 30 นาที อีก 45 นาทีจะเป็นเวลาเท่าใด','9 นาฬิกา 5 นาที','9 นาฬิกา 15 นาที','9 นาฬิกา 30 นาที','8 นาฬิกา 75 นาที','2',1,'30 + 45 = 75 นาที = 1 ชั่วโมง 15 นาที จึงเป็น 9 นาฬิกา 15 นาที'),
    ('Q0007','คณิตศาสตร์','ป.3','fill','ง่าย','จำนวนและการดำเนินการ','จำนวนที่อยู่ถัดจาก 4,999 คือจำนวนใด','','','','','5000|5,000',1,'4,999 + 1 = 5,000'),
    ('Q0008','คณิตศาสตร์','ป.3','mc','ปานกลาง','โจทย์ปัญหา','นักเรียนเข้าแถว 4 แถว แถวละ 12 คน มีนักเรียนทั้งหมดกี่คน','16','36','48','52','3',1,'4 × 12 = 48 คน'),
    ('Q0009','คณิตศาสตร์','ป.3','mc','ยาก','การวัด,น้ำหนัก','3 กิโลกรัม 200 กรัม เท่ากับกี่กรัม','3,200','320','32,000','3,020','1',1,'3 กิโลกรัม = 3,000 กรัม รวมกับ 200 กรัม = 3,200 กรัม'),
    ('Q0010','คณิตศาสตร์','ป.3','mc','ยาก','จำนวนและการดำเนินการ','ผลต่างของ 1,000 กับ 456 คือเท่าใด','444','544','554','656','2',1,'1,000 − 456 = 544'),
    ('Q0011','ภาษาไทย','ป.3','mc','ง่าย','หลักภาษา,การเขียนสะกดคำ','ข้อใดเขียนสะกดคำถูกต้อง','อนุญาติ','อนุญาต','อนุญาตร','อนุยาต','2',1,'คำที่ถูกต้องคือ "อนุญาต" ไม่มีสระอิท้าย'),
    ('Q0012','ภาษาไทย','ป.3','mc','ง่าย','หลักภาษา,ตัวการันต์','คำในข้อใดมีตัวการันต์','ธรรมชาติ','จันทร์','สวัสดี','โรงเรียน','2',1,'"จันทร์" มีไม้ทัณฑฆาต (์) กำกับตัว ทร จึงเป็นตัวการันต์'),
    ('Q0013','ภาษาไทย','ป.3','mc','ง่าย','หลักภาษา,ประโยค','ประโยค "แม่ไปตลาดตั้งแต่เช้า" คำใดเป็นประธานของประโยค','แม่','ไป','ตลาด','เช้า','1',1,'ประธานคือผู้กระทำ ในประโยคนี้ผู้กระทำคือ "แม่"'),
    ('Q0014','ภาษาไทย','ป.3','mc','ปานกลาง','หลักภาษา,ชนิดของคำ','คำในข้อใดเป็นคำนาม','วิ่ง','สวย','โต๊ะ','เร็ว','3',1,'"โต๊ะ" เป็นชื่อสิ่งของ จึงเป็นคำนาม'),
    ('Q0015','ภาษาไทย','ป.3','mc','ง่าย','คำศัพท์','คำใดมีความหมายตรงข้ามกับคำว่า "ขยัน"','เกียจคร้าน','ตั้งใจ','อดทน','ประหยัด','1',1,'ขยัน หมายถึง ตั้งใจทำงาน ตรงข้ามกับ เกียจคร้าน'),
    ('Q0016','ภาษาไทย','ป.3','mc','ปานกลาง','สำนวน','สำนวน "น้ำขึ้นให้รีบตัก" มีความหมายตรงกับข้อใด','เมื่อมีโอกาสดีควรรีบทำ','ควรตักน้ำไว้ใช้เสมอ','ทำอะไรต้องรีบร้อน','ไม่ควรประมาท','1',1,'หมายถึง เมื่อมีโอกาสดีหรือจังหวะดีควรรีบทำ'),
    ('Q0017','ภาษาไทย','ป.3','mc','ปานกลาง','หลักภาษา,เครื่องหมาย','ข้อใดใช้เครื่องหมายไม้ยมก (ๆ) ถูกต้อง','เด็ก ๆ วิ่งเล่นในสนาม','นักเรียน ๆ มาโรงเรียน','แม่ซื้อผ้า ๆ ที่ตลาด','ฉันกินข้าว ๆ ทุกวัน','1',1,'ไม้ยมกใช้ซ้ำคำเพื่อแสดงความหมายเป็นพหูพจน์หรือย้ำความ เช่น "เด็ก ๆ"'),
    ('Q0018','ภาษาไทย','ป.3','mc','ง่าย','หลักภาษา,สระ','คำว่า "ใจ" ใช้สระใด','สระไอไม้ม้วน','สระไอไม้มลาย','สระอา','สระอัว','1',1,'"ใจ" เขียนด้วย ใ เรียกว่า สระไอไม้ม้วน'),
    ('Q0019','ภาษาไทย','ป.3','fill','ง่าย','หลักภาษา,พยัญชนะ','พยัญชนะไทยมีทั้งหมดกี่ตัว (ตอบเป็นตัวเลข)','','','','','44|๔๔',1,'พยัญชนะไทยมี 44 ตัว'),
    ('Q0020','ภาษาไทย','ป.3','mc','ยาก','หลักภาษา,วรรณยุกต์','คำว่า "ข้าว" ออกเสียงวรรณยุกต์ใด','เสียงสามัญ','เสียงเอก','เสียงโท','เสียงตรี','3',1,'"ข" เป็นอักษรสูง ใส่ไม้โท ออกเสียงวรรณยุกต์โท');
  end if;
  if not exists (select 1 from public.quizzes) then
    insert into public.quizzes(id, title, subject, grade, description, mode, filter_json, time_limit, show_answer, max_switches, allowed_classes) values
    ('QZ0001', 'แบบฝึก NT ความสามารถด้านคณิตศาสตร์ ป.3 (สุ่ม 10 ข้อ)', 'คณิตศาสตร์', 'ป.3', 'สุ่มข้อสอบใหม่ทุกครั้งที่เข้าสอบ', 'random',
     '{"subject":"คณิตศาสตร์","grade":"ป.3","tags":[],"total":10,"easy":0,"medium":0,"hard":0}', 20, 'full', 3, 'ป.3'),
    ('QZ0002', 'แบบฝึก NT ความสามารถด้านภาษาไทย ป.3 (สุ่ม 10 ข้อ)', 'ภาษาไทย', 'ป.3', 'สุ่มข้อสอบใหม่ทุกครั้งที่เข้าสอบ', 'random',
     '{"subject":"ภาษาไทย","grade":"ป.3","tags":[],"total":10,"easy":0,"medium":0,"hard":0}', 20, 'full', 3, 'ป.3');
  end if;
end $$;
