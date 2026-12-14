#!/usr/bin/env node
// Cross-post helper for the Hexo blog → 昇腾社区 / ModelScope 研习社.
// Everything goes through the sites' own JSON APIs, called with fetch() from a tab of the
// user's logged-in Chrome (agent-browser eval) — no UI clicking. See ../SKILL.md.
//
//   node crosspost.mjs list
//   node crosspost.mjs prepare <slug> [--cover <path>]      # .crosspost-out/<slug>/: cleaned md, images, cover
//   node crosspost.mjs ascend <slug> --section .. --tags .. # → page script for a www.hiascend.com tab
//   node crosspost.mjs modelscope <slug> [--tags ..]        # → page script for a modelscope.cn tab
//   node crosspost.mjs record <slug> <platform> <draft|published> <url> [note]
//
// No extra npm deps: marked / hexo-front-matter are resolved through the blog's
// own hexo packages, so this works with both the npm and pnpm node_modules layouts.

import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const SKILL_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ROOT = process.env.BLOG_ROOT || path.resolve(SKILL_DIR, '../../..');
const POSTS = path.join(ROOT, 'source/_posts');
const OUT = path.join(ROOT, '.crosspost-out');
const LOG = path.join(SKILL_DIR, 'published.json');
const PLATFORMS = ['ascend', 'modelscope'];

const rootRequire = createRequire(path.join(ROOT, 'package.json'));
const fromPkg = (pkg, mod) => createRequire(rootRequire.resolve(`${pkg}/package.json`))(mod);
const { marked } = fromPkg('hexo-renderer-marked', 'marked');
const frontMatter = fromPkg('hexo', 'hexo-front-matter');

const die = (msg) => { console.error(`✗ ${msg}`); process.exit(1); };
const readLog = () => (fs.existsSync(LOG) ? JSON.parse(fs.readFileSync(LOG, 'utf8')) : {});
const writeLog = (log) => fs.writeFileSync(LOG, JSON.stringify(log, null, 2) + '\n');

function siteUrl() {
  const cfg = fs.readFileSync(path.join(ROOT, '_config.yml'), 'utf8');
  const m = cfg.match(/^url:\s*(\S+)/m);
  if (!m) die('url: not found in _config.yml');
  return m[1].replace(/\/$/, '');
}

function loadPost(slug) {
  const file = path.join(POSTS, `${slug}.md`);
  if (!fs.existsSync(file)) die(`no such post: source/_posts/${slug}.md`);
  const raw = fs.readFileSync(file, 'utf8');
  const fm = frontMatter.parse(raw);
  const body = fm._content;
  delete fm._content;
  // Hexo permalink is :year/:month/:day/:title/ — take the date from the raw text so
  // YAML's UTC parsing can't shift the day.
  const d = raw.match(/^date:\s*["']?(\d{4})-(\d{2})-(\d{2})/m);
  if (!d) die(`${slug}: front-matter has no date`);
  const site = siteUrl();
  const url = fm.permalink
    ? `${site}/${String(fm.permalink).replace(/^\//, '')}`
    : `${site}/${d[1]}/${d[2]}/${d[3]}/${slug}/`;
  const asList = (v) => (v == null ? [] : Array.isArray(v) ? v.map(String) : [String(v)]);
  return {
    slug, file, raw, body, site, url,
    title: String(fm.title || slug),
    description: fm.description ? String(fm.description) : '',
    tags: asList(fm.tags),
    categories: asList(fm.categories),
    cover: fm.cover ? String(fm.cover) : '',
    crosspost: fm.crosspost ?? null,
  };
}

// ---------- markdown cleanup ----------

function cleanMarkdown(post) {
  let md = post.body.replace(/\r\n/g, '\n');
  md = md.replace(/^>\s*🌐[^\n]*\n+/m, '');          // language switch line
  md = md.replace(/<!--\s*more\s*-->\n?/g, '');
  // site-relative links / images → absolute (Ascend's importer and readers need real URLs)
  md = md.replace(/\]\((\/(?!\/)[^)\s]*)/g, (_, p) => `](${post.site}${p}`);
  md = md.trim() + '\n';
  md += `\n---\n\n> 本文首发于 [星云猫的博客](${post.url})，原文链接：${post.url}\n`;
  return md;
}

// ---------- images ----------

function imageSize(buf) {
  // PNG
  if (buf.length > 24 && buf.readUInt32BE(0) === 0x89504e47) return { w: buf.readUInt32BE(16), h: buf.readUInt32BE(20) };
  // GIF
  if (buf.slice(0, 3).toString() === 'GIF') return { w: buf.readUInt16LE(6), h: buf.readUInt16LE(8) };
  // WebP
  if (buf.slice(0, 4).toString() === 'RIFF' && buf.slice(8, 12).toString() === 'WEBP') {
    const kind = buf.slice(12, 16).toString();
    if (kind === 'VP8X') return { w: 1 + buf.readUIntLE(24, 3), h: 1 + buf.readUIntLE(27, 3) };
    if (kind === 'VP8L') { const b = buf.readUInt32LE(21); return { w: 1 + (b & 0x3fff), h: 1 + ((b >> 14) & 0x3fff) }; }
    if (kind === 'VP8 ') return { w: buf.readUInt16LE(26) & 0x3fff, h: buf.readUInt16LE(28) & 0x3fff };
  }
  // JPEG
  if (buf[0] === 0xff && buf[1] === 0xd8) {
    let i = 2;
    while (i < buf.length) {
      if (buf[i] !== 0xff) { i++; continue; }
      const marker = buf[i + 1];
      const len = buf.readUInt16BE(i + 2);
      if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
        return { w: buf.readUInt16BE(i + 7), h: buf.readUInt16BE(i + 5) };
      }
      i += 2 + len;
    }
  }
  return null;
}

