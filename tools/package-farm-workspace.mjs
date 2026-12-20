import { cp, lstat, mkdir, mkdtemp, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises';
import { basename, dirname, resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';

const prodHost = 'technetus-farm.vercel.app';
const prodRef = 'piubpmaslheutvzzvguk';
const originalPortal = 'technestus-customer-orders.guidingeasel128.chatgpt.site';
const skipAsset = n => n !== 'reservations-preview.js' && /(?:^|-)preview(?:[.-]|$)/.test(n);

export function readWorkspaceSettings(env, prodConfig) {
  const name = String(env.FARM_WORKSPACE_NAME ?? '').trim();
  const rawOrigin = env.FARM_WORKSPACE_ORIGIN;
  const rawDatabase = env.FARM_WORKSPACE_SUPABASE_URL;
  const key = env.FARM_WORKSPACE_SUPABASE_PUBLISHABLE_KEY;
  if (!/^[\p{L}\p{N}][\p{L}\p{N} ().-]{1,59}$/u.test(name) || /^technestus(?:\s|$)/i.test(name)) {
    throw Error('Use a distinct farm name, 2–60 letters, numbers, spaces or .()- characters.');
  }
  const parsed = (raw, label) => {
    let url;
    try { url = new URL(raw); } catch { throw Error('Enter a valid ' + label + '.'); }
    if (url.protocol !== 'https:' || ![url.origin, url.origin + '/'].includes(raw)) throw Error('Use a bare HTTPS ' + label + '.');
    return url;
  };
  const origin = parsed(rawOrigin, 'farm origin');
  const database = parsed(rawDatabase, 'Supabase project URL');
  if (origin.hostname === prodHost || !/^[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?\.[a-z]{2,}$/i.test(origin.hostname) ||
      /(^|\.)supabase\.co$|(^|\.)localhost$|(^|\.)local$/i.test(origin.hostname)) {
    throw Error('Use a new, stable farm hostname, not the Technestus origin.');
  }
  const ref = /^([a-z0-9]{20})\.supabase\.co$/.exec(database.hostname)?.[1];
  if (!ref || ref === prodRef) throw Error('Use a dedicated Supabase project, never the Technestus project.');
  if (!/^sb_publishable_[A-Za-z0-9_-]{16,}$/.test(key ?? '') || prodConfig?.includes(key)) {
    throw Error('Use the dedicated project’s sb_publishable_ key. Never enter a secret or service-role key.');
  }
  return { name, origin: origin.origin, host: origin.hostname, database: database.origin, dbHost: database.hostname, key, ref };
}

async function compiledConfig(s) {
  return `(() => {
  'use strict';
  // A build-time allowlist. There is no fallback environment.
  if (location.origin !== ${JSON.stringify(s.origin)}) return;
  window.TECHNESTUS_WORKSPACE = Object.freeze({name:${JSON.stringify(s.name)},project:${JSON.stringify(s.ref)}});
  window.TECHNESTUS_CLOUD = Object.freeze({url:${JSON.stringify(s.database)},anonKey:${JSON.stringify(s.key)}});
  window.TECHNESTUS_CONFIG = Object.freeze({supabaseUrl:window.TECHNESTUS_CLOUD.url,supabaseKey:window.TECHNESTUS_CLOUD.anonKey});
})();\n`;
}

export async function buildFarmWorkspace(source, output, env = process.env) {
  source = resolve(source);
  output = resolve(output);
  if (source === output || output.startsWith(source + sep) || source.startsWith(output + sep)) throw Error('Source and output must be separate directories.');
  try { await lstat(output); throw Error('Output already exists. Supply a new output path.'); } catch (e) { if (e.code !== 'ENOENT') throw e; }
  const baseConfig = await readFile(resolve(source, 'cloud-config.js'), 'utf8');
  if (!baseConfig.includes(prodRef)) throw Error('Input must be a compiled Technestus dist directory, not a previous workspace.');
  const s = readWorkspaceSettings(env, baseConfig);
  await mkdir(dirname(output), {recursive:true});
  const stage = await mkdtemp(resolve(dirname(output), '.farm-'));
  const transform = async rel => {
    const inFile = resolve(source, rel);
    const outFile = resolve(stage, rel);
    const node = await lstat(inFile);
    if (node.isDirectory()) {
      await mkdir(outFile, {recursive:true});
      for(const name of await readdir(inFile)) await transform(rel ? rel + '/' + name : name);
      return;
    }
    const name = basename(rel);
    if (!node.isFile()) throw Error('A compiled asset is not a regular file: ' + rel);
    if (name === 'sacco-growth.js') return;
    if (skipAsset(name) || name.startsWith('.') || name.endsWith('.map')) return;
    if (rel === 'cloud-config.js') return writeFile(outFile, await compiledConfig(s));
    if (rel === 'customer-portal-origin.js') return writeFile(outFile, 'window.TECHNESTUS_CUSTOMER_PORTAL_URL = null;\n');
    if (rel === 'erp-passkeys.js') return writeFile(outFile, '/* This farm uses a password until its own passkey origin is configured. */\n');
    if (!/\.(?:html|js|css|json|webmanifest)$/i.test(rel)) return cp(inFile,outFile);
    let data = await readFile(inFile,'utf8');
    data = data.replaceAll(prodHost,s.host).replaceAll('Technestus Investment Farm',s.name);
    if (rel === 'index.html') {
      data = data.replace(/<script src="\.\/sacco-growth\.js"><\/script>\s*/g, '');
      if (!data.includes('<head>')) throw Error('The ERP entry point is missing its expected <head>.');
      data = data.replace('<head>', `<head>\n  <meta http-equiv="Content-Security-Policy" content="connect-src 'self' ${s.database} wss://${s.dbHost}; form-action 'none'">\n`);
      data = data.replace(/<title>[^<]*<\/title>/, `<title>${s.name} · Farm ERP</title>`);
      data = data.replace("Sign in to your farm workspace.", `Sign in to ${s.name}’s separate farm workspace.`);
    }
    if (rel === 'print-letterhead.js') {
      data=data.replace('Poultry Farming &amp; Hatchery Services · Kisii, Kenya</span><span>Tel: 0755 806 572 / 0720 725 329','Farm workspace');
    }
    if (rel === 'service-worker.js') {
      data=data.replace(/(technestus-erp-secure-v[\w.-]+)/,`$1-farm-${s.ref}`);
    }
    if (rel === 'manifest.webmanifest') {
      const webmanifest=JSON.parse(data);
      webmanifest.name=s.name+' · Farm ERP';
      webmanifest.short_name=s.name.slice(0,18);
      data=JSON.stringify(webmanifest,null,2)+'\n';
    }
    if (data.includes(prodRef) || data.includes(originalPortal) || data.includes(prodHost)) throw Error('A Technestus endpoint remains in ' + rel + '.');
    // A preview excluded from its own bundle must not make service worker install fail.
    if (rel === 'service-worker.js' && Array.from(data.matchAll(/["']\.\/([^"'\s]+)["']/g),m=>m[1]).some(skipAsset)) throw Error('The runtime service worker references an excluded preview asset.');
    await writeFile(outFile,data);
  };
  try {
    await transform('');
    await readFile(resolve(stage,'index.html'),'utf8');
    await rename(stage,output);
  } catch(e) {
    await rm(stage,{recursive:true,force:true});
    throw e;
  }
  return {name:s.name, origin:s.origin, database:s.database};
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  const [source = 'dist', output = 'farm-dist'] = process.argv.slice(2);
  try {
    const s = await buildFarmWorkspace(source, output);
    console.log(`Packaged ${s.name} for ${s.origin} using ${s.database}. Nothing was deployed.`);
  } catch(e) {
    console.error(e.message);
    process.exitCode=1;
  }
}
