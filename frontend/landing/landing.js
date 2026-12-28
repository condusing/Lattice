(function(){'use strict';
const land=document.getElementById('landing-page'),workspace=document.getElementById('workbench-layout'),legal=document.getElementById('legal');

// Landing motion: the hero loads in with a kinetic headline over a living
// canvas lattice (frontend/landing/hero-lattice.js, landing-story.js,
// frontend/styles/landing-motion.css); the sections below build in as they
// scroll into view through the shared runtime (frontend/runtime/motion.js).
// This file only routes between the landing, guide, legal pages and the
// workbench, and drives the FAQ cards.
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
// FAQ cards are native <details>. data-faq-default on .ld-faq-list is the one
// switch for their starting state: "collapsed" (question only) or "open".
// Opening and closing animate the answer's height unless the reader asks
// for reduced motion; without script the cards still toggle natively.
function setupFaq(){
  const list=document.querySelector('.ld-faq-list');if(!list)return;
  const startOpen=list.dataset.faqDefault==='open';
  const still=window.matchMedia?window.matchMedia('(prefers-reduced-motion: reduce)'):{matches:true};
  for(const card of list.querySelectorAll('details.ld-faq-item')){
    card.open=startOpen;
    const sum=card.querySelector('summary'),ans=card.querySelector('.ld-faq-a');if(!sum||!ans)continue;
    sum.addEventListener('click',e=>{
      if(still.matches||typeof ans.animate!=='function')return;
      e.preventDefault();
      const closing=card.open&&!card.classList.contains('is-closing');
      const from=card.open?ans.getBoundingClientRect().height:0;
      if(card._faqAnim){card._faqAnim.cancel();card._faqAnim=null;}
      if(!card.open)card.open=true;
      card.classList.toggle('is-closing',closing);
      const to=closing?0:ans.scrollHeight;
      ans.classList.add('is-animating');
      const anim=ans.animate([{height:from+'px',opacity:closing?1:0},{height:to+'px',opacity:closing?0:1}],{duration:closing?180:240,easing:'cubic-bezier(.2,.8,.2,1)'});
      card._faqAnim=anim;
      anim.onfinish=()=>{card._faqAnim=null;ans.classList.remove('is-animating');if(closing){card.open=false;card.classList.remove('is-closing');}};
      anim.oncancel=()=>{ans.classList.remove('is-animating');};
    });
  }
}
setupFaq();
window.addEventListener('hashchange',route);route();
})();
