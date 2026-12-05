import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import {PGlite} from '@electric-sql/pglite';
const db=new PGlite();
try{
  await db.exec("create role anon;create role authenticated;create role service_role bypassrls;create schema auth;create table auth.users(id uuid primary key,email text);create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;grant usage on schema auth to authenticated;grant execute on function auth.uid() to authenticated;");
  await db.exec('create table public.messages(id uuid primary key,user_id uuid,role text,created_at timestamptz);');
  for(const name of ['20260911234416_enterprise_backend.sql','20260916071317_smart_callback.sql','20261203000100_documentation_workflows.sql'])await db.exec(await readFile('supabase/migrations/'+name,'utf8'));
  const users=[randomUUID(),randomUUID()],orgs=[randomUUID(),randomUUID()];
  for(let i=0;i<2;i++){
    await db.query('insert into auth.users(id,email) values($1,$2)',[users[i],`test${i}@example.test`]);
    await db.query("insert into organizations(id,name,status) values($1,'Workflow Test','Active')",[orgs[i]]);
    await db.query("insert into enterprise_admins(user_id,organization_id,full_name) values($1,$2,'Synthetic administrator')",[users[i],orgs[i]]);
  }
  const connection=(await db.query("insert into smart_connections(organization_id,issuer,authorization_endpoint,token_endpoint,oidc_issuer,jwks_uri,client_id) values($1,'https://synthetic.invalid/fhir','https://synthetic.invalid/auth','https://synthetic.invalid/token','https://synthetic.invalid','https://synthetic.invalid/jwks','synthetic') returning id",[orgs[0]])).rows[0].id;
  const set=randomUUID();
  await db.query("insert into personal_template_definitions(organization_id,connection_id,clinician_key,template_id,purpose_id) values($1,$2,'synthetic-clinician',$3,'nurse-general-progress-note')",[orgs[0],connection,randomUUID()]);
  await assert.rejects(db.query("insert into personal_template_definitions(template_id,purpose_id) values($1,'invalid')",[randomUUID()]));
  await db.query("insert into enterprise_documentation_policies(organization_id,required_fields) values($1,array['vitals'])",[orgs[0]]);
  const event=randomUUID();
  await db.query("insert into enterprise_usage_events(id,organization_id,connection_id,clinician_key,event_type) values($1,$2,$3,'synthetic-clinician','session_active')",[event,orgs[0],connection]);
  await assert.rejects(db.query("insert into enterprise_usage_events(id,organization_id,connection_id,clinician_key,event_type) values($1,$2,$3,'foreign','session_active')",[randomUUID(),orgs[1],connection]));
  assert.equal((await db.query("select count(*)::int n from pg_proc where proname='claim_reusable_variations'")).rows[0].n,0,'No variation-generation RPC is created');
  for(let i=0;i<2;i++){
    await db.query("select set_config('request.jwt.claim.sub',$1,false)",[users[i]]);await db.exec('set role authenticated');
    await assert.rejects(db.query('select * from personal_template_definitions'),'Enterprise personal templates are never directly Auth-user-readable');
    assert.equal((await db.query('select * from enterprise_usage_events')).rows.length,i===0?1:0);
    assert.equal((await db.query('select * from enterprise_documentation_policies')).rows.length,i===0?1:0);
    const summary=(await db.query('select enterprise_usage_summary($1) summary',[orgs[0]])).rows[0].summary;
    assert.equal(summary.dailyActive,i===0?1:0);assert.equal(summary.yearlyActive,i===0?1:0);
    await assert.rejects(db.query('select claim_reusable_variations($1)',[set]));
    await assert.rejects(db.query("update personal_template_definitions set purpose_id='changed' where id=$1",[set]));
    await assert.rejects(db.query("insert into enterprise_usage_events(id,organization_id,connection_id,clinician_key,event_type) values($1,$2,$3,'forged','ehr_success')",[randomUUID(),orgs[0],connection]));
    await db.exec('reset role');
  }
  await db.exec('set role anon');
  for(const table of ['personal_template_definitions','enterprise_usage_events','enterprise_documentation_policies'])await assert.rejects(db.query('select * from '+table));
  await assert.rejects(db.query('select enterprise_usage_summary($1)',[orgs[0]]));await db.exec('reset role');
  assert.equal((await db.query("select count(*)::int n from pg_class where relname in ('personal_template_definitions','enterprise_usage_events','enterprise_documentation_policies') and relrowsecurity")).rows[0].n,3);
  // Schema contains no columns for notes, transcripts, patient context or medication values.
  const columns=(await db.query("select column_name from information_schema.columns where table_name in ('personal_template_definitions','enterprise_usage_events')")).rows.map(r=>r.column_name).join(' ');
  assert.doesNotMatch(columns,/patient|encounter|transcript|medication|note_body/);
  console.log('PASS workflow migration, RLS, anonymous denial, ownership, organization isolation, composite connection FK, no variation-generation infrastructure, analytics authorization, and nonclinical schema.');
}finally{await db.close();}
