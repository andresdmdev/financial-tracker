-- Goal-only movements: money that counts for a goal and nowhere else.
--
-- A guest spending the owner's money on a shared goal used to land in the
-- owner's ledger like any other movement. The owner already records that money
-- on their side (an expense tagged `papa` / `casa`), so every guest expense was
-- counted twice: in the monthly totals, category spend, budgets, and the
-- balance of the "En manos de <nombre>" account.
--
-- `goal_only` isolates a movement. It still belongs to the owner and still
-- carries its goal, so `v_goal_progress` keeps summing it, but every view over
-- the owner's general money now skips it. A guest's movement is always
-- goal-only — the trigger forces it and the insert policy demands it — and the
-- owner may mark one of their own goal movements as goal-only too.

alter table public.transactions
  add column goal_only boolean not null default false,
  add constraint transactions_goal_only_needs_goal
    check (not goal_only or goal_id is not null);

comment on column public.transactions.goal_only is
  'Counts only towards its goal (v_goal_progress), never in the owner''s totals, budgets or '
  'balances. Always true for a movement written by a guest of the goal.';

update public.transactions t
set goal_only = true
where exists (
  select 1
  from public.goal_shares s
  where s.goal_id = t.goal_id
    and s.member_email = t.created_by_email
);

-- ---------------------------------------------------------------------------
-- Author trigger: a guest's movement is goal-only, on insert and forever after
-- ---------------------------------------------------------------------------

create or replace function public.set_transaction_author()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'UPDATE' then
    new.created_by_email := old.created_by_email;
    new.created_by_name := old.created_by_name;

    if exists (
      select 1 from public.goal_shares s
      where s.goal_id = old.goal_id
        and s.member_email = old.created_by_email
    ) then
      new.goal_only := true;
    end if;

    return new;
  end if;

  new.created_by_email := lower(auth.jwt() ->> 'email');
  new.created_by_name := null;

  if new.created_by_email is null then
    return new;
  end if;

  new.created_by_name := (
    select s.member_name
    from public.goal_shares s
    where s.goal_id = new.goal_id
      and s.member_email = new.created_by_email
  );

  if new.created_by_name is not null then
    new.goal_only := true;
    return new;
  end if;

  new.created_by_name := (
    select coalesce(u.raw_user_meta_data ->> 'full_name', u.email)
    from auth.users u
    where u.id = auth.uid()
      and u.id = new.user_id
  );

  return new;
end;
$$;

comment on function public.set_transaction_author is
  'Stamps the author from the JWT, ignoring whatever the client sent, and freezes it on update. '
  'A guest is named by the share the owner created, and its movements are always goal-only.';

drop policy transactions_member_insert on public.transactions;

create policy transactions_member_insert on public.transactions
  for insert to authenticated
  with check (
    direction in ('income', 'expense')
    and status = 'paid'
    and source = 'app'
    and source_row_hash is null
    and goal_only
    and exists (
      select 1
      from public.goal_shares s
      where s.goal_id = transactions.goal_id
        and s.member_email = (select lower(auth.jwt() ->> 'email'))
        and s.user_id = transactions.user_id
        and s.account_id = transactions.account_id
        and transactions.category_id = case transactions.direction
          when 'expense' then s.expense_category_id
          when 'income' then s.income_category_id
        end
    )
  );

-- ---------------------------------------------------------------------------
-- Owner views skip goal-only movements. Same columns as before, one more filter.
-- ---------------------------------------------------------------------------

create or replace view public.v_monthly_summary
with (security_invoker = true) as
with base as (
  select
    t.user_id,
    date_trunc('month', t.occurred_on)::date as period_month,
    coalesce(
      sum(t.amount_usd) filter (where t.direction = 'income' and t.status = 'paid'), 0
    ) as income_usd,
    coalesce(
      sum(t.amount_usd) filter (where t.direction = 'expense' and t.status = 'paid'), 0
    ) as expense_usd,
    coalesce(
      sum(t.amount_usd) filter (where t.direction = 'expense' and t.status = 'pending'), 0
    ) as pending_expense_usd,
    coalesce(
      sum(t.amount_usd) filter (
        where t.direction = 'transfer' and t.status = 'paid' and dest.is_savings
      ), 0
    ) as saved_usd,
    count(*) filter (where t.status = 'paid') as tx_count
  from public.transactions t
  left join public.accounts dest on dest.id = t.to_account_id
  where not t.goal_only
  group by t.user_id, date_trunc('month', t.occurred_on)::date
)
select
  base.user_id,
  base.period_month,
  base.income_usd,
  base.expense_usd,
  base.pending_expense_usd,
  base.saved_usd,
  base.tx_count,
  base.income_usd - base.expense_usd as net_usd,
  case
    when base.income_usd > 0
      then round((base.income_usd - base.expense_usd) / base.income_usd, 4)
  end as savings_rate
from base;

create or replace view public.v_category_spend
with (security_invoker = true) as
select
  t.user_id,
  date_trunc('month', t.occurred_on)::date as period_month,
  c.id as category_id,
  c.name as category_name,
  parent.name as parent_name,
  c.color,
  sum(t.amount_usd) as total_usd,
  count(*) as tx_count
from public.transactions t
join public.categories c on c.id = t.category_id
left join public.categories parent on parent.id = c.parent_id
where t.direction = 'expense'
  and t.status = 'paid'
  and not t.goal_only
group by
  t.user_id,
  date_trunc('month', t.occurred_on)::date,
  c.id,
  c.name,
  parent.name,
  c.color;

create or replace view public.v_account_ledger
with (security_invoker = true) as
select
  t.user_id,
  t.account_id,
  t.occurred_on,
  case when t.direction = 'income' then t.amount_usd else -t.amount_usd end as delta,
  t.created_at as recorded_at
from public.transactions t
where t.status = 'paid'
  and not t.goal_only
union all
select
  t.user_id,
  t.to_account_id as account_id,
  t.occurred_on,
  t.amount_usd as delta,
  t.created_at as recorded_at
from public.transactions t
where t.status = 'paid'
  and t.direction = 'transfer'
  and not t.goal_only;

create or replace view public.v_account_monthly_spend
with (security_invoker = true) as
select
  t.user_id,
  date_trunc('month', t.occurred_on)::date as period_month,
  a.id as account_id,
  a.name as account_name,
  a.type as account_type,
  sum(t.amount_usd) as total_usd,
  count(*) as tx_count
from public.transactions t
join public.accounts a on a.id = t.account_id
where t.direction = 'expense'
  and t.status = 'paid'
  and not t.goal_only
group by
  t.user_id,
  date_trunc('month', t.occurred_on)::date,
  a.id,
  a.name,
  a.type;

create or replace view public.v_tag_monthly_spend
with (security_invoker = true) as
select
  t.user_id,
  date_trunc('month', t.occurred_on)::date as period_month,
  tag,
  sum(t.amount_usd) as total_usd,
  count(*) as tx_count
from public.transactions t
cross join lateral unnest(t.tags) as tag
where t.direction = 'expense'
  and t.status = 'paid'
  and not t.goal_only
group by
  t.user_id,
  date_trunc('month', t.occurred_on)::date,
  tag;
