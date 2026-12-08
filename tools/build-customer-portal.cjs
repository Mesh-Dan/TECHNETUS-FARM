const fs=require('node:fs'),path=require('node:path');
const base=path.resolve(__dirname,'..'), src=path.join(base,'public');
const out=path.resolve(process.argv[2]||path.join(base,'portal-dist'));
fs.mkdirSync(out,{recursive:true});
const raw=fs.readFileSync(path.join(src,'cloud-config.js'),'utf8');
const url=raw.match(/url:\s*"(https:\/\/[a-z0-9]+\.supabase\.co)"/)?.[1];
const key=raw.match(/anonKey:\s*"(sb_publishable_[A-Za-z0-9_-]+)"/)?.[1];
if(!url||!key)throw Error('Only the Supabase publishable browser configuration is allowed');
for(const f of ['customer-portal.js','customer-portal.css','images/technestus-logo.jpeg','icons/technestus-192.png']){
 const p=path.join(out,f);fs.mkdirSync(path.dirname(p),{recursive:true});fs.copyFileSync(path.join(src,f),p);
}
const html=fs.readFileSync(path.join(src,'customer-portal-preview.html'),'utf8')
 .replace('data-portal-mode="preview"','data-portal-mode="live"')
 .replace(/  <p class="cp-demo"[\s\S]*?(?=  <section id="cp-body")/,'')
 .replace('<script src="./customer-portal.js"', '<script src="./portal-config.js" defer></script>\n<script src="./customer-portal.js"');
fs.writeFileSync(path.join(out,'index.html'),html);
fs.writeFileSync(path.join(out,'portal-config.js'),'window.TECHNESTUS_PORTAL_CONFIG = '+JSON.stringify({url,key})+';\n');
fs.writeFileSync(path.join(out,'robots.txt'),'User-agent: *\nDisallow: /\n');
fs.writeFileSync(path.join(out,'vercel.json'),JSON.stringify({framework:null,headers:[{source:'/(.*)',headers:[
 {key:'Content-Security-Policy',value:"default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; connect-src "+url+"; base-uri 'none'; form-action 'none'; frame-ancestors 'none'"},
 {key:'Referrer-Policy',value:'no-referrer'},{key:'X-Content-Type-Options',value:'nosniff'},
 {key:'X-Robots-Tag',value:'noindex, nofollow, noarchive'},{key:'Cache-Control',value:'no-store'}
]}]},null,2)+'\n');
console.log('Built standalone customer portal. Upload this directory only, not the ERP.');
