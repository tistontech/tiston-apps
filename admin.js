'use strict';
const API = 'https://api.github.com';
const KEY = 'tiston_apps_admin';
const DEFAULT_CATS = ['Business', 'Communication', 'Education', 'Entertainment', 'Games', 'Health & Medical', 'Lifestyle', 'Productivity', 'Utilities & Tools'];
const $ = id => document.getElementById(id);

let conn = null;         // { owner, repo, token, branch }
let data = null;         // contents of apps.json
let baseSha = '';        // blob sha of apps.json when it was loaded
let editing = null;      // working copy of the app in the form
let isNewApp = false;
let dirty = false;
const files = new Map(); // repo path -> { blob, url } waiting to be uploaded

function el(tag, props = {}, ...kids) {
  const n = Object.assign(document.createElement(tag), props);
  n.append(...kids);
  return n;
}
const status = (t, bad) => { $('status').textContent = t; $('status').className = bad ? 'error' : ''; };
const src = path => files.get(path)?.url || path;
const packageOf = link => {
  try {
    const u = new URL(link);
    const id = u.searchParams.get('id') || '';
    return u.hostname === 'play.google.com' && /^\w+(\.\w+)+$/.test(id) ? id : '';
  } catch { return ''; }
};

/* ---------- GitHub ---------- */
async function gh(path, method = 'GET', body) {
  let r;
  try {
    r = await fetch(`${API}/repos/${encodeURIComponent(conn.owner)}/${encodeURIComponent(conn.repo)}${path}`, {
      method,
      cache: 'no-store',
      headers: { Authorization: `Bearer ${conn.token}`, Accept: 'application/vnd.github+json' },
      body: body && JSON.stringify(body)
    });
  } catch { throw new Error('No internet connection. Try again.'); }
  if (r.ok) return r.json();
  if (r.status === 401) throw new Error('The access token is wrong or has expired.');
  if (r.status === 403) throw new Error('This token cannot write. Give it "Contents: Read and write" permission.');
  if (r.status === 404) throw new Error('Not found. Check the username, repository name and token access.');
  throw new Error(`GitHub error ${r.status}. Try again.`);
}

const toBase64 = blob => new Promise((ok, no) => {
  const f = new FileReader();
  f.onload = () => ok(f.result.split(',')[1]);
  f.onerror = no;
  f.readAsDataURL(blob);
});

async function readList() {
  const f = await gh(`/contents/apps.json?ref=${encodeURIComponent(conn.branch)}`);
  const bytes = Uint8Array.from(atob(f.content.replace(/\s/g, '')), c => c.charCodeAt(0));
  return { sha: f.sha, json: JSON.parse(new TextDecoder().decode(bytes)) };
}

async function connect() {
  status('Connecting…');
  conn.branch = (await gh('')).default_branch;
  const f = await readList();
  data = f.json;
  baseSha = f.sha;
  $('login').hidden = true;
  status('');
  showList();
}

async function publish() {
  $('publish').disabled = true;
  status('Publishing…');
  try {
    const ref = `/git/refs/heads/${conn.branch}`;
    const head = (await gh(`/git/ref/heads/${conn.branch}`)).object.sha;
    if ((await readList()).sha !== baseSha) {
      throw new Error('The list was changed from another device. Download a backup, reload this page and redo your change.');
    }
    const base = (await gh(`/git/commits/${head}`)).tree.sha;
    const used = new Set(data.apps.flatMap(a => [a.logo, ...(a.screenshots || [])]));
    const tree = [];
    for (const [path, f] of files) {
      if (f.done || !used.has(path)) continue;
      const b = await gh('/git/blobs', 'POST', { content: await toBase64(f.blob), encoding: 'base64' });
      tree.push({ path, mode: '100644', type: 'blob', sha: b.sha });
    }
    tree.push({ path: 'apps.json', mode: '100644', type: 'blob', content: JSON.stringify(data, null, 1) + '\n' });
    const t = await gh('/git/trees', 'POST', { base_tree: base, tree });
    const c = await gh('/git/commits', 'POST', { message: 'Update app list', tree: t.sha, parents: [head] });
    // One commit for everything, and never forced, so nothing can be overwritten by accident.
    await gh(ref, 'PATCH', { sha: c.sha, force: false });
    baseSha = t.tree.find(x => x.path === 'apps.json').sha;
    for (const [path, f] of files) if (used.has(path)) f.done = true;
    // Keep the local previews: the website needs a few minutes to serve the new images.
    setDirty(false);
    status('Published. The app will show it in a few minutes.');
  } catch (e) { status(e.message, true); }
  $('publish').disabled = false;
}

