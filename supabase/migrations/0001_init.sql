-- OpenHR — initial schema
-- Single-tenant: one Supabase project per company.

create extension if not exists pg_cron with schema pg_catalog;

-- ---------------------------------------------------------------------------
-- Enums
-- ---------------------------------------------------------------------------
create type app_role as enum ('employee', 'manager', 'hr', 'admin');
create type approval_status as enum ('pending', 'approved', 'rejected', 'cancelled');
create type advance_status as enum ('pending', 'approved', 'rejected', 'disbursed', 'repaid', 'cancelled');
create type doc_category as enum ('tax_return', 'certificate', 'release_letter', 'experience_letter', 'payslip', 'contract', 'id_document', 'policy', 'other');
create type doc_visibility as enum ('private', 'company');
create type doc_request_direction as enum ('employee_to_hr', 'hr_to_employee');
create type doc_request_status as enum ('open', 'fulfilled', 'rejected', 'cancelled');

-- ---------------------------------------------------------------------------
-- Company settings (single row)
-- ---------------------------------------------------------------------------
create table settings (
  id int primary key default 1 check (id = 1),
  company_name text not null default 'My Company',
  timezone text not null default 'UTC',
  work_start_time time not null default '09:00',
  work_end_time time not null default '18:00',
  late_grace_minutes int not null default 15,
  work_days int[] not null default '{1,2,3,4,5}', -- ISO dow: 1=Mon … 7=Sun
  screenshot_interval_minutes int not null default 10, -- 0 disables screenshots
  track_websites boolean not null default true,
  idle_threshold_seconds int not null default 300,
  updated_at timestamptz not null default now()
);
insert into settings default values;

-- ---------------------------------------------------------------------------
-- Profiles
-- ---------------------------------------------------------------------------
create table profiles (
  id uuid primary key references auth.users on delete cascade,
  email text not null,
  full_name text not null default '',
  role app_role not null default 'employee',
  job_title text,
  department text,
  manager_id uuid references profiles on delete set null,
  joined_on date,
  work_start_time time, -- overrides settings.work_start_time when set
  phone text,
  is_active boolean not null default true,
  tracking_consent_at timestamptz, -- set when employee accepts monitoring policy in the agent
  created_at timestamptz not null default now()
);

-- First user to sign up becomes admin; everyone else is an employee.
create or replace function handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into profiles (id, email, full_name, role)
  values (
    new.id,
    new.email,
    coalesce(new.raw_user_meta_data->>'full_name', split_part(new.email, '@', 1)),
    case when exists (select 1 from profiles) then 'employee'::app_role else 'admin'::app_role end
  );
  return new;
end $$;

create trigger on_auth_user_created after insert on auth.users
  for each row execute function handle_new_user();

-- Role helpers (security definer so RLS policies can call them without recursion)
create or replace function my_role() returns app_role
language sql stable security definer set search_path = public as $$
  select role from profiles where id = auth.uid()
$$;

create or replace function is_hr() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select role in ('hr', 'admin') from profiles where id = auth.uid()), false)
$$;

create or replace function is_manager_of(emp uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from profiles where id = emp and manager_id = auth.uid())
$$;

