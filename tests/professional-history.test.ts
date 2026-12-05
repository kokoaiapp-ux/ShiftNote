import test from 'node:test';
import assert from 'node:assert/strict';
import { createClient } from '@supabase/supabase-js';
import type { Database } from '../types/database';
import { loadWorkspace, persistNote, loadCustomTemplates, updateStoredNote, deleteSavedMessage } from '../lib/supabase-data';

test('Professional persistence: explicit save, repeated save, reload, edits, legacy preservation and scoped deletion',async()=>{
  const tables:Record<string,Record<string,unknown>[]>={user_preferences:[],conversations:[],messages:[],favorites:[],custom_templates:[],reusable_variation_sets:[]};
  const calls:{table:string;method:string}[]=[];let fail=false;
  const fetcher:typeof fetch=async(input,init)=>{
    const request=new Request(input,init),url=new URL(request.url),table=url.pathname.split('/').at(-1)!;
    assert.equal(url.hostname,'fictional.supabase.co');assert.ok(table in tables);
    calls.push({table,method:request.method});
    if(table==='reusable_variation_sets')return Response.json({code:'PGRST205',message:'Missing table'},{status:404});
    if(fail)return Response.json({message:'Synthetic database failure'},{status:503});
    const matches=(row:Record<string,unknown>)=>[...url.searchParams].every(([key,value])=>!value.startsWith('eq.')||row[key]===value.slice(3));
    let rows=tables[table].filter(matches);
    if(request.method==='POST'){
      const row=await request.json() as Record<string,unknown>;
      const existing=tables[table].find(r=>table==='favorites'?r.user_id===row.user_id&&r.message_id===row.message_id:r.id===row.id);
      if(existing){Object.assign(existing,row);rows=[existing];}else{tables[table].push(row);rows=[row];}
    }else if(request.method==='PATCH'){for(const row of rows)Object.assign(row,await request.clone().json());}
    else if(request.method==='DELETE'){
      tables[table]=tables[table].filter(row=>!matches(row));
      if(table==='messages')tables.favorites=tables.favorites.filter(f=>!rows.some(r=>r.id===f.message_id));
    }
    return Response.json(request.headers.get('accept')?.includes('vnd.pgrst.object')?rows[0]??null:rows);
  };
  const client=()=>createClient<Database>('https://fictional.supabase.co','fictional-key',{global:{fetch:fetcher},auth:{persistSession:false,autoRefreshToken:false}});
  const note={id:'note-a',title:'Fictional note',favoriteName:'Fictional note',preview:'Fictional observations.',modeId:'nurse',templateId:'custom-template',createdAt:'2026-12-03',lastUpdated:'2026-12-03'};
  const db=client();assert.equal((await loadWorkspace(db,'owner')).history.length,0);
  assert.ok(calls.every(c=>c.method==='GET'),'Loading cannot persist unsaved documentation');
  const ids=await persistNote(db,'owner',note);
  await persistNote(db,'owner',note);
  assert.equal(tables.messages.length,1);assert.equal(tables.favorites.length,0);
  let snapshot=await loadWorkspace(client(),'owner');assert.equal(snapshot.history.length,1);
  await updateStoredNote(db,'owner',{...note,...ids,preview:'Fictional edited observations.'});
  snapshot=await loadWorkspace(client(),'owner');assert.equal(snapshot.history[0].preview,'Fictional edited observations.');
  // Simulate old auto-saved responses and a different owner's saved record.
  await persistNote(db,'owner',{...note,id:'legacy-one'});
  await persistNote(db,'owner',{...note,id:'legacy-two',conversationId:'legacy-one'});
  await persistNote(db,'other',{...note,id:'other-note'});
  snapshot=await loadWorkspace(client(),'owner');assert.equal(snapshot.history.length,2);
  assert.equal((await loadWorkspace(client(),'other')).history.length,1);
  await deleteSavedMessage(db,'other',note.id);assert.equal(tables.messages.length,4,'Deletion includes owner filter');
  await deleteSavedMessage(db,'owner',note.id);
  snapshot=await loadWorkspace(client(),'owner');assert.equal(snapshot.history.length,1);
  assert.equal((await loadWorkspace(client(),'other')).history.length,1);
  await loadCustomTemplates(db,'owner');
  assert.ok(!calls.some(c=>c.table==='favorites'),'History must not access Favorites');
  assert.equal((await loadWorkspace(db,'owner')).history.length,1,'Missing variations never block History');
  fail=true;await assert.rejects(persistNote(db,'owner',note));await assert.rejects(updateStoredNote(db,'owner',{...note,...ids}));await assert.rejects(deleteSavedMessage(db,'owner','legacy-one'));
});