/* ---------- List ---------- */
function setDirty(v) {
  dirty = v;
  $('publishBar').hidden = !v || !$('editView').hidden;
  $('changes').textContent = 'You have unpublished changes';
}

function showList() {
  $('editView').hidden = true;
  $('listView').hidden = false;
  setDirty(dirty);
  const noSize = data.apps.filter(a => a.play && !a.size).length;
  $('missing').textContent = noSize ? `${noSize} apps have no size yet. Tap an app to add it.` : '';
  $('list').replaceChildren(...data.apps.map((a, i) => {
    const note = !a.play ? 'Coming Soon' : a.size ? `${a.size} MB` : 'Size missing';
    const open = el('button', { type: 'button', className: 'open' }, el('b', { textContent: a.name }),
      el('small', { textContent: note, className: a.play && !a.size ? 'warn' : '' }));
    open.onclick = () => edit(a);
    const move = (d, sign, word) => {
      const b = el('button', { type: 'button', className: 'move', textContent: sign, disabled: !data.apps[i + d] });
      b.setAttribute('aria-label', `Move ${a.name} ${word}`);
      b.onclick = () => {
        [data.apps[i], data.apps[i + d]] = [data.apps[i + d], data.apps[i]];
        setDirty(true);
        showList();
      };
      return b;
    };
    return el('div', { className: 'item' }, el('img', { src: src(a.logo), alt: '' }), open, move(-1, '↑', 'up'), move(1, '↓', 'down'));
  }));
}

/* ---------- Form ---------- */
function edit(app) {
  isNewApp = !app;
  editing = structuredClone(app || { id: '', name: '', category: '', short: '', full: '', features: [], logo: '', play: '', size: '', version: '', added: '', screenshots: [] });
  editing.screenshots ||= [];
  $('editTitle').textContent = isNewApp ? 'Add new app' : 'Edit app';
  $('fPlay').value = editing.play;
  $('fName').value = editing.name;
  $('fShort').value = editing.short;
  $('fFull').value = editing.full;
  $('fSize').value = editing.size;
  $('fVersion').value = editing.version;
  $('fCategory').value = editing.category;
  $('fFeatures').value = (editing.features || []).join('\n');
  $('fLogo').value = $('fShots').value = '';
  $('cats').replaceChildren(...[...new Set([...DEFAULT_CATS, ...data.apps.map(a => a.category)])].sort().map(c => el('option', { value: c })));
  $('remove').hidden = isNewApp;
  $('formError').textContent = '';
  status('');
  preview();
  count();
  $('listView').hidden = true;
  $('editView').hidden = false;
  setDirty(dirty);
  scrollTo(0, 0);
}

function preview() {
  $('logoPreview').hidden = !editing.logo;
  if (editing.logo) $('logoPreview').src = src(editing.logo);
  $('shotList').replaceChildren(...editing.screenshots.map((s, i) => {
    const b = el('button', { type: 'button', textContent: 'Remove' });
    b.onclick = () => { editing.screenshots.splice(i, 1); preview(); };
    return el('div', { className: 'shot' }, el('img', { src: src(s), alt: `Screenshot ${i + 1}` }), b);
  }));
}
function count() {
  $('nShort').textContent = $('fShort').value.length;
  $('nFull').textContent = $('fFull').value.length;
}

// Shrinks a picked image and queues it for upload under a unique name.
async function queueImage(file, folder, max) {
  const img = await createImageBitmap(file);
  const k = Math.min(1, max / Math.max(img.width, img.height));
  const c = el('canvas', { width: Math.round(img.width * k), height: Math.round(img.height * k) });
  c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
  const blob = await new Promise(ok => c.toBlob(ok, 'image/webp', 0.88));
  const ext = blob.type === 'image/webp' ? 'webp' : 'png';
  const path = `${folder}/${Date.now()}-${Math.random().toString(36).slice(2, 7)}.${ext}`;
  files.set(path, { blob, url: URL.createObjectURL(blob) });
  return path;
}

