// Publish the built site to GitHub using the Git Data API (blobs -> tree ->
// commit -> ref), so no git remote is needed.
import fs from 'fs';
import path from 'path';

const TOKEN = fs.readFileSync('/home/sandbox/.vault/github-pat-zekom4167-hue-95302b/password', 'utf8').trim();
const OWNER = 'zekom4167-hue';
const REPO = 'zeko-scanner';
const API = 'https://api.github.com';

const ROOT = '/downloads/zeko-scanner';
const INCLUDE = [
  'index.html',
  'styles.css',
  'app.js',
  'manifest.webmanifest',
  'sw.js',
  'config.json',
  'README.md',
  'icons/icon.svg',
  'icons/icon-48.png',
  'icons/icon-72.png',
  'icons/icon-96.png',
  'icons/icon-180.png',
  'icons/icon-192.png',
  'icons/icon-512.png',
  'icons/icon-maskable-512.png',
  'fonts/cairo-arabic-400.woff2',
  'fonts/cairo-arabic-600.woff2',
  'fonts/cairo-arabic-700.woff2',
  'fonts/cairo-latin-400.woff2',
  'fonts/cairo-latin-600.woff2',
  'fonts/cairo-latin-700.woff2',
  'fonts/amiri-regular.ttf',
  'fonts/amiri-bold.ttf',
  'fonts/almarai-regular.ttf',
  'fonts/almarai-bold.ttf',
  'download/Zeko-Scanner-2.2.0.apk',
  'download/latest.apk',
];

async function gh(pathname, opts = {}) {
  const res = await fetch(API + pathname, {
    ...opts,
    headers: {
      Authorization: `Bearer ${TOKEN}`,
      Accept: 'application/vnd.github+json',
      'User-Agent': 'zeko-scanner-publisher',
      ...(opts.headers || {}),
    },
  });
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch (e) {
    json = { raw: text };
  }
  if (!res.ok) {
    throw new Error(`${opts.method || 'GET'} ${pathname} -> ${res.status} ${text.slice(0, 300)}`);
  }
  return json;
}

const missing = INCLUDE.filter((f) => !fs.existsSync(path.join(ROOT, f)));
if (missing.length) {
  console.error('missing files:', missing.join(', '));
  process.exit(1);
}

const tree = [];
for (const rel of INCLUDE) {
  const buf = fs.readFileSync(path.join(ROOT, rel));
  const isBinary = /\.(png|ttf|woff2|jpg)$/.test(rel);
  const blob = await gh(`/repos/${OWNER}/${REPO}/git/blobs`, {
    method: 'POST',
    body: JSON.stringify({ content: buf.toString('base64'), encoding: 'base64' }),
  });
  tree.push({ path: rel, mode: '100644', type: 'blob', sha: blob.sha });
  console.log('blob', rel, buf.length);
}

const treeRes = await gh(`/repos/${OWNER}/${REPO}/git/trees`, {
  method: 'POST',
  body: JSON.stringify({ tree }),
});

const msg = process.argv[2] || 'Zeko Scanner — publish';
let parent = null;
try {
  const ref = await gh(`/repos/${OWNER}/${REPO}/git/ref/heads/main`);
  parent = ref.object.sha;
} catch (e) {
  parent = null;
}

const commit = await gh(`/repos/${OWNER}/${REPO}/git/commits`, {
  method: 'POST',
  body: JSON.stringify({
    message: msg,
    tree: treeRes.sha,
    parents: parent ? [parent] : [],
  }),
});

if (parent) {
  await gh(`/repos/${OWNER}/${REPO}/git/refs/heads/main`, {
    method: 'PATCH',
    body: JSON.stringify({ sha: commit.sha, force: true }),
  });
} else {
  await gh(`/repos/${OWNER}/${REPO}/git/refs`, {
    method: 'POST',
    body: JSON.stringify({ ref: 'refs/heads/main', sha: commit.sha }),
  });
}
console.log('commit', commit.sha);
