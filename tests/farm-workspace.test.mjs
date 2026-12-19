import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';
import { buildFarmWorkspace, readWorkspaceSettings } from '../tools/package-farm-workspace.mjs';

const source=resolve(process.env.FARM_TEST_DIST || 'dist');
const settings={
  FARM_WORKSPACE_NAME:'Example Demo Farm',
  FARM_WORKSPACE_ORIGIN:'https://example-demo-farm.vercel.app',
  FARM_WORKSPACE_SUPABASE_URL:'https://aaaaaaaaaaaaaaaaaaaa.supabase.co',
  FARM_WORKSPACE_SUPABASE_PUBLISHABLE_KEY:'sb_publishable_this_is_not_a_real_key'
};
test('reject the production project, production origin, secrets and invalid values',()=>{
  for (const changes of [
    {FARM_WORKSPACE_SUPABASE_URL:'https://piubpmaslheutvzzvguk.supabase.co'},
    {FARM_WORKSPACE_ORIGIN:'https://technetus-farm.vercel.app'},
    {FARM_WORKSPACE_ORIGIN:'https://example.test/path'},
    {FARM_WORKSPACE_ORIGIN:'https://localhost:443'},
    {FARM_WORKSPACE_SUPABASE_PUBLISHABLE_KEY:'sb_secret_dont_use_me'},
    {FARM_WORKSPACE_NAME:'<img src="bad">'},
  ]) assert.throws(()=>readWorkspaceSettings({...settings,...changes}));
  assert.throws(()=>readWorkspaceSettings(settings,settings.FARM_WORKSPACE_SUPABASE_PUBLISHABLE_KEY));
  assert.throws(()=>readWorkspaceSettings({}));
});
test('two built farm workspaces point only to their own projects and fail closed at each other’s origins',async()=>{
  const tmp=await mkdtemp(join(tmpdir(),'technestus-workspace-test-'));
  try {
    const output=join(tmp,'farm-a'), outB=join(tmp,'farm-b');
    const settingsB={...settings,FARM_WORKSPACE_NAME:'Other Farm',FARM_WORKSPACE_ORIGIN:'https://other-farm.vercel.app',
      FARM_WORKSPACE_SUPABASE_URL:'https://bbbbbbbbbbbbbbbbbbbb.supabase.co',FARM_WORKSPACE_SUPABASE_PUBLISHABLE_KEY:'sb_publishable_another_example_key'};
    await buildFarmWorkspace(source,output,settings);
    await buildFarmWorkspace(source,outB,settingsB);
    const cfg=await readFile(join(output,'cloud-config.js'),'utf8');
    const cfgB=await readFile(join(outB,'cloud-config.js'),'utf8');
    for(const [compiled, own, wrong, other] of [[cfg,settings,settingsB,outB],[cfgB,settingsB,settings,output]]){
      const good={location:{origin:own.FARM_WORKSPACE_ORIGIN},window:{}};
      runInNewContext(compiled,good);
      assert.equal(good.window.TECHNESTUS_CONFIG.supabaseUrl,own.FARM_WORKSPACE_SUPABASE_URL);
      assert.equal(good.window.TECHNESTUS_CONFIG.supabaseKey,own.FARM_WORKSPACE_SUPABASE_PUBLISHABLE_KEY);
      assert.match(await readFile(join(other,'index.html'),'utf8'),new RegExp(wrong.FARM_WORKSPACE_SUPABASE_URL));
      for(const origin of [wrong.FARM_WORKSPACE_ORIGIN,'https://technetus-farm.vercel.app',own.FARM_WORKSPACE_ORIGIN+'.example','http://127.0.0.1:5173']){
        const bad={location:{origin},window:{}};runInNewContext(compiled,bad);
        assert.equal(bad.window.TECHNESTUS_CONFIG,undefined);
      }
    }
    assert.match(await readFile(join(output,'layers-erp.js'),'utf8'),/example-demo-farm\.vercel\.app/);
    assert.match(await readFile(join(output,'service-worker.js'),'utf8'),/farm-aaaaaaaaaaaaaaaaaaaa/);
    assert.doesNotMatch(await readFile(join(output,'print-letterhead.js'),'utf8'),/0755 806 572/);
    assert.match(await readFile(join(output,'customer-portal-origin.js'),'utf8'),/PORTAL_URL = null/);
    for(const f of await readdir(output)) if(f.endsWith('.html')) assert.equal(f,'index.html');
    await assert.rejects(()=>buildFarmWorkspace(source,output,settings),/already exists/);
    await assert.rejects(()=>buildFarmWorkspace(output,join(tmp,'again'),settings),/Technestus dist/);
  } finally {await rm(tmp,{recursive:true,force:true});}
});
