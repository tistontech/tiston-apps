'use strict';
// The app list lives in apps.json, so new apps appear without a Play Store update.
const NEW_DAYS = 30;
const SITE = 'https://tistontech.github.io/tiston-apps/';
// The Android app serves these pages from its own bundled copy under this address.
const IN_APP = location.hostname === 'appassets.androidplatform.net';
let data = { apps: [], spotlight: [] };
let loaded = false;
let category = 'All';
let homeScroll = 0;
let lastRaw = '';

const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const isPlay = u => /^https:\/\/play\.google\.com\/store\/apps\/details\?id=[\w.]+/.test(u || '');
const isNew = a => a.added && Date.now() - new Date(a.added) < NEW_DAYS * 864e5;

function button(a, label) {
  return isPlay(a.play)
    ? `<a class="get" href="${esc(a.play)}" target="_blank" rel="noopener" aria-label="Download ${esc(a.name)} on Google Play">${label}</a>`
    : '<span class="get soon">Coming Soon</span>';
}

function card(a) {
  return `<article class="card">
    <img class="logo" src="${esc(a.logo)}" alt="" loading="lazy" width="400" height="400">
    ${isNew(a) ? '<span class="new">New</span>' : ''}
    <h3><a href="#/app/${encodeURIComponent(a.id)}">${esc(a.name)}</a></h3>
    <p>${esc(a.short)}</p>
    ${button(a, 'Download')}
  </article>`;
}

const group = (title, list) => list.length ? `<section><h2>${title}</h2><div class="grid">${list.map(card).join('')}</div></section>` : '';

function home() {
  const q = $('q').value.trim().toLowerCase();
  const cats = ['All', ...new Set(data.apps.map(a => a.category))];
  if (!cats.includes(category)) category = 'All';
  const list = data.apps.filter(a => (category === 'All' || a.category === category) &&
    [a.name, a.short, a.full, a.category].join(' ').toLowerCase().includes(q));
  const live = list.filter(a => isPlay(a.play));
  const soon = list.filter(a => !isPlay(a.play));
  const plain = !q && category === 'All';
  $('view').innerHTML = `<nav class="chips" aria-label="Categories">${cats.map(c =>
    `<button type="button" class="chip" data-cat="${esc(c)}" aria-pressed="${c === category}">${esc(c)}</button>`).join('')}</nav>
    ${list.length ? '' : '<p class="msg">No apps found. Try another name or category.</p>'}
    ${group('Our apps', live)}
    ${plain && data.spotlight?.length ? `<section><h2>Spotlight</h2><div class="spot">${data.spotlight.map(s =>
      `<div><video src="${esc(s.video)}" poster="${esc(s.poster)}" controls playsinline preload="none"></video><a href="#/app/${encodeURIComponent(s.app)}">${esc(s.title)}</a></div>`).join('')}</div></section>` : ''}
    ${group('Coming soon', soon)}
    ${plain ? '<img class="banner" src="media/banner.jpg" alt="TISTON Technologies" loading="lazy" width="1200" height="675">' : ''}`;
}

function detail(a) {
  const live = isPlay(a.play);
  const facts = [
    ['Size', a.size ? `${a.size} MB` : live ? 'See Google Play' : ''],
    ['Version', a.version],
    ['Category', a.category],
    ['Price', live ? 'Free' : '']
  ].filter(f => f[1]);
  const similar = data.apps.filter(x => x.id !== a.id && x.category === a.category).slice(0, 4);
  $('view').innerHTML = `<a class="back" href="#/">‹ All apps</a>
    <div class="panel">
      <div class="top"><img src="${esc(a.logo)}" alt=""><div><h1>${esc(a.name)}</h1><p>${esc(a.short)}</p></div></div>
      <dl class="facts">${facts.map(f => `<div><dt>${f[0]}</dt><dd>${esc(f[1])}</dd></div>`).join('')}</dl>
      ${button(a, 'Download on Google Play')}
      <button type="button" class="share" data-share="${esc(a.id)}">Share this app</button>
    </div>
    ${a.screenshots?.length ? `<div class="panel"><h2>Screenshots</h2><div class="shots">${a.screenshots.map(s => `<img src="${esc(s)}" alt="" loading="lazy">`).join('')}</div></div>` : ''}
    <div class="panel"><h2>About this app</h2><p class="full">${esc(a.full || a.short)}</p></div>
    ${a.features?.length ? `<div class="panel"><h2>Features</h2><ul class="feat">${a.features.map(f => `<li>${esc(f)}</li>`).join('')}</ul></div>` : ''}
    ${similar.length ? `<div class="more">${group('Similar apps', similar)}</div>` : ''}`;
}

