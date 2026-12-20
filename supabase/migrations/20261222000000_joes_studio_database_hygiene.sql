-- Joes Studio database hygiene: remove redundant index and cover its own foreign keys.
drop index if exists public.monthly_usage_user_month_unique;

create index if not exists commercial_requests_user_id_idx on public.commercial_requests(user_id);
create index if not exists commercial_requests_reviewed_by_idx on public.commercial_requests(reviewed_by);
create index if not exists credit_ledger_user_id_idx on public.credit_ledger(user_id);
create index if not exists credit_requests_user_id_idx on public.credit_requests(user_id);
create index if not exists credit_requests_reviewed_by_idx on public.credit_requests(reviewed_by);
create index if not exists payment_requests_reviewed_by_idx on public.payment_requests(reviewed_by);

-- Pin the shared timestamp trigger function's lookup path. It is not SECURITY DEFINER;
-- this only removes the mutable role/session search_path warning.
alter function public.update_updated_at_column() set search_path = public;