const MIME = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp' };
function sniffExt(buf) {
  if (buf.readUInt32BE(0) === 0x89504e47) return 'png';
  if (buf[0] === 0xff && buf[1] === 0xd8) return 'jpg';
  if (buf.slice(0, 3).toString() === 'GIF') return 'gif';
  if (buf.slice(8, 12).toString() === 'WEBP') return 'webp';
  return 'png';
}

async function fetchImage(post, src, dir, idx) {
  let buf;
  if (src.startsWith(post.site + '/')) {
    const local = path.join(ROOT, 'source', decodeURIComponent(src.slice(post.site.length)));
    if (fs.existsSync(local)) buf = fs.readFileSync(local);
  }
  if (!buf) {
    const res = await fetch(src, { redirect: 'follow' });
    if (!res.ok) throw new Error(`HTTP ${res.status} for ${src}`);
    buf = Buffer.from(await res.arrayBuffer());
  }
  const ext = sniffExt(buf);
  const file = path.join(dir, `${String(idx).padStart(2, '0')}.${ext}`);
  fs.writeFileSync(file, buf);
  return { file, ext, mime: MIME[ext], size: imageSize(buf), bytes: buf.length };
}

// ---------- page scripts (fed to `agent-browser eval --stdin`) ----------

const B64_UTF8 = 'const b64=(s)=>{const u=new TextEncoder().encode(s);let b="";for(let i=0;i<u.length;i+=0x8000)b+=String.fromCharCode(...u.subarray(i,i+0x8000));return btoa(b);};';
const B64_FILE = 'const toFile=(im)=>{const bin=atob(im.b64);const u8=new Uint8Array(bin.length);for(let i=0;i<bin.length;i++)u8[i]=bin.charCodeAt(i);return new File([u8],im.name,{type:im.mime});};';

const embedImages = (images) => images.map((im) => ({
  src: im.src, ext: im.ext, mime: im.mime, name: path.basename(im.file),
  b64: fs.readFileSync(im.file).toString('base64'),
}));