-- Can the current user see this employee's records?
create or replace function can_view_employee(emp uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select emp = auth.uid() or is_hr() or is_manager_of(emp)
$$;

-- Storage helper: first path segment is an employee uuid (safe against non-uuid paths)
create or replace function can_view_employee_path(folder text) returns boolean
language plpgsql stable security definer set search_path = public as $$
begin
  return can_view_employee(folder::uuid);
exception when invalid_text_representation then
  return false;
end $$;

-- Non-HR users may edit their own name/phone etc. but not role, manager or status.
create or replace function profile_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if not is_hr() and (new.role is distinct from old.role or new.manager_id is distinct from old.manager_id
     or new.is_active is distinct from old.is_active or new.work_start_time is distinct from old.work_start_time) then
    raise exception 'Only HR can change role, manager, status or schedule';
  end if;
  return new;
end $$;

create or replace function company_now() returns timestamp
language sql stable as $$
  select now() at time zone (select timezone from settings where id = 1)
$$;

-- ---------------------------------------------------------------------------
-- Notifications
-- ---------------------------------------------------------------------------
create table notifications (
  id bigint generated always as identity primary key,
  user_id uuid not null references profiles on delete cascade,
  kind text not null,
  title text not null,
  body text,
  link text,
  dedupe_key text, -- prevents duplicate notifications (e.g. one late alert per day)
  read_at timestamptz,
  created_at timestamptz not null default now(),
  unique (user_id, dedupe_key)
);
create index on notifications (user_id, created_at desc);

create or replace function notify(p_user uuid, p_kind text, p_title text, p_body text, p_link text, p_key text default null)
returns void language sql security definer set search_path = public as $$
  insert into notifications (user_id, kind, title, body, link, dedupe_key)
  values (p_user, p_kind, p_title, p_body, p_link, p_key)
  on conflict (user_id, dedupe_key) do nothing
$$;

-- Notify the employee's manager plus all HR/admin users.
create or replace function notify_approvers(p_emp uuid, p_kind text, p_title text, p_body text, p_link text, p_key text default null)
returns void language plpgsql security definer set search_path = public as $$
declare r record;
begin
  for r in
    select id from profiles
    where is_active and id <> p_emp
      and (role in ('hr', 'admin') or id = (select manager_id from profiles where id = p_emp))
  loop
    perform notify(r.id, p_kind, p_title, p_body, p_link, p_key);
  end loop;
end $$;

-- ---------------------------------------------------------------------------
-- Holidays
-- ---------------------------------------------------------------------------
create table holidays (
  day date primary key,
  name text not null
);

-- ---------------------------------------------------------------------------
-- Attendance & time tracking
-- ---------------------------------------------------------------------------
create table attendance (
  id bigint generated always as identity primary key,
  employee_id uuid not null references profiles on delete cascade,
  work_date date not null,
  check_in timestamptz,
  check_out timestamptz,
  source text not null default 'web', -- web | agent | manual
  late_minutes int not null default 0,
  note text,
  unique (employee_id, work_date)
);

create table work_sessions (
  id uuid primary key default gen_random_uuid(),
  employee_id uuid not null references profiles on delete cascade,
  started_at timestamptz not null default now(),
  last_heartbeat_at timestamptz not null default now(),
  ended_at timestamptz,
  active_seconds int not null default 0,
  idle_seconds int not null default 0,
  device_name text,
  os text,
  agent_version text
);
create index on work_sessions (employee_id, started_at desc);

create table activity_samples (
  id bigint generated always as identity primary key,
  session_id uuid not null references work_sessions on delete cascade,
  employee_id uuid not null references profiles on delete cascade,
  started_at timestamptz not null,
  duration_seconds int not null,
  app_name text,
  window_title text,
  url text,
  domain text,
  is_idle boolean not null default false
);
create index on activity_samples (employee_id, started_at desc);

create table screenshots (
  id bigint generated always as identity primary key,
  session_id uuid not null references work_sessions on delete cascade,
  employee_id uuid not null references profiles on delete cascade,
  captured_at timestamptz not null default now(),
  storage_path text not null,
  activity_percent int
);
create index on screenshots (employee_id, captured_at desc);

-- Expected start for an employee (personal override or company default)
create or replace function expected_start(emp uuid) returns time
language sql stable security definer set search_path = public as $$
  select coalesce(p.work_start_time, s.work_start_time)
  from profiles p, settings s where p.id = emp and s.id = 1
$$;

-- Clock in (idempotent for the day). Used by web button and desktop agent.
create or replace function clock_in(p_source text default 'web') returns attendance
language plpgsql security definer set search_path = public as $$
declare
  local_now timestamp := company_now();
  s settings;
  late int;
  rec attendance;
begin
  select * into s from settings where id = 1;
  late := greatest(0, floor(extract(epoch from (local_now::time - expected_start(auth.uid()))) / 60)::int);
  if late <= s.late_grace_minutes then late := 0; end if;

  insert into attendance (employee_id, work_date, check_in, source, late_minutes)
  values (auth.uid(), local_now::date, now(), p_source, late)
  on conflict (employee_id, work_date) do update set check_out = null -- re-open the day if clocking back in
  returning * into rec;

  if rec.late_minutes > 0 and rec.check_in > now() - interval '1 minute' then
    perform notify(auth.uid(), 'late', 'You clocked in late',
      format('Checked in %s minutes after your start time.', rec.late_minutes), '/time', 'late-' || rec.work_date);
    perform notify_approvers(auth.uid(), 'late',
      format('%s arrived late', (select full_name from profiles where id = auth.uid())),
      format('%s minutes late on %s.', rec.late_minutes, rec.work_date), '/time?employee=' || auth.uid(),
      'late-' || auth.uid() || '-' || rec.work_date);
  end if;
  return rec;
end $$;

create or replace function clock_out() returns attendance
language sql security definer set search_path = public as $$
  update attendance set check_out = now()
  where employee_id = auth.uid() and work_date = company_now()::date
  returning *
$$;

-- Runs from pg_cron: alert employees (and their approvers) who haven't checked in
-- by start time + grace, skipping weekends, holidays and approved leave.
create or replace function check_late_arrivals() returns int
language plpgsql security definer set search_path = public as $$
declare
  s settings;
  local_now timestamp := company_now();
  today date := local_now::date;
  r record;
  n int := 0;
begin
  select * into s from settings where id = 1;
  if not (extract(isodow from today)::int = any (s.work_days)) then return 0; end if;
  if exists (select 1 from holidays where day = today) then return 0; end if;

  for r in
    select p.id, p.full_name, expected_start(p.id) as start_at
    from profiles p
    where p.is_active
      and local_now::time > expected_start(p.id) + make_interval(mins => s.late_grace_minutes)
      and not exists (select 1 from attendance a where a.employee_id = p.id and a.work_date = today and a.check_in is not null)
      and not exists (select 1 from leave_requests l where l.employee_id = p.id and l.status = 'approved'
                      and today between l.start_date and l.end_date)
  loop
    perform notify(r.id, 'late', 'You haven''t checked in yet',
      format('Your day started at %s. Please clock in or apply for leave.', to_char(r.start_at, 'HH24:MI')),
      '/', 'missing-' || today);
    perform notify_approvers(r.id, 'late', format('%s has not checked in', r.full_name),
      format('Expected at %s on %s.', to_char(r.start_at, 'HH24:MI'), today), '/time?employee=' || r.id,
      'missing-' || r.id || '-' || today);
    n := n + 1;
  end loop;
  return n;
end $$;

-- ---------------------------------------------------------------------------
-- Leave
-- ---------------------------------------------------------------------------
create table leave_types (
  id serial primary key,
  name text not null unique,
  default_days numeric(5,1) not null default 0, -- yearly allowance
  is_paid boolean not null default true,
  requires_document boolean not null default false,
  is_active boolean not null default true
);
insert into leave_types (name, default_days, is_paid, requires_document) values
  ('Annual', 14, true, false),
  ('Sick', 7, true, true),
  ('Casual', 7, true, false),
  ('Unpaid', 0, false, false);

create table leave_allocations (
  employee_id uuid not null references profiles on delete cascade,
  leave_type_id int not null references leave_types on delete cascade,
  year int not null,
  days numeric(5,1) not null,
  primary key (employee_id, leave_type_id, year)
);

create table leave_requests (
  id bigint generated always as identity primary key,
  employee_id uuid not null references profiles on delete cascade,
  leave_type_id int not null references leave_types,
  start_date date not null,
  end_date date not null,
  half_day boolean not null default false,
  days numeric(5,1) not null default 0,
  reason text,
  attachment_path text,
  status approval_status not null default 'pending',
  decided_by uuid references profiles,
  decided_at timestamptz,
  decision_note text,
  created_at timestamptz not null default now(),
  check (end_date >= start_date)
);
create index on leave_requests (employee_id, start_date desc);

-- Working days between two dates, excluding non-work days and holidays
create or replace function working_days(d1 date, d2 date) returns numeric
language sql stable as $$
  select count(*)::numeric from generate_series(d1, d2, interval '1 day') g(d)
  where extract(isodow from g.d)::int = any ((select work_days from settings where id = 1)::int[])
    and not exists (select 1 from holidays h where h.day = g.d::date)
$$;

create or replace function leave_before_write() returns trigger
language plpgsql as $$
begin
  new.days := case when new.half_day then 0.5 else working_days(new.start_date, new.end_date) end;
  if tg_op = 'UPDATE' and new.status is distinct from old.status and new.status in ('approved', 'rejected') then
    new.decided_by := auth.uid();
    new.decided_at := now();
  end if;
  return new;
end $$;
create trigger leave_before_write before insert or update on leave_requests
  for each row execute function leave_before_write();

create or replace function leave_after_write() returns trigger
language plpgsql security definer set search_path = public as $$
declare who text := (select full_name from profiles where id = new.employee_id);
begin
  if tg_op = 'INSERT' then
    perform notify_approvers(new.employee_id, 'leave', format('%s requested leave', who),
      format('%s → %s (%s days)', new.start_date, new.end_date, new.days), '/leave');
  elsif new.status is distinct from old.status and new.status in ('approved', 'rejected') then
    perform notify(new.employee_id, 'leave', format('Leave %s', new.status),
      format('%s → %s. %s', new.start_date, new.end_date, coalesce(new.decision_note, '')), '/leave');
  end if;
  return new;
end $$;
create trigger leave_after_write after insert or update on leave_requests
  for each row execute function leave_after_write();

-- Team calendar: who is out on a day (names + type only, no reasons) — visible to everyone.
create or replace function who_is_out(d date) returns table (employee_id uuid, full_name text, leave_type text, end_date date)
language sql stable security definer set search_path = public as $$
  select r.employee_id, p.full_name, t.name, r.end_date
  from leave_requests r join profiles p on p.id = r.employee_id join leave_types t on t.id = r.leave_type_id
  where r.status = 'approved' and d between r.start_date and r.end_date
  order by p.full_name
$$;

-- Balance per employee/type/year. Falls back to leave_types.default_days if no allocation row.
create or replace view leave_balances with (security_invoker = true) as
select
  p.id as employee_id,
  t.id as leave_type_id,
  t.name as leave_type,
  y.year,
  coalesce(a.days, t.default_days) as allocated,
  coalesce((select sum(r.days) from leave_requests r
            where r.employee_id = p.id and r.leave_type_id = t.id and r.status = 'approved'
              and extract(year from r.start_date)::int = y.year), 0) as used,
  coalesce((select sum(r.days) from leave_requests r
            where r.employee_id = p.id and r.leave_type_id = t.id and r.status = 'pending'
              and extract(year from r.start_date)::int = y.year), 0) as pending
from profiles p
cross join leave_types t
cross join (select extract(year from company_now())::int as year) y
left join leave_allocations a on a.employee_id = p.id and a.leave_type_id = t.id and a.year = y.year
where t.is_active;

-- ---------------------------------------------------------------------------
-- Salary advances / loans
-- ---------------------------------------------------------------------------
create table salary_advances (
  id bigint generated always as identity primary key,
  employee_id uuid not null references profiles on delete cascade,
  amount numeric(12,2) not null check (amount > 0),
  currency text not null default 'USD',
  installments int not null default 1 check (installments between 1 and 60),
  monthly_deduction numeric(12,2) generated always as (round(amount / installments, 2)) stored,
  reason text,
  status advance_status not null default 'pending',
  decided_by uuid references profiles,
  decided_at timestamptz,
  decision_note text,
  disbursed_on date,
  created_at timestamptz not null default now()
);

create table advance_repayments (
  id bigint generated always as identity primary key,
  advance_id bigint not null references salary_advances on delete cascade,
  amount numeric(12,2) not null check (amount > 0),
  paid_on date not null default current_date,
  note text,
  recorded_by uuid references profiles default auth.uid()
);

create or replace view advance_summary with (security_invoker = true) as
select a.*,
  coalesce((select sum(r.amount) from advance_repayments r where r.advance_id = a.id), 0) as repaid,
  a.amount - coalesce((select sum(r.amount) from advance_repayments r where r.advance_id = a.id), 0) as outstanding
from salary_advances a;

create or replace function advance_after_write() returns trigger
language plpgsql security definer set search_path = public as $$
declare who text := (select full_name from profiles where id = new.employee_id);
begin
  if tg_op = 'INSERT' then
    perform notify_approvers(new.employee_id, 'advance', format('%s requested a salary advance', who),
      format('%s %s over %s month(s)', new.currency, new.amount, new.installments), '/advances');
  elsif new.status is distinct from old.status then
    perform notify(new.employee_id, 'advance', format('Salary advance %s', new.status),
      coalesce(new.decision_note, ''), '/advances');
  end if;
  return new;
end $$;
create trigger advance_after_write after insert or update on salary_advances
  for each row execute function advance_after_write();

-- Mark repaid automatically
create or replace function repayment_after_insert() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  update salary_advances a set status = 'repaid'
  where a.id = new.advance_id
    and (select sum(amount) from advance_repayments where advance_id = a.id) >= a.amount;
  return new;
end $$;
create trigger repayment_after_insert after insert on advance_repayments
  for each row execute function repayment_after_insert();

-- ---------------------------------------------------------------------------
-- Documents & document requests
-- ---------------------------------------------------------------------------
create table documents (
  id bigint generated always as identity primary key,
  owner_id uuid references profiles on delete cascade, -- employee the document belongs to (null for company docs)
  uploaded_by uuid not null references profiles default auth.uid(),
  category doc_category not null default 'other',
  title text not null,
  storage_path text not null,
  mime_type text,
  size_bytes bigint,
  visibility doc_visibility not null default 'private',
  request_id bigint,
  created_at timestamptz not null default now()
);
create index on documents (owner_id, created_at desc);

create table document_requests (
  id bigint generated always as identity primary key,
  direction doc_request_direction not null,
  employee_id uuid not null references profiles on delete cascade, -- the employee concerned
  requested_by uuid not null references profiles default auth.uid(),
  category doc_category not null default 'other',
  title text not null,
  details text,
  due_date date,
  status doc_request_status not null default 'open',
  fulfilled_document_id bigint references documents on delete set null,
  response_note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table documents add constraint documents_request_fk
  foreign key (request_id) references document_requests on delete set null;

create or replace function doc_request_after_write() returns trigger
language plpgsql security definer set search_path = public as $$
declare who text := (select full_name from profiles where id = new.employee_id);
begin
  if tg_op = 'INSERT' then
    if new.direction = 'employee_to_hr' then
      perform notify_approvers(new.employee_id, 'doc_request', format('%s requested a document', who), new.title, '/requests');
    else
      perform notify(new.employee_id, 'doc_request', 'HR needs a document from you', new.title, '/requests');
    end if;
  elsif new.status is distinct from old.status then
    if new.direction = 'employee_to_hr' then
      perform notify(new.employee_id, 'doc_request', format('Document request %s', new.status), new.title, '/requests');
    else
      perform notify(new.requested_by, 'doc_request', format('%s %s a document request', who, new.status), new.title, '/requests');
    end if;
  end if;
  return new;
end $$;
create trigger doc_request_after_write after insert or update on document_requests
  for each row execute function doc_request_after_write();

-- When a document is uploaded against a request, mark it fulfilled.
create or replace function document_after_insert() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.request_id is not null then
    update document_requests set status = 'fulfilled', fulfilled_document_id = new.id, updated_at = now()
    where id = new.request_id and status = 'open';
  end if;
  if new.owner_id is not null and new.owner_id <> new.uploaded_by then
    perform notify(new.owner_id, 'document', 'New document shared with you', new.title, '/documents');
  end if;
  return new;
end $$;
create trigger document_after_insert after insert on documents
  for each row execute function document_after_insert();

-- ---------------------------------------------------------------------------
-- Bank details
-- ---------------------------------------------------------------------------
create table bank_accounts (
  id bigint generated always as identity primary key,
  employee_id uuid not null references profiles on delete cascade,
  bank_name text not null,
  account_holder text not null,
  account_number text not null,
  iban text,
  swift_code text,
  branch text,
  is_primary boolean not null default true,
  verified_by uuid references profiles,
  verified_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Any change by the employee resets verification and alerts HR
create or replace function bank_before_write() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  new.updated_at := now();
  if not is_hr() then
    new.verified_by := null;
    new.verified_at := null;
    perform notify_approvers(new.employee_id, 'bank', 'Bank details changed',
      format('%s updated bank details — please verify.', (select full_name from profiles where id = new.employee_id)), '/bank');
  end if;
  return new;
end $$;
create trigger bank_before_write before insert or update on bank_accounts
  for each row execute function bank_before_write();

-- ---------------------------------------------------------------------------
-- Forms (lunch orders, surveys, IT requests, …)
-- ---------------------------------------------------------------------------
create table forms (
  id bigint generated always as identity primary key,
  title text not null,
  description text,
  -- [{ "name": "meal", "label": "Meal", "type": "select|text|textarea|number|checkbox|date", "options": [...], "required": true }]
  fields jsonb not null default '[]',
  daily boolean not null default false, -- one response per person per day (e.g. lunch) vs one response total
  cutoff_time time, -- daily forms close at this local time
  is_active boolean not null default true,
  created_by uuid references profiles default auth.uid(),
  created_at timestamptz not null default now()
);

create table form_responses (
  id bigint generated always as identity primary key,
  form_id bigint not null references forms on delete cascade,
  employee_id uuid not null references profiles on delete cascade default auth.uid(),
  response_date date not null default (now() at time zone 'UTC')::date,
  answers jsonb not null default '{}',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (form_id, employee_id, response_date)
);

create or replace function form_response_before_write() returns trigger
language plpgsql security definer set search_path = public as $$
declare f forms;
begin
  select * into f from forms where id = new.form_id;
  if not f.is_active then raise exception 'This form is closed'; end if;
  new.response_date := case when f.daily then company_now()::date else '2000-01-01'::date end;
  if f.daily and f.cutoff_time is not null and company_now()::time > f.cutoff_time then
    raise exception 'Responses for today closed at %', to_char(f.cutoff_time, 'HH24:MI');
  end if;
  new.updated_at := now();
  return new;
end $$;
create trigger form_response_before_write before insert or update on form_responses
  for each row execute function form_response_before_write();

insert into forms (title, description, daily, cutoff_time, fields, created_by) values (
  'Daily Lunch Order', 'Order before 11:00. Leave a note for allergies.', true, '11:00',
  '[{"name":"meal","label":"Meal","type":"select","options":["Chicken","Beef","Vegetarian","Vegan","No lunch today"],"required":true},
    {"name":"note","label":"Note","type":"text","required":false}]', null);

-- ---------------------------------------------------------------------------
-- Row Level Security
-- ---------------------------------------------------------------------------
alter table settings enable row level security;
alter table profiles enable row level security;
alter table notifications enable row level security;
alter table holidays enable row level security;
alter table attendance enable row level security;
alter table work_sessions enable row level security;
alter table activity_samples enable row level security;
alter table screenshots enable row level security;
alter table leave_types enable row level security;
alter table leave_allocations enable row level security;
alter table leave_requests enable row level security;
alter table salary_advances enable row level security;
alter table advance_repayments enable row level security;
alter table documents enable row level security;
alter table document_requests enable row level security;
alter table bank_accounts enable row level security;
alter table forms enable row level security;
alter table form_responses enable row level security;

-- settings / holidays / leave types / forms: everyone reads, HR writes
create policy "read" on settings for select to authenticated using (true);
create policy "hr write" on settings for update to authenticated using (is_hr());
create policy "read" on holidays for select to authenticated using (true);
create policy "hr write" on holidays for all to authenticated using (is_hr()) with check (is_hr());
create policy "read" on leave_types for select to authenticated using (true);
create policy "hr write" on leave_types for all to authenticated using (is_hr()) with check (is_hr());
create policy "read" on forms for select to authenticated using (is_active or is_hr());
create policy "hr write" on forms for all to authenticated using (is_hr()) with check (is_hr());

-- profiles: everyone sees the directory; users edit their own basic info; HR edits all
create policy "read" on profiles for select to authenticated using (true);
create policy "self update" on profiles for update to authenticated using (id = auth.uid())
  with check (id = auth.uid());
create trigger profile_guard before update on profiles
  for each row execute function profile_guard(); -- blocks self-promotion
create policy "hr update" on profiles for update to authenticated using (is_hr());

-- notifications: own only
create policy "own" on notifications for select to authenticated using (user_id = auth.uid());
create policy "own update" on notifications for update to authenticated using (user_id = auth.uid());

-- attendance (writes go through clock_in/clock_out RPCs; HR can correct)
create policy "view" on attendance for select to authenticated using (can_view_employee(employee_id));
create policy "hr write" on attendance for all to authenticated using (is_hr()) with check (is_hr());

-- tracking data: employee inserts own; manager/HR read
create policy "view" on work_sessions for select to authenticated using (can_view_employee(employee_id));
create policy "insert own" on work_sessions for insert to authenticated with check (employee_id = auth.uid());
create policy "update own" on work_sessions for update to authenticated using (employee_id = auth.uid());
create policy "view" on activity_samples for select to authenticated using (can_view_employee(employee_id));
create policy "insert own" on activity_samples for insert to authenticated with check (employee_id = auth.uid());
create policy "view" on screenshots for select to authenticated using (can_view_employee(employee_id));
create policy "insert own" on screenshots for insert to authenticated with check (employee_id = auth.uid());
create policy "delete own" on screenshots for delete to authenticated using (employee_id = auth.uid() or is_hr());

-- leave
create policy "view" on leave_allocations for select to authenticated using (can_view_employee(employee_id));
create policy "hr write" on leave_allocations for all to authenticated using (is_hr()) with check (is_hr());
create policy "view" on leave_requests for select to authenticated using (can_view_employee(employee_id));
create policy "insert own" on leave_requests for insert to authenticated
  with check (employee_id = auth.uid() and status = 'pending');
create policy "cancel own" on leave_requests for update to authenticated
  using (employee_id = auth.uid() and status = 'pending') with check (status in ('pending', 'cancelled'));
create policy "approve" on leave_requests for update to authenticated
  using ((is_hr() or is_manager_of(employee_id)) and employee_id <> auth.uid());

-- salary advances: managers can view, only HR decides
create policy "view" on salary_advances for select to authenticated using (can_view_employee(employee_id));
create policy "insert own" on salary_advances for insert to authenticated
  with check (employee_id = auth.uid() and status = 'pending');
create policy "cancel own" on salary_advances for update to authenticated
  using (employee_id = auth.uid() and status = 'pending') with check (status in ('pending', 'cancelled'));
create policy "hr decide" on salary_advances for update to authenticated using (is_hr());
create policy "view" on advance_repayments for select to authenticated
  using (exists (select 1 from salary_advances a where a.id = advance_id and can_view_employee(a.employee_id)));
create policy "hr write" on advance_repayments for all to authenticated using (is_hr()) with check (is_hr());

-- documents: owner + HR; company-wide docs visible to all. Managers do NOT see personal documents.
create policy "view" on documents for select to authenticated
  using (visibility = 'company' or owner_id = auth.uid() or uploaded_by = auth.uid() or is_hr());
create policy "insert" on documents for insert to authenticated
  with check (uploaded_by = auth.uid() and (owner_id = auth.uid() or is_hr()));
create policy "delete" on documents for delete to authenticated using (uploaded_by = auth.uid() or is_hr());

create policy "view" on document_requests for select to authenticated
  using (employee_id = auth.uid() or requested_by = auth.uid() or is_hr());
create policy "insert" on document_requests for insert to authenticated
  with check (requested_by = auth.uid() and (
    (direction = 'employee_to_hr' and employee_id = auth.uid()) or
    (direction = 'hr_to_employee' and is_hr())));
create policy "update" on document_requests for update to authenticated
  using (is_hr() or employee_id = auth.uid());

-- bank: employee + HR only (managers excluded)
create policy "view" on bank_accounts for select to authenticated using (employee_id = auth.uid() or is_hr());
create policy "write own" on bank_accounts for all to authenticated
  using (employee_id = auth.uid() or is_hr()) with check (employee_id = auth.uid() or is_hr());

-- forms
create policy "view" on form_responses for select to authenticated using (employee_id = auth.uid() or is_hr());
create policy "write own" on form_responses for insert to authenticated with check (employee_id = auth.uid());
create policy "update own" on form_responses for update to authenticated using (employee_id = auth.uid());
create policy "delete own" on form_responses for delete to authenticated using (employee_id = auth.uid() or is_hr());

-- ---------------------------------------------------------------------------
-- Storage buckets (private). Path convention: <employee_uuid>/<anything>
-- ---------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit)
values ('documents', 'documents', false, 26214400), ('screenshots', 'screenshots', false, 5242880)
on conflict (id) do nothing;

create policy "documents read" on storage.objects for select to authenticated using (
  bucket_id = 'documents' and (
    (storage.foldername(name))[1] = auth.uid()::text or is_hr()
    or (storage.foldername(name))[1] = 'company'));
create policy "documents write" on storage.objects for insert to authenticated with check (
  bucket_id = 'documents' and ((storage.foldername(name))[1] = auth.uid()::text or is_hr()));
create policy "documents delete" on storage.objects for delete to authenticated using (
  bucket_id = 'documents' and ((storage.foldername(name))[1] = auth.uid()::text or is_hr()));

create policy "screenshots read" on storage.objects for select to authenticated using (
  bucket_id = 'screenshots' and can_view_employee_path((storage.foldername(name))[1]));
create policy "screenshots write" on storage.objects for insert to authenticated with check (
  bucket_id = 'screenshots' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "screenshots delete" on storage.objects for delete to authenticated using (
  bucket_id = 'screenshots' and ((storage.foldername(name))[1] = auth.uid()::text or is_hr()));

-- ---------------------------------------------------------------------------
-- Realtime + scheduled jobs
-- ---------------------------------------------------------------------------
alter publication supabase_realtime add table notifications;

-- Late arrival check every 15 minutes
select cron.schedule('late-arrivals', '*/15 * * * *', $$select public.check_late_arrivals()$$);

-- Close sessions whose agent stopped sending heartbeats (crash, sleep, network loss)
select cron.schedule('close-stale-sessions', '*/10 * * * *', $$
  update public.work_sessions set ended_at = last_heartbeat_at
  where ended_at is null and last_heartbeat_at < now() - interval '10 minutes'
$$);

-- Screenshot retention (90 days) is handled by the /api/cron/purge-screenshots route,
-- because Storage objects must be deleted through the Storage API, not SQL.

-- ---------------------------------------------------------------------------
-- API access. Newer Supabase projects don't grant these by default; RLS above still
-- decides which rows each user can touch.
-- ---------------------------------------------------------------------------
grant usage on schema public to anon, authenticated, service_role;
grant select, insert, update, delete on all tables in schema public to authenticated;
grant usage, select on all sequences in schema public to authenticated;
grant execute on all functions in schema public to authenticated;
grant all on all tables in schema public to service_role;
grant all on all sequences in schema public to service_role;
grant execute on all functions in schema public to service_role;
