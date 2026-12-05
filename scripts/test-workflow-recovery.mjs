import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';
const db=new PGlite();
const forward=await readFile('supabase/migrations/20261203000100_documentation_workflows.sql','utf8');
const reverse=await readFile('scripts/sql/rollback-documentation-workflows.sql','utf8');
try{
 await db.exec("create role anon;create role authenticated;create role service_role bypassrls;create schema auth;create table auth.users(id uuid primary key,email text);create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;grant usage on schema auth to authenticated;grant execute on function auth.uid() to authenticated;");
 for(const name of ['20260911234416_enterprise_backend.sql','20260916071317_smart_callback.sql'])await db.exec(await readFile('supabase/migrations/'+name,'utf8'));
 await db.exec("create table public.recovery_existing_records(id int primary key,body text);insert into public.recovery_existing_records values(1,'FICTIONAL preserved documentation');alter table public.recovery_existing_records enable row level security;create policy recovery_no_access on public.recovery_existing_records using(false);");
 const snapshot=async()=>({records:(await db.query('select * from recovery_existing_records')).rows,policies:(await db.query("select schemaname,tablename,policyname,roles,cmd,qual,with_check from pg_policies where tablename not in ('personal_template_definitions','enterprise_usage_events','enterprise_documentation_policies') order by schemaname,tablename,policyname")).rows,grants:(await db.query("select table_name,grantee,privilege_type from information_schema.table_privileges where table_schema='public' and table_name not in ('personal_template_definitions','enterprise_usage_events','enterprise_documentation_policies') order by table_name,grantee,privilege_type")).rows});
 const before=await snapshot();
 assert.doesNotMatch(forward,/\b(drop|truncate|delete|update)\s+(table|column|from|public\.)/i);
 assert.doesNotMatch(forward,/supabase_vault|vault\.|concurrently/i);
 await db.exec('begin;'+forward);
 await assert.rejects(db.exec('select deliberately_nonexistent_recovery_function()'));
 await db.exec('rollback');
 assert.equal((await db.query("select to_regclass('public.personal_template_definitions') obj")).rows[0].obj,null);
 assert.deepEqual(await snapshot(),before);
 await db.exec('begin;'+forward+'commit;');
 assert.deepEqual(await snapshot(),before);
 // Old application reads and writes remain valid after forward migration.
 await db.exec("insert into recovery_existing_records values(2,'FICTIONAL old-client write');delete from recovery_existing_records where id=2;");
 await db.exec(reverse);assert.deepEqual(await snapshot(),before);
 assert.equal((await db.query("select count(*)::int n from information_schema.columns where table_name='smart_sessions' and column_name='clinical_content_cleared_at'")).rows[0].n,0);
 await db.exec('begin;'+forward+'commit;');
 await db.exec("insert into personal_template_definitions(demo_key,expires_at,template_id,purpose_id) values('fictional',now()+interval '1 hour',gen_random_uuid(),'nurse-general-progress-note');");
 await assert.rejects(db.exec(reverse),/Rollback refused/);await db.exec('rollback');
 assert.equal((await db.query('select count(*)::int n from personal_template_definitions')).rows[0].n,1);
 assert.deepEqual(await snapshot(),before);
 console.log('PASS transactional failure rollback, committed empty-schema rollback, old-client compatibility, preservation of pre-existing rows/policies/grants, and rollback refusal after new writes. No vault dependency or production data used.');
}finally{await db.close();}