// 昇腾社区 blog — pure API, run inside any logged-in https://www.hiascend.com tab.
// Mirrors the site's own Markdown-editor submit (editorType 2): images are uploaded to
// fileserver.developer.huaweicloud.com first (the server refuses to "转储" hot-linked images,
// code 5008), then img/link URLs become cid:pic_N / cid:link_N with pictureList/hrefList,
// and title/content/mdContent are base64(UTF-8). CSRF: each response's `next-token` header
// is the x-csrf-token for the next write.
function ascendApiScript({ title, md, html, images, section, tags, type, notify, publish, draftId, topicId }) {
  const P = { title, md, html, images: embedImages(images), section, tags, type, notify, publish, draftId: draftId || null, topicId: topicId || null };
  return `(async()=>{${B64_UTF8}${B64_FILE}
const P=${JSON.stringify(P)};
if(location.hostname!=='www.hiascend.com') return {ok:false,error:'run this in a www.hiascend.com tab'};
const BASE='/ascendgateway/ascendservice';let token='';
const api=async(method,p,body)=>{const h={locale:'zh-cn'};if(method!=='GET'){h['content-type']='application/json';if(token)h['x-csrf-token']=token;}
  const r=await fetch(BASE+p,{method,credentials:'include',headers:h,body:body===undefined?undefined:JSON.stringify(body)});
  const nt=r.headers.get('next-token');if(nt)token=nt;try{return await r.json();}catch{return {code:r.status};}};
const ok=(j)=>j&&j.code===200&&j.success!==false&&!(j.data&&j.data.error_code&&j.data.error_code!=='HD.65100000');
const user=await api('GET','/user/getUserInfo?lang=zh');
if(!user||!user.data||!(user.data.userName||user.data.nickName||user.data.uid)) return {ok:false,error:'not logged in to hiascend.com — log in in Chrome first',resp:user};
const flat=(a)=>(a||[]).flatMap(x=>[x,...flat(x.childforums)]);
const secs=flat((await api('GET','/devCenter/bbs/servlet/get-section-list')).data.result).filter(x=>x.zidName==='博客'&&x.name!=='全部');
const sec=secs.find(x=>x.name===P.section);
if(!sec) return {ok:false,error:'unknown blog section: '+P.section,options:secs.map(x=>x.name)};
const tl=(await api('GET','/devCenter/bbs/user/get-tag-list')).data.result;
const tagIds=P.tags.map(t=>(tl.find(x=>x.tagName===t)||{}).id);
if(tagIds.some(x=>!x)) return {ok:false,error:'unknown tags: '+P.tags.filter((t,i)=>!tagIds[i]).join(', '),options:tl.map(x=>x.tagName)};
const doc=new DOMParser().parseFromString(P.html,'text/html');let md=P.md;const uploaded={};
for(const im of P.images){
  const a=await api('GET','/devCenter/bbs/user/get-file-server-auth-code?filePostfix='+im.ext+'&scene=1');
  if(!ok(a)||!a.data.result) return {ok:false,error:'get-file-server-auth-code failed',resp:a};
  const fd=new FormData();fd.set('fileCount','1');fd.set('file',toFile(im));fd.set('authCode',a.data.result);
  const r=await (await fetch('https://fileserver.developer.huaweicloud.com/FileServer/uploadFile',{method:'POST',body:fd})).json().catch(e=>({error:String(e)}));
  const info=r&&r.result&&r.result.resultCode==='0'&&r.result.UploadFileRsp.fileInfoList[0];
  if(!info) return {ok:false,error:'image upload failed: '+im.src,resp:r};
  uploaded[im.src]=info.fileDestUlr;md=md.split(im.src).join(info.fileDestUlr);
}
doc.querySelectorAll('img').forEach(e=>{const s=e.getAttribute('src');if(uploaded[s])e.setAttribute('src',uploaded[s]);});
const pics=[],links=[];
doc.querySelectorAll('img').forEach(e=>{const s=e.getAttribute('src');if(!s)return;if(!/^https?:\\/\\/./.test(s)){e.remove();return;}
  const n='pic_'+pics.length;pics.push({fileName:n,filePath:s,fileType:0,filePathType:0});e.setAttribute('src','cid:'+n);});
// 昇腾's publish-time validator (submit-topic) rejects an href containing '@' and any URL off
// its whitelist, though save-topic-draft accepts both. Those links are unwrapped to "text（url）"
// so the URL stays readable to a human; the rest become cid:link_N.
const ALLOW=/(^|\\.)(hiascend\\.com|huawei\\.com)$/;
const rejected=(h)=>{try{return h.includes('@')||!ALLOW.test(new URL(h).hostname);}catch{return true;}};
doc.querySelectorAll('a').forEach(e=>{const h=e.getAttribute('href');if(!h)return;
  if(!/^https?:\\/\\/./.test(h)){e.replaceWith(...e.childNodes);return;}
  if(rejected(h)){const t=(e.textContent||'').trim();const rep=(t&&t!==h)?t+'（'+h+'）':h;
    e.replaceWith(document.createTextNode(rep));md=md.split('['+t+']('+h+')').join(rep);return;}
  const n='link_'+links.length;links.push({title:'',href:h,name:n});e.setAttribute('href','cid:'+n);});
pics.forEach(p=>{md=md.split(p.filePath).join('cid:'+p.fileName);});
links.forEach(l=>{md=md.split('('+l.href+')').join('(cid:'+l.name+')');});
let postId=null;
if(P.topicId){const d=await api('GET','/devCenter/bbs/user/topic/get-topic-detail-v2?topicId='+P.topicId);
  postId=((d.data||{}).result||{}).postId;
  if(!postId) return {ok:false,step:'get-post-id',resp:d};}
const body={...(P.draftId?{topicId:P.draftId}:{}),...(P.topicId?{topicId:P.topicId,postId:postId}:{}),topicClassIds:[],topicTags:tagIds,title:b64(P.title),
  topicAdditionalOption:{acceptPostNotice:P.notify?1:0,anonymous:0,postDisplayDesc:0},anonymous:0,
  content:b64(doc.body.innerHTML),mdContent:b64(md),
  pictureList:pics.map(p=>({...p,filePath:encodeURI(p.filePath)})),videoList:[],
  hrefList:links.map(l=>({...l,href:encodeURI(l.href)})),
  isSubmitTopic:P.publish?'1':'0',editorType:2,submitFrom:'1',sectionId:sec.fid,
  articleType:{'原创':'original','转载':'repost','翻译':'translation'}[P.type]||'original',isDisclaimerChecked:false};
const res=await api('POST','/devCenter/bbs/user/topic/'+(P.topicId?'edit-post':(P.publish?'submit-topic':'save-topic-draft')),body);
const out={ok:ok(res),mode:P.publish?'publish':'draft',section:sec.name,sectionId:sec.fid,tags:P.tags,images:Object.keys(uploaded).length,resp:res};
if(out.ok&&P.topicId){out.mode='edit';out.postId=postId;out.url=location.origin+'/developer/blog/details/'+P.topicId;}
if(out.ok&&P.publish&&!P.topicId&&res.data&&res.data.topicId)out.url=location.origin+'/developer/blog/details/'+res.data.topicId;
if(out.ok&&!P.publish&&!P.topicId){out.draftId=res.data&&res.data.topicId;out.editUrl=location.origin+'/developer/blog/post-topic?sectionId='+sec.fid+'&topicId='+out.draftId;const d=await api('GET','/devCenter/bbs/user/topic/get-topic-draft-list-v2');out.drafts=((d.data||{}).result||[]).map(x=>({id:x.draftId||x.id||x.topicId,title:x.title,time:x.updateTime||x.createTime}));}
return out;
})()`;
}

