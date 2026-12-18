(function(){'use strict';
const land=document.getElementById('landing-page'),workspace=document.getElementById('workbench-layout'),legal=document.getElementById('legal');

// Landing motion: the hero loads in (CSS, frontend/styles/landing-motion.css)
// and carries a slowly drifting lattice of nodes behind its headline.
// Nothing below the hero animates on scroll.
function setupHeroAccent(){
  const hero=land.querySelector('.ld-hero');
  if(!hero||hero.querySelector('.ld-hero-accent'))return;
  const NS='http://www.w3.org/2000/svg';
  // Two loose layers of nodes around the headline; edges join near neighbours.
  const layers=[
    [[70,90],[190,40],[260,170],[120,250],[60,400],[210,360],[330,300],[880,70],[760,140],[940,220],[820,300],[700,250],[930,420],[790,440]],
    [[150,140],[300,80],[40,300],[260,470],[400,420],[860,170],[700,60],[960,330],[640,380],[860,500]]
  ];
  const svg=document.createElementNS(NS,'svg');
  svg.setAttribute('class','ld-hero-accent');svg.setAttribute('viewBox','0 0 1000 520');svg.setAttribute('preserveAspectRatio','xMidYMid slice');svg.setAttribute('aria-hidden','true');svg.setAttribute('focusable','false');
  layers.forEach((pts,li)=>{
    const g=document.createElementNS(NS,'g');g.setAttribute('class','ld-ha-layer ld-ha-layer-'+(li+1));
    pts.forEach((p,i)=>pts.forEach((q,j)=>{if(j<=i)return;const d=Math.hypot(p[0]-q[0],p[1]-q[1]);if(d>190)return;const l=document.createElementNS(NS,'line');l.setAttribute('x1',p[0]);l.setAttribute('y1',p[1]);l.setAttribute('x2',q[0]);l.setAttribute('y2',q[1]);l.setAttribute('class','ld-ha-edge');g.append(l);}));
    pts.forEach((p,i)=>{const c=document.createElementNS(NS,'circle');c.setAttribute('cx',p[0]);c.setAttribute('cy',p[1]);c.setAttribute('r',li?3:4);c.setAttribute('class','ld-ha-node');c.style.setProperty('--ha-delay',((i*0.37+li*0.9)%3).toFixed(2)+'s');g.append(c);});
    svg.append(g);
  });
  hero.prepend(svg);
}
setupHeroAccent();
const home=document.getElementById('home'),guide=document.getElementById('guide');
function isGuide(h){return h==='#guide'||/^#g-[\w-]+$/.test(h);}
let guideReady=false;
function buildGuide(){
  if(guideReady||!guide)return;guideReady=true;
  const toc=document.getElementById('gd-toc'),body=document.getElementById('gd-body'),filter=document.getElementById('gd-filter'),empty=document.getElementById('gd-empty');
  const secs=[...body.querySelectorAll('.gd-sec')];const links=new Map();
  const ol=document.createElement('ol');
  for(const sec of secs){const h=sec.querySelector('h2');if(!h)continue;const li=document.createElement('li'),a=document.createElement('a');a.href='#'+sec.id;a.textContent=h.textContent;li.append(a);
    const subs=[...sec.querySelectorAll('h3[id]')];if(subs.length){const sub=document.createElement('ol');for(const h3 of subs){const l=document.createElement('li'),b=document.createElement('a');b.href='#'+h3.id;b.textContent=h3.textContent;l.append(b);sub.append(l);}li.append(sub);}
    ol.append(li);links.set(sec.id,a);}
  toc.replaceChildren(ol);
  const setActive=id=>{links.forEach((a,k)=>{const on=k===id;a.classList.toggle('on',on);if(on&&toc.scrollWidth>toc.clientWidth+4)toc.scrollTo({left:a.offsetLeft-16,behavior:'smooth'});});};
  if('IntersectionObserver' in window){const io=new IntersectionObserver(es=>{const vis=es.filter(e=>e.isIntersecting).sort((a,b)=>a.boundingClientRect.top-b.boundingClientRect.top);if(vis[0])setActive(vis[0].target.id);},{rootMargin:'-70px 0px -65% 0px'});secs.forEach(s=>io.observe(s));}
  filter?.addEventListener('input',()=>{const q=filter.value.trim().toLowerCase();let shown=0;for(const sec of secs){const hit=!q||sec.textContent.toLowerCase().includes(q);sec.hidden=!hit;const a=links.get(sec.id);if(a)a.parentElement.hidden=!hit;if(hit)shown++;}empty.hidden=shown>0;});
}
// Terms and Privacy pages: #terms, #privacy, and their section anchors
// (#terms-…, #privacy-…). The text is generated from docs/TERMS.md and
// docs/PRIVACY.md by tools/build-legal.cjs.
function legalPage(h){const m=/^#(terms|privacy)(?:-[\w-]+)?$/.exec(h);return m&&legal?.querySelector('[data-legal-page="'+m[1]+'"]')?m[1]:null;}
function route(){const h=location.hash;const app=h==='#workbench';land.hidden=app;workspace.hidden=!app;if(app){window.scrollTo(0,0);document.title='Lattice — Research workspace';return;}
  const lp=legalPage(h);if(legal){legal.hidden=!lp;legal.querySelectorAll('[data-legal-page]').forEach(a=>{a.hidden=a.dataset.legalPage!==lp;});}land.classList.toggle('ld-in-legal',!!lp);
  if(lp){if(home)home.hidden=true;if(guide)guide.hidden=true;land.classList.remove('ld-in-guide');document.title=(lp==='terms'?'Terms of Service':'Privacy Policy')+' — Lattice';if(h==='#'+lp)window.scrollTo(0,0);else requestAnimationFrame(()=>document.getElementById(h.slice(1))?.scrollIntoView());return;}
  const g=isGuide(h);if(home)home.hidden=g;if(guide)guide.hidden=!g;land.classList.toggle('ld-in-guide',g);
  if(g){buildGuide();document.title='How to use Lattice';if(h==='#guide')window.scrollTo(0,0);else requestAnimationFrame(()=>{const t=document.getElementById(h.slice(1));if(t){t.closest('.gd-sec')?.removeAttribute('hidden');t.scrollIntoView();}});return;}
  document.title='Lattice — Research, in focus';if(h&&h!=='#home'){requestAnimationFrame(()=>document.getElementById(h.slice(1))?.scrollIntoView());}else window.scrollTo(0,0)}
window.addEventListener('hashchange',route);route();
})();