function about() {
  $('view').innerHTML = `<a class="back" href="#/">‹ All apps</a>
    <div class="panel about">
      <img src="icons/icon-512.png" alt="" width="96" height="96">
      <h1>TISTON Technologies</h1>
      <a class="contact" href="mailto:intor.kol@gmail.com?subject=TISTON%20Apps%20-%20Contact"><b>Contact Us</b><span>intor.kol@gmail.com</span></a>
    </div>`;
}

const onHome = () => !/^#\/(app\/|about$)/.test(location.hash);

function route() {
  if (location.hash === '#/about') { about(); scrollTo(0, 0); return; }
  if (!loaded) return;
  const m = location.hash.match(/^#\/app\/(.+)$/);
  let id = '';
  try { id = m ? decodeURIComponent(m[1]) : ''; } catch { /* malformed link */ }
  const a = data.apps.find(x => x.id === id);
  if (a) { detail(a); scrollTo(0, 0); }
  else if (m) $('view').innerHTML = '<a class="back" href="#/">‹ All apps</a><p class="msg">This app is no longer listed.</p>';
  else { home(); scrollTo(0, homeScroll); }
}

async function load(url = 'apps.json') {
  try {
    const r = await fetch(url, { cache: 'no-cache' });
    if (!r.ok) throw new Error(r.status);
    const raw = await r.text();
    if (raw === lastRaw) return;
    data = JSON.parse(raw);
    lastRaw = raw;
    if (loaded && onHome()) homeScroll = scrollY;
    loaded = true;
    route();
  } catch {
    if (!loaded) $('view').innerHTML = '<p class="msg">Could not load the apps. Check your internet connection.<br><button type="button" class="chip" data-retry>Try again</button></p>';
  }
}

let toastTimer;
function toast(t) {
  $('toast').textContent = t;
  $('toast').style.display = 'block';
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { $('toast').style.display = 'none'; }, 2400);
}

document.addEventListener('click', async e => {
  const cat = e.target.closest('[data-cat]');
  if (cat) {
    category = cat.dataset.cat;
    const x = document.querySelector('.chips').scrollLeft;
    home();
    document.querySelector('.chips').scrollLeft = x;
    return;
  }
  if (e.target.closest('[data-retry]')) return refresh();
  if (e.target.closest('.card h3 a')) { if (onHome()) homeScroll = scrollY; return; }
  if (e.target.closest('footer a[href="#/about"]') && onHome()) homeScroll = scrollY;
  const sh = e.target.closest('[data-share]');
  if (sh) {
    const a = data.apps.find(x => x.id === sh.dataset.share);
    const url = isPlay(a.play) ? a.play : `${SITE}#/app/${encodeURIComponent(a.id)}`;
    if (IN_APP) { location.href = 'share://send?text=' + encodeURIComponent(`${a.name} - ${a.short}\n${url}`); return; }
    try {
      if (navigator.share) await navigator.share({ title: a.name, text: `${a.name} - ${a.short}`, url });
      else { await navigator.clipboard.writeText(url); toast('Link copied'); }
    } catch (err) { if (err.name !== 'AbortError') toast(url); }
  }
});
$('q').addEventListener('input', () => {
  homeScroll = 0;
  if (!onHome()) location.hash = '#/'; else if (loaded) home();
});
addEventListener('hashchange', route);
if (location.hash === '#/about') route();
// In the Android app the saved list shows first, then this asks for the online list.
const refresh = () => load(IN_APP ? 'apps.json?fresh=1' : 'apps.json');
// Check for new apps whenever the user returns to the app.
document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh(); });
addEventListener('online', refresh);
load().then(() => { if (IN_APP) refresh(); });
if (!IN_APP && 'serviceWorker' in navigator) navigator.serviceWorker.register('sw.js');