// ModelScope 研习社 — pure API, run inside any logged-in https://modelscope.cn tab.
// Images (and the cover) go to resources.modelscope.cn via /v1/rm/uploadUrl → OSS PUT →
// /v1/rm/downloadUrl (hot-linked images render as broken in its editor). The body is stored as
// the editor's JsonML, produced by the site's own markdown→JsonML serializer (pulled out of its
// webpack bundle, see below), so the article stays editable in ModelScope's editor.
// Writes need X-CSRF-TOKEN = csrf_token cookie. Flow mirrors the UI: POST /v1/articles (draft)
// → PUT /v1/articles (简介/封面/所有者/标签) → PUT /v1/articles/{id}/publish.
const MS_SERIALIZER_MODULE = 606488; // umi.js module with `var ht=function(){…createSerializer…}`; searched for if it moves

function modelscopeApiScript({ title, md, description, domains, images, cover, publish, articleId }) {
  const fit = (s) => (s && s.w ? (s.w > 820 ? { w: 820, h: Math.round((s.h * 820) / s.w) } : s) : null);
  const P = {
    title, md, description, domains, publish, articleId: articleId || null,
    images: embedImages(images).map((im, i) => ({ ...im, fit: fit(images[i].size) })),
    cover: embedImages([cover])[0],
  };
  return `(async()=>{${B64_FILE}
const P=${JSON.stringify(P)};
if(location.hostname!=='modelscope.cn') return {ok:false,error:'run this in a modelscope.cn tab'};
const csrf=decodeURIComponent((document.cookie.match(/\\bcsrf_token=([^;]*)/)||[])[1]||'');
const api=async(method,p,{json,form}={})=>{const h={'x-modelscope-accept-language':'zh_CN'};if(method!=='GET'&&csrf)h['X-CSRF-TOKEN']=csrf;let body;
  if(json){h['Content-Type']='application/json';body=JSON.stringify(json);}
  if(form){body=new FormData();for(const [k,v] of Object.entries(form))body.append(k,v);}
  const r=await fetch('/api'+p,{method,credentials:'include',headers:h,body});try{return await r.json();}catch{return {Code:r.status};}};
const ok=(j)=>j&&j.Code===200&&j.Success!==false;
const me=await api('GET','/v1/users/login/info');
if(!ok(me)||!me.Data||!me.Data.Name) return {ok:false,error:'not logged in to modelscope.cn — log in in Chrome first',resp:me};
const upload=async(im)=>{const u=await api('POST','/v1/rm/uploadUrl',{json:{FileName:Date.now()+'-'+im.name,Type:'RACE_IMAGE'}});
  if(!ok(u)||!u.Data.UploadUrl) throw new Error('uploadUrl failed: '+JSON.stringify(u).slice(0,300));
  const put=await fetch(u.Data.UploadUrl,{method:'PUT',headers:{'Content-Type':'application/octet-stream','x-oss-meta-author':'aliy'},body:toFile(im)});
  if(!put.ok) throw new Error('OSS PUT failed: '+put.status);
  const d=await api('POST','/v1/rm/downloadUrl',{json:{FileUrl:u.Data.UploadUrl.split('?')[0],Type:'RACE_IMAGE'}});
  if(!ok(d)||!d.Data.DownloadUrl) throw new Error('downloadUrl failed: '+JSON.stringify(d).slice(0,300));
  return d.Data.DownloadUrl.split('?')[0];};
let md=P.md;const uploaded={};let coverUrl;
try{for(const im of P.images){uploaded[im.src]=await upload(im);md=md.split(im.src).join(uploaded[im.src]);}coverUrl=await upload(P.cover);}
catch(e){return {ok:false,error:String(e.message||e)};}
// The page CSP forbids eval, so: re-run the module factory with a proxied webpack require that
// captures the plugin config handed to createSerializer, then build our own serializer from it.
let req;window.webpackChunk.push([[Symbol('crosspost')],{},(r)=>{req=r;}]);
const isSer=(f)=>{try{const s=f.toString();return s.includes('var ht=function(){')&&s.includes('markdownToValue');}catch{return false;}};
let fac=req&&req.m[${MS_SERIALIZER_MODULE}];
if(!fac||!isSer(fac)) fac=req&&Object.values(req.m).find(isSer);
if(!fac) return {ok:false,error:'ModelScope markdown serializer not found in webpack modules (site changed?)'};
const src=fac.toString();
const v=(src.match(/var ht=function\\(\\)\\{[^}]*?return\\s*\\(0,(\\w+)\\.createSerializer\\)/)||[])[1];
const sid=v&&(src.match(new RegExp('[,\\\\s]'+v+'=n\\\\((\\\\d+)\\\\)'))||[])[1];
if(!sid) return {ok:false,error:'could not locate createSerializer module'};
let captured;
const fakeReq=new Proxy(req,{apply(t,th,a){const m=t.apply(th,a);if(String(a[0])!==sid)return m;
  return new Proxy(m,{get(o,k){return k==='createSerializer'?((cfg)=>{captured=cfg;return o.createSerializer(cfg);}):o[k];}});}});
const mod={exports:{}};fac(mod,mod.exports,fakeReq);
for(const k of Object.keys(mod.exports)){if(captured)break;try{const f=mod.exports[k];if(typeof f==='function'&&/valueToHTML/.test(f.toString()))f('x');}catch{}}
if(!captured) return {ok:false,error:'could not capture serializer config'};
const ser=req(sid).createSerializer(captured);
const jml=ser.valueToJsonML(await ser.markdownToValue(md));
const fits={};P.images.forEach(im=>{if(im.fit)fits[uploaded[im.src]]=im.fit;});
(function walk(n){if(!Array.isArray(n))return;if(n[0]==='img'&&n[1]&&fits[n[1].src]){n[1].width=fits[n[1].src].w;n[1].height=fits[n[1].src].h;}n.forEach(walk);})(jml);
const trim=(t,n)=>{t=t.trim();if(t.length<=n)return t;const cut=t.slice(0,n-1);
  const stop=Math.max(...['。','！','？','；','.','!','?',';'].map(c=>cut.lastIndexOf(c)));
  return stop>n*0.6?cut.slice(0,stop+1):cut+'…';};
const desc=trim(P.description,200);
const base=()=>({Type:2,IsCourse:0,GmtUpdated:Math.floor(Date.now()/1000),Title:P.title,ContentDraft:JSON.stringify(jml)});
let id=P.articleId;
if(!id){const c=await api('POST','/v1/articles',{form:{...base(),Domains:'[]',Subjects:'[]'}});
  if(!ok(c)||!c.Data||!c.Data.Id) return {ok:false,step:'create',resp:c};id=c.Data.Id;}
const u=await api('PUT','/v1/articles',{form:{...base(),Id:id,Description:desc,ImageUrl:coverUrl,Path:me.Data.Name,
  Domains:JSON.stringify(P.domains),Subjects:'[]',RelatedModel:'[]',RelatedDataset:'[]',RelatedPaper:'[]',RelatedStudio:'[]'}});
if(!ok(u)) return {ok:false,step:'update',id,resp:u};
const out={ok:true,mode:P.publish?'publish':'draft',id,owner:me.Data.Name,images:Object.keys(uploaded).length,cover:coverUrl,
  editUrl:location.origin+'/learn/edit/'+id,url:location.origin+'/learn/'+id};
if(P.publish){const pub=await api('PUT','/v1/articles/'+id+'/publish',{json:{}});out.ok=ok(pub);out.publishResp=pub;}
return out;
})()`;
}

