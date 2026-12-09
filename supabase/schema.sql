-- My Teacher: the tables for the online version.
-- Run this once in Supabase: SQL Editor > New query > paste > Run.
-- Running it again is safe: it only adds what is missing.
--
-- Every row belongs to one signed-in user, and row level security makes sure
-- a user can only ever read or change their own rows.

create table if not exists public.app_state (
  user_id uuid primary key default auth.uid() references auth.users on delete cascade,
  state jsonb not null,
  updated_at timestamptz not null default now()
);

create table if not exists public.cards (
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  id text not null,
  module_id text not null,
  q text not null,
  a text not null,
  due date not null,
  iv integer not null default 0,
  ease double precision not null default 2.5,
  reps integer not null default 0,
  primary key (user_id, id)
);

create table if not exists public.books (
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  id text not null,
  module_id text not null,
  title text not null,
  pages integer not null,
  added date not null,
  ready boolean not null default false, -- false while the pages are still uploading
  df jsonb, -- how many pages each word appears on, for textbook-mode quizzes
  primary key (user_id, id)
);

-- Added for chapters and the reader: run this file again on an older project.
alter table public.books add column if not exists toc jsonb; -- the PDF's table of contents: [{t, p, d}]
alter table public.books add column if not exists pdf jsonb; -- {size, bs, v}: the PDF, kept in Storage in blocks

create table if not exists public.book_pages (
  user_id uuid not null default auth.uid(),
  book_id text not null,
  page integer not null,
  body text not null,
  tsv tsvector generated always as (to_tsvector('english', body)) stored,
  primary key (user_id, book_id, page),
  foreign key (user_id, book_id) references public.books (user_id, id) on delete cascade
);
create index if not exists book_pages_tsv on public.book_pages using gin (tsv);

create table if not exists public.chats (
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  module_id text not null,
  chat jsonb not null,
  primary key (user_id, module_id)
);

do $$
declare t text;
begin
  foreach t in array array['app_state', 'cards', 'books', 'book_pages', 'chats'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists "own rows" on public.%I', t);
    execute format('create policy "own rows" on public.%I for all to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id)', t);
    execute format('revoke all on public.%I from anon', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
  end loop;
end $$;

-- Textbook search: the pages of one module that best match a question.
-- Any page with at least one of the question's words counts; pages with more
-- of them, more often, rank higher.
create or replace function public.search_pages(p_module text, p_query text, p_k integer default 8)
returns table (book_id text, title text, page integer, body text, score real)
language sql
stable
security invoker
set search_path = ''
as $$
  with q as (
    select string_agg(quote_literal(lex), ' | ')::tsquery as tq
    from unnest(tsvector_to_array(to_tsvector('english'::regconfig, coalesce(p_query, '')))) as lex
    where strpos(lex, E'\\') = 0
  )
  select p.book_id, b.title, p.page, p.body, ts_rank(p.tsv, q.tq, 1) as score
  from q
  join public.book_pages p on p.tsv @@ q.tq
  join public.books b on b.user_id = p.user_id and b.id = p.book_id
  where q.tq is not null and b.module_id = p_module and b.ready
  order by score desc, p.page
  limit least(greatest(coalesce(p_k, 8), 1), 50);
$$;

revoke all on function public.search_pages(text, text, integer) from public, anon;
grant execute on function public.search_pages(text, text, integer) to authenticated;

-- The textbook PDFs, for reading them in the app: a private bucket where each
-- user's files sit under a folder named after their user id, and only that
-- user can read or write them. Each file is a block of at most 512 KB.
insert into storage.buckets (id, name, public, file_size_limit)
values ('books', 'books', false, 1048576)
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit;

drop policy if exists "own book files" on storage.objects;
create policy "own book files" on storage.objects for all to authenticated
  using (bucket_id = 'books' and (storage.foldername(name))[1] = (select auth.uid())::text)
  with check (bucket_id = 'books' and (storage.foldername(name))[1] = (select auth.uid())::text);