$('fLogo').onchange = async e => {
  const f = e.target.files[0];
  if (!f) return;
  try { editing.logo = await queueImage(f, 'logos', 400); $('formError').textContent = ''; preview(); }
  catch { $('formError').textContent = 'This image could not be opened. Use a PNG or JPG.'; }
};
$('fShots').onchange = async e => {
  try { for (const f of e.target.files) editing.screenshots.push(await queueImage(f, 'screenshots', 1000)); }
  catch { $('formError').textContent = 'One image could not be opened. Use a PNG or JPG.'; }
  e.target.value = '';
  preview();
};
$('fShort').oninput = $('fFull').oninput = count;

$('editForm').onsubmit = e => {
  e.preventDefault();
  const v = id => $(id).value.trim();
  const link = v('fPlay');
  const pkg = packageOf(link);
  const size = v('fSize').replace(/\s*mb$/i, '').replace(',', '.');
  const fail = (t, id) => { $('formError').textContent = t; if (id) $(id).focus(); };
  if (link && !pkg) return fail('This is not a Google Play app link.', 'fPlay');
  if (pkg && data.apps.some(a => a.id !== editing.id && packageOf(a.play) === pkg)) return fail('This app is already in the list.', 'fPlay');
  if (!v('fName')) return fail('Enter the app name.', 'fName');
  if (!editing.logo) return fail('Choose a logo.', 'fLogo');
  if (!v('fShort')) return fail('Enter the short description.', 'fShort');
  if (!v('fFull')) return fail('Enter the full description.', 'fFull');
  if (size && !(/^\d+(\.\d+)?$/.test(size) && +size > 0)) return fail('Enter the size as a number, such as 12.5.', 'fSize');
  if (!v('fCategory')) return fail('Choose a category.', 'fCategory');

  const wasLive = !!editing.play;
  Object.assign(editing, {
    play: pkg ? `https://play.google.com/store/apps/details?id=${pkg}` : '',
    name: v('fName'), short: v('fShort'), full: v('fFull'), size, version: v('fVersion'), category: v('fCategory'),
    features: v('fFeatures').split('\n').map(s => s.trim()).filter(Boolean)
  });
  // The "New" label starts on the day an app first gets its Play link.
  if (pkg && !wasLive) editing.added = new Date().toISOString().slice(0, 10);
  if (isNewApp) {
    editing.id = 'app' + Date.now().toString(36);
    data.apps.unshift(editing);
  } else {
    data.apps[data.apps.findIndex(a => a.id === editing.id)] = editing;
  }
  setDirty(true);
  showList();
  scrollTo(0, 0);
};
$('cancel').onclick = showList;
$('remove').onclick = () => {
  if (!confirm(`Delete "${editing.name}" from the list?`)) return;
  data.apps = data.apps.filter(a => a.id !== editing.id);
  data.spotlight = (data.spotlight || []).filter(s => s.app !== editing.id);
  setDirty(true);
  showList();
};

/* ---------- Start ---------- */
$('add').onclick = () => edit(null);
$('publish').onclick = publish;
$('backup').onclick = () => {
  const a = el('a', { href: URL.createObjectURL(new Blob([JSON.stringify(data, null, 1)], { type: 'application/json' })), download: 'apps.json' });
  a.click();
};
$('logout').onclick = () => {
  if (dirty && !confirm('Unpublished changes will be lost. Disconnect?')) return;
  dirty = false;
  try { localStorage.removeItem(KEY); } catch { /* storage blocked */ }
  location.reload();
};
$('loginForm').onsubmit = async e => {
  e.preventDefault();
  conn = { owner: $('owner').value.trim(), repo: $('repo').value.trim(), token: $('token').value.trim() };
  try {
    await connect();
    if ($('remember').checked) try { localStorage.setItem(KEY, JSON.stringify(conn)); } catch { /* storage blocked */ }
    $('token').value = '';
  } catch (err) { status(err.message, true); }
};
addEventListener('beforeunload', e => { if (dirty) e.preventDefault(); });

// Fill the username and repository from the GitHub Pages address.
const host = location.hostname.match(/^([\w-]+)\.github\.io$/);
if (host) {
  $('owner').value = host[1];
  $('repo').value = location.pathname.split('/').slice(1, -1)[0] || location.hostname;
}
try {
  const saved = JSON.parse(localStorage.getItem(KEY));
  if (saved?.token) { conn = saved; $('owner').value = saved.owner; $('repo').value = saved.repo; connect().catch(e => status(e.message, true)); }
} catch { /* nothing saved */ }