// ---------- cover ----------

function makeCover(post, file) {
  const py = path.join(SKILL_DIR, 'scripts/make_cover.py');
  execFileSync('python3', [py, file, post.title, post.categories[0] || '', post.site.replace(/^https?:\/\//, '')], { stdio: 'inherit' });
  return { file, ext: 'png', mime: 'image/png', size: imageSize(fs.readFileSync(file)), generated: true };
}

// ---------- commands ----------

async function prepare(slug, opts) {
  const post = loadPost(slug);
  const dir = path.join(OUT, slug);
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(path.join(dir, 'images'), { recursive: true });

  const md = cleanMarkdown(post);
  fs.writeFileSync(path.join(dir, 'article.md'), md);

  const images = [];
  const re = /!\[([^\]]*)\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g;
  let m, i = 1;
  while ((m = re.exec(md))) {
    if (images.some((x) => x.src === m[2])) continue;
    try {
      const got = await fetchImage(post, m[2], path.join(dir, 'images'), i++);
      images.push({ src: m[2], alt: m[1], ...got });
    } catch (e) {
      console.warn(`! image skipped: ${m[2]} (${e.message})`);
    }
  }

  // cover: --cover > front-matter cover > first image ≥ 400×220 > generated title card
  const okSize = (s) => s && s.w > 400 && s.h > 220;
  let cover = null;
  const coverSrc = opts.cover || (post.cover && (post.cover.startsWith('/') ? post.site + post.cover : post.cover));
  if (coverSrc) {
    if (fs.existsSync(coverSrc)) {
      const buf = fs.readFileSync(coverSrc); const ext = sniffExt(buf);
      cover = { file: path.resolve(coverSrc), ext, mime: MIME[ext], size: imageSize(buf) };
    } else cover = await fetchImage(post, coverSrc, dir, 0);
  }
  if (!cover || !okSize(cover.size)) cover = images.find((x) => okSize(x.size)) || null;
  if (!cover) cover = makeCover(post, path.join(dir, 'cover.png'));
  else { const dst = path.join(dir, `cover.${cover.ext}`); fs.copyFileSync(cover.file, dst); cover = { ...cover, file: dst }; }

  const meta = {
    slug, title: post.title, description: post.description, url: post.url,
    tags: post.tags, categories: post.categories, crosspost: post.crosspost,
    cover: { file: cover.file, ext: cover.ext, mime: cover.mime, size: cover.size, generated: !!cover.generated },
    images: images.map((x) => ({ src: x.src, alt: x.alt, file: x.file, ext: x.ext, mime: x.mime, size: x.size })),
    already: readLog()[slug] || {},
  };
  fs.writeFileSync(path.join(dir, 'meta.json'), JSON.stringify(meta, null, 2) + '\n');
  console.log(JSON.stringify({ dir, ...meta, images: images.length }, null, 2));
}

// Load .crosspost-out/<slug>/ (running prepare first if needed).
async function loadPrepared(slug) {
  const dir = path.join(OUT, slug);
  if (!fs.existsSync(path.join(dir, 'meta.json'))) {
    const log = console.log; console.log = () => {};
    try { await prepare(slug, {}); } finally { console.log = log; }
  }
  const meta = JSON.parse(fs.readFileSync(path.join(dir, 'meta.json'), 'utf8'));
  const md = fs.readFileSync(path.join(dir, 'article.md'), 'utf8');
  return { dir, meta, md };
}

function list() {
  const log = readLog();
  const rows = fs.readdirSync(POSTS).filter((f) => f.endsWith('.md')).map((f) => {
    const p = loadPost(f.replace(/\.md$/, ''));
    const done = log[p.slug] || {};
    return {
      slug: p.slug,
      date: (p.raw.match(/^date:\s*["']?([\d-]+)/m) || [])[1],
      crosspost: p.crosspost,
      ...Object.fromEntries(PLATFORMS.map((k) => [k, done[k] ? `${done[k].status} ${done[k].url}` : '—'])),
      title: p.title.slice(0, 40),
    };
  }).sort((a, b) => (a.date < b.date ? 1 : -1));
  console.table(rows);
}

function record(slug, platform, status, url, note) {
  if (!PLATFORMS.includes(platform)) die(`platform must be one of ${PLATFORMS.join(', ')}`);
  if (!['draft', 'published'].includes(status)) die('status must be draft or published');
  loadPost(slug);
  const log = readLog();
  log[slug] = log[slug] || {};
  log[slug][platform] = { status, url, at: new Date().toISOString().slice(0, 19).replace('T', ' '), ...(note ? { note } : {}) };
  writeLog(log);
  console.log(`✓ recorded ${slug} → ${platform}: ${status} ${url}`);
}

const USAGE = `usage:
  crosspost.mjs list
  crosspost.mjs prepare <slug> [--cover <path>]
  crosspost.mjs ascend <slug> --section <博客版块> --tags <t1,t2,..≤5> [--type 原创|转载|翻译] [--no-notify] [--draft-id <tmp-…>] [--topic-id <已发布帖子 id>] [--publish] [--update]
  crosspost.mjs modelscope <slug> [--tags <t1,t2,..>] [--desc <简介≤200>] [--id <已有文章Id>] [--publish] [--update]
  --update: 改这篇文章在该平台已经发出去的那一份，id 从 published.json 里读，不用手填
  crosspost.mjs record <slug> <ascend|modelscope> <draft|published> <url> [note]
The ascend/modelscope commands print a page script: pipe it into \`agent-browser eval --stdin\` in a logged-in tab.`;
const [cmd, ...args] = process.argv.slice(2);
const flag = (name) => { const i = args.indexOf(name); if (i < 0) return undefined; const v = args[i + 1]; args.splice(i, 2); return v; };
const bool = (name) => { const i = args.indexOf(name); if (i < 0) return false; args.splice(i, 1); return true; };
const listArg = (v) => (Array.isArray(v) ? v.map(String) : String(v || '').split(/[,，]/)).map((x) => x.trim()).filter(Boolean);
// Optional per-post defaults in front-matter:
//   crosspost: { ascend: { section: Ascend C, tags: [..], type: 原创 }, modelscope: { tags: [..], desc: .. } }
//   crosspost: false              # never cross-post this post
// --update: recover the live id for <slug> on <platform> from published.json.
// Ascend keeps it in the URL (/developer/blog/details/<topicId>), ModelScope in /posts/<id>.
const liveId = (slug, platform) => {
  const rec = (readLog()[slug] || {})[platform];
  if (!rec) die(`${slug}: published.json has no ${platform} entry yet — publish it first, or pass the id explicitly`);
  if (rec.status !== 'published')
    die(`${slug}: the ${platform} entry is a ${rec.status}, not published — use --draft-id/--id for drafts`);
  const m = String(rec.url || '').match(platform === 'ascend' ? /\/details\/(\w+)/ : /\/(?:posts|learn)\/(\d+)/);
  if (!m) die(`${slug}: cannot read the ${platform} id out of ${rec.url}`);
  return m[1];
};

const platformDefaults = (meta, platform) => {
  if (meta.crosspost === false || (meta.crosspost && meta.crosspost[platform] === false))
    die(`${meta.slug}: front-matter says crosspost: false for ${platform}`);
  return (meta.crosspost && typeof meta.crosspost[platform] === 'object' && meta.crosspost[platform]) || {};
};
if (cmd === 'list') list();
else if (cmd === 'prepare') { const cover = flag('--cover'); if (!args[0]) die(USAGE); await prepare(args[0], { cover }); }
else if (cmd === 'ascend') {
  let section = flag('--section'); let tags = listArg(flag('--tags')); let type = flag('--type');
  const notify = !bool('--no-notify'); const publish = bool('--publish'); const draftId = flag('--draft-id');
  const update = bool('--update'); let topicId = flag('--topic-id');
  if (!args[0]) die(USAGE);
  if (update) topicId = topicId || liveId(args[0], 'ascend');
  const { meta, md } = await loadPrepared(args[0]);
  const fm = platformDefaults(meta, 'ascend');
  section = section || fm.section; tags = tags.length ? tags : listArg(fm.tags); type = type || fm.type || '原创';
  if (!section || !tags.length) die('ascend needs --section and --tags (or crosspost.ascend.section/tags in front-matter)\n' + USAGE);
  if (tags.length > 5) die('昇腾 allows at most 5 tags');
  process.stdout.write(ascendApiScript({ title: meta.title, md, html: marked.parse(md), images: meta.images, section, tags, type, notify, publish, draftId, topicId }));
}
else if (cmd === 'modelscope') {
  const tags = flag('--tags'); const desc = flag('--desc'); const publish = bool('--publish');
  const update = bool('--update'); let id = flag('--id');
  if (!args[0]) die(USAGE);
  if (update) id = id || liveId(args[0], 'modelscope');
  const { meta, md } = await loadPrepared(args[0]);
  const fm = platformDefaults(meta, 'modelscope');
  const description = desc || fm.desc || meta.description || meta.title;
  const domains = tags ? listArg(tags) : fm.tags ? listArg(fm.tags) : meta.tags;
  process.stdout.write(modelscopeApiScript({ title: meta.title, md, description, domains, images: meta.images, cover: meta.cover, publish: publish || update, articleId: id }));
}
else if (cmd === 'record') { if (args.length < 4) die(USAGE); record(...args); }
else die(USAGE);
