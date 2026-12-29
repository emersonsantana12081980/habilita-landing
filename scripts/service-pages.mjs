import {readFileSync} from 'node:fs';
import {services} from '../src/data/services.js';

function render(service) {
  const {slug,label,tag,intro,focus,body,faq}=service;
  const url='https://habilita-landing.vercel.app/'+slug;
  const title=label+' em Caçapava';
  const moto=slug==='cnh-moto-cacapava';
  const cover=moto?'aulas-moto.png':'hero-960.webp';
  const whatsapp='https://wa.me/5512996225250?text='+encodeURIComponent('Olá! Quero consultar horários e valores para '+title+'.');
  const schema=readFileSync('index.html','utf8').match(/<script type="application\/ld\+json">[\s\S]*?<\/script>/)[0];
  return `<!doctype html><html lang="pt-BR"><head>
  <meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${title} | HABILITA+</title><meta name="description" content="${intro}">
  <link rel="canonical" href="${url}"><meta property="og:url" content="${url}">
  <meta property="og:title" content="${title}"><meta property="og:description" content="${intro}">
  <meta property="og:image" content="https://habilita-landing.vercel.app/images/${cover}">
  <link rel="stylesheet" href="/servicos.css">${schema}</head>
  <body class="service-page">
  <header><div class="wrap"><a href="/" class="wordmark">HABILITA<b>+</b></a><a href="/aluno">Área do aluno ↗</a></div></header>
  <main><section class="svc-hero"><div class="wrap">
    <div><a href="/#servicos">← Todos os serviços</a><small>${tag}</small>
    <h1>${label} <span>em Caçapava</span></h1><p>${intro}</p>
    <a class="action" href="${whatsapp}">Consultar horários e valores ↗</a></div>
    <img src="/images/${slug.startsWith('aulas')?'ENCONTRO%20.png':cover}" alt="${moto?'Aulas de moto em Caçapava com Yamaha Fazer 150 manual e Honda PCX automática':'Veículo da Habilita+ em Caçapava'}">
  </div></section>
  <div class="wrap columns">
    <section><small>Aulas práticas · Caçapava e região</small><h2>${focus}</h2><p>${body}</p>
    <a class="action" href="${slug.startsWith('aulas')?'/habilitados':'/#pacotes'}">${slug.startsWith('aulas')?'Cadastro para habilitados':'Ver pacotes e valores'} →</a></section>
    <section><h2>Perguntas frequentes</h2>${faq.map(([q,a])=>`<details><summary>${q}</summary><p>${a}</p></details>`).join('')}</section>
  </div></main>
  <footer><div class="wrap"><strong>Outros serviços</strong>${services.filter(s=>s!==service).map(s=>`<a href="/${s.slug}">${s.label} →</a>`).join('')}<a href="/termos">Termos</a></div></footer>
  <a class="hb-whats" href="${whatsapp}">WhatsApp · (12) 99622-5250 ↗</a>
  </body></html>`;
}

export const servicePages={
  name:'habilita-services',
  configureServer(server){
    server.middlewares.use((req,res,next)=>{
      const service=services.find(s=>'/'+s.slug===req.url.split('?')[0]);
      if(!service)return next();
      res.setHeader('Content-Type','text/html; charset=utf-8');
      res.end(render(service));
    });
  },
  generateBundle(){
    for(const s of services)this.emitFile({type:'asset',fileName:s.slug+'.html',source:render(s)});
  }
};
