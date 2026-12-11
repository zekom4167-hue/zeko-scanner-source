import { DEFAULT_CONFIG, effectiveConfig, saveConfigLocal, loadRemoteConfig, OWNER_LINE } from './config.js';
import { checkOwnerPass } from './owner.js';
import { PLANS, startCheckout } from './payments.js';
import { buildTextPdf } from './pdftext.js';
import { buildDocx, readDocx } from './docx.js';
import { buildImagePdf } from './pdfimage.js';
import { writeImagePdf, extractJpegs } from './pdfsec.js';
import { buildXlsx, buildPptx } from './office.js';
import {
  makeCanvas,
  fitCanvas,
  warpPerspective,
  rotate90,
  rotateFine,
  applyFilter,
  canvasToBlob,
  loadImageFromFile,
  imageToCanvas,
} from './imaging.js';
import { detectPageQuad } from './detect.js';
import { saveDoc, listDocs, getDoc, deleteDoc, loadSettings, saveSettings } from './store.js';
import { zipSync, unzipSync } from 'fflate';
import { PDFDocument } from 'pdf-lib';

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
const FREE_DAILY_EXPORTS = 3;

const state = {
  watermark: { on: false, text: 'Zeko Scanner' },
  view: 'home',
  pages: [],
  editing: null,
  stream: null,
  torchOn: false,
  signatures: [],
  quota: { date: '', count: 0 },
  pro: false,
  docs: [],
  createDraft: { title: '', body: '' },
  pendingSig: null, // signature being placed
  place: null, // { pageIndex, rect }
  docsAll: [],
  docsQuery: '',
  docsFolder: '',
  docsSel: new Set(),
  folderList: [],
};

/* ------------------------------------------------------------------ helpers */
function toast(msg, ms = 2600) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toast._t);
  toast._t = setTimeout(() => t.classList.remove('show'), ms);
}

function busy(text) {
  $('#busy-text').textContent = text || 'جاري التنفيذ…';
  $('#busy').hidden = false;
}
function unbusy() {
  $('#busy').hidden = true;
}

function todayKey() {
  const d = new Date();
  return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
}

function fmtSize(bytes) {
  if (!bytes) return '';
  if (bytes < 1024) return bytes + ' بايت';
  if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(0) + ' ك.ب';
  return (bytes / 1024 / 1024).toFixed(1) + ' م.ب';
}

function fmtDate(ts) {
  const d = new Date(ts);
  const now = new Date();
  const sameDay = d.toDateString() === now.toDateString();
  const time = d.toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit' });
  if (sameDay) return 'النهاردة ' + time;
  return d.toLocaleDateString('ar-EG', { day: 'numeric', month: 'short' }) + ' · ' + time;
}

function slug(s) {
  return (s || '').trim().replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').slice(0, 60);
}

function dataUrlToBytes(dataUrl) {
  const b64 = dataUrl.split(',')[1];
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

/* ------------------------------------------------------------- persistence */
function persist() {
  saveSettings({
    signatures: state.signatures,
    quota: state.quota,
    pro: state.pro,
    watermark: state.watermark,
    draft: state.createDraft,
  });
}

function restore() {
  const s = loadSettings();
  state.signatures = s.signatures || [];
  state.quota = s.quota || { date: todayKey(), count: 0 };
  state.pro = !!s.pro;
  if (s.watermark) state.watermark = s.watermark;
  if (state.quota.date !== todayKey()) state.quota = { date: todayKey(), count: 0 };
  if (s.draft) {
    state.createDraft = s.draft;
    $('#doc-title').value = s.draft.title || '';
    $('#doc-body').value = s.draft.body || '';
  }
}

let CONFIG = effectiveConfig(); // التجربة والأسعار وبيانات الدفع كلها من config.js
loadRemoteConfig().then((c) => {
  CONFIG = c;
  try {
    renderTrialBanner();
    renderPayBox();
  } catch (e) {
    /* الشاشات لسه مش جاهزة */
  }
});

function trialStart() {
  let t = Number(localStorage.getItem('zs_trial_start') || 0);
  if (!t) {
    t = Date.now();
    localStorage.setItem('zs_trial_start', String(t));
  }
  return t;
}

function trialDaysLeft() {
  const end = trialStart() + CONFIG.trialDays * 86400000;
  return Math.max(0, Math.ceil((end - Date.now()) / 86400000));
}

function trialActive() {
  return trialDaysLeft() > 0;
}

function paidAccess() {
  return state.pro || trialActive();
}

function quotaLeft() {
  return paidAccess() ? Infinity : 0;
}

function consumeExport() {
  if (!paidAccess()) return false;
  renderPlanCard();
  return true;
}

function renderTrialBanner() {
  const el = $('#trial-banner');
  if (!el) return;
  el.querySelectorAll('.trial-days').forEach((n) => (n.textContent = String(CONFIG.trialDays)));
  const d = trialDaysLeft();
  el.innerHTML = state.pro
    ? '<b>Pro مفعّل</b><span>كل الميزات مفتوحة على الجهاز ده</span>'
    : d > 0
    ? `<b>التجربة المجانية: باقي ${d} ${d === 1 ? 'يوم' : 'أيام'}</b><span>كل الميزات مفتوحة دلوقتي، وبعدها الاشتراك بيفتحها</span>`
    : '<b>التجربة المجانية خلصت</b><span>اشترك عشان تكمّل تصدير مستنداتك</span>';
}

function requireQuota() {
  if (paidAccess()) return true;
  go('plan');
  toast('التجربة المجانية خلصت — اشترك عشان تكمّل');
  return false;
}

/* ------------------------------------------------------------- navigation */
function go(view) {
  state.view = view;
  $$('.view').forEach((v) => v.classList.toggle('active', v.id === 'view-' + view));
  if (view === 'plan') renderTrialBanner();
  $$('.tab').forEach((t) => t.classList.toggle('active', t.dataset.go === view));
  if (view === 'home') renderHome();
  if (view === 'docs') renderDocs();
  if (view === 'sign') renderSignatures();
  if (view === 'plan') renderPlan();
  if (view === 'scan') {
    if (state.pages.length) showReview();
    else showCamera();
  }
  if (view === 'about') $('#year').textContent = new Date().getFullYear();
  window.scrollTo({ top: 0, behavior: 'smooth' });
  if (view !== 'scan') stopCamera();
}

/* -------------------------------------------------------------------- home */
async function renderHome() {
  const left = quotaLeft();
  const card = $('#plan-card');
  const daysLeft = trialDaysLeft();
  card.innerHTML = state.pro
    ? `<div><div class="pc-title">Zeko Scanner Pro</div><div class="pc-sub">تصدير غير محدود — شغال على الجهاز ده</div></div>
       <button onclick="window.__zs.go('plan')">تفاصيل</button>`
    : daysLeft > 0
    ? `<div><div class="pc-title">التجربة المجانية</div><div class="pc-sub">باقي ${daysLeft} ${daysLeft === 1 ? 'يوم' : 'أيام'} — كل الميزات مفتوحة</div></div>
       <button onclick="window.__zs.go('plan')">الاشتراك</button>`
    : `<div><div class="pc-title">التجربة خلصت</div><div class="pc-sub">اشترك في Pro عشان تكمّل تصدير</div></div>
       <button onclick="window.__zs.go('plan')">اشترك</button>`;

  state.docs = await listDocs(6);
  const host = $('#home-docs');
  if (!state.docs.length) {
    host.innerHTML = `<div class="empty">لسه مفيش مستندات. ابدأ مسح أو إنشاء مستند.</div>`;
    return;
  }
  host.innerHTML = state.docs.map(docRowHtml).join('');
}

function docRowHtml(d, opts = {}) {
  const kind = d.type === 'docx' ? 'docx' : 'pdf';
  const folder = (d.folder || '').trim();
  const picked = state.docsSel.has(d.id);
  const pick = opts.selectable
    ? `<button class="d-pick${picked ? ' on' : ''}" title="اختار المستند" onclick="window.__zs.toggleDocSel('${d.id}')">
         <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6"><path d="m5 12.5 4.5 4.5L19 7.5" stroke-linecap="round" stroke-linejoin="round"/></svg>
       </button>`
    : '';
  return `<div class="doc-item${picked ? ' picked' : ''}">
    <div class="d-top">
      <span class="d-ico ${kind}">${kind === 'pdf' ? 'PDF' : 'DOC'}</span>
      <div class="d-main">
        <div class="d-name">${escapeHtml(d.name)}</div>
        <div class="d-meta">${folder ? `<span class="d-folder">${escapeHtml(folder)}</span> · ` : ''}${fmtDate(d.date)} · ${fmtSize(d.size)}</div>
      </div>
      ${pick}
    </div>
    <div class="d-acts">
      <button onclick="window.__zs.renameDoc('${d.id}')">اسم</button>
      <button onclick="window.__zs.setDocFolder('${d.id}')">مجلد</button>
      <button onclick="window.__zs.downloadDoc('${d.id}')">حفظ</button>
      ${kind === 'pdf' ? `<button onclick="window.__zs.compressDoc('${d.id}')">ضغط</button>
      <button onclick="window.__zs.splitDoc('${d.id}')">تقسيم</button>` : ''}
      <button class="danger" onclick="window.__zs.removeDoc('${d.id}')">حذف</button>
    </div>
  </div>`;
}

async function renderDocs() {
  state.docsAll = await listDocs(500);
  state.folderList = [...new Set(state.docsAll.map((d) => (d.folder || '').trim()).filter(Boolean))].sort();
  state.docsSel.forEach((id) => {
    if (!state.docsAll.some((d) => d.id === id)) state.docsSel.delete(id);
  });
  renderDocsFolders();
  paintDocs();
}

function renderDocsFolders() {
  const host = $('#docs-folders');
  if (!host) return;
  const counts = new Map();
  state.docsAll.forEach((d) => {
    const f = (d.folder || '').trim();
    if (f) counts.set(f, (counts.get(f) || 0) + 1);
  });
  const chips = [
    `<button class="chip${state.docsFolder === '' ? ' active' : ''}" onclick="window.__zs.setFolderAt(-1)">الكل (${state.docsAll.length})</button>`,
  ];
  state.folderList.forEach((f, i) => {
    chips.push(
      `<button class="chip${state.docsFolder === f ? ' active' : ''}" onclick="window.__zs.setFolderAt(${i})">${escapeHtml(f)} (${counts.get(f) || 0})</button>`
    );
  });
  host.innerHTML = chips.join('');
}

function paintDocs() {
  const host = $('#docs-list');
  if (!host) return;
  const q = state.docsQuery.trim().toLowerCase();
  const rows = state.docsAll.filter((d) => {
    if (state.docsFolder && (d.folder || '').trim() !== state.docsFolder) return false;
    if (!q) return true;
    return (d.name || '').toLowerCase().includes(q) || (d.folder || '').toLowerCase().includes(q);
  });
  host.innerHTML = rows.length
    ? rows.map((d) => docRowHtml(d, { selectable: true })).join('')
    : `<div class="empty">${state.docsAll.length ? 'مفيش نتايج بالبحث ده.' : 'مفيش مستندات محفوظة لحد الآن.'}</div>`;
  const bar = $('#docs-selbar');
  if (bar) {
    bar.hidden = state.docsSel.size === 0;
    const c = $('#docs-selcount');
    if (c) c.textContent = `مختار: ${state.docsSel.size}`;
  }
}

function setFolderAt(i) {
  state.docsFolder = i < 0 ? '' : state.folderList[i] || '';
  renderDocsFolders();
  paintDocs();
}

function toggleDocSel(id) {
  if (state.docsSel.has(id)) state.docsSel.delete(id);
  else state.docsSel.add(id);
  paintDocs();
}

function clearDocSel() {
  state.docsSel.clear();
  paintDocs();
}

async function renameDoc(id) {
  const d = await getDoc(id);
  if (!d) return;
  openSheet(`
    <h3>اسم المستند</h3>
    <p class="sub">الاسم ده هو اللي بيتحفظ على جهازك وبيظهر في البحث.</p>
    <input id="rn-input" class="field" value="${escapeHtml(d.name)}" />
    <button class="btn btn-primary wide" id="rn-save">حفظ الاسم</button>`);
  const save = async () => {
    const v = (($('#rn-input') || {}).value || '').trim();
    if (!v) {
      toast('اكتب اسم الأول');
      return;
    }
    d.name = v;
    await saveDoc(d);
    closeSheet();
    toast('الاسم اتغيّر');
    renderDocs();
    renderHome();
  };
  $('#rn-save').addEventListener('click', save);
  $('#rn-input').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') save();
  });
}

async function setDocFolder(id) {
  const d = await getDoc(id);
  if (!d) return;
  const cur = (d.folder || '').trim();
  const chips = state.folderList
    .map(
      (f, i) =>
        `<button class="chip${cur === f ? ' active' : ''}" onclick="window.__zs.assignFolder('${id}', ${i})">${escapeHtml(f)}</button>`
    )
    .join('');
  openSheet(`
    <h3>مجلد المستند</h3>
    <div class="chips">${chips}<button class="chip${cur ? '' : ' active'}" onclick="window.__zs.assignFolder('${id}', -1)">بدون مجلد</button></div>
    <input id="fd-input" class="field" placeholder="مجلد جديد — اكتب اسمه هنا" value="" />
    <button class="btn btn-primary wide" id="fd-save">حفظ</button>`);
  $('#fd-save').addEventListener('click', async () => {
    const v = (($('#fd-input') || {}).value || '').trim();
    if (!v) {
      toast('اكتب اسم المجلد');
      return;
    }
    d.folder = v;
    await saveDoc(d);
    closeSheet();
    toast('اتحفظ في مجلد ' + v);
    renderDocs();
    renderHome();
  });
}

async function assignFolder(id, i) {
  const d = await getDoc(id);
  if (!d) return;
  d.folder = i < 0 ? '' : state.folderList[i] || '';
  await saveDoc(d);
  closeSheet();
  toast(d.folder ? 'اتحفظ في مجلد ' + d.folder : 'اتشال من المجلد');
  renderDocs();
  renderHome();
}

async function mergeSelected() {
  const ids = [...state.docsSel];
  if (ids.length < 2) {
    toast('اختار مستندين على الأقل');
    return;
  }
  if (!requireQuota()) return;
  busy('بنجمع الملفات في PDF واحد…');
  try {
    const out = await PDFDocument.create();
    let used = 0;
    for (const id of ids) {
      const d = await getDoc(id);
      if (!d || d.type !== 'pdf') continue;
      const src = await PDFDocument.load(new Uint8Array(await d.blob.arrayBuffer()));
      const pages = await out.copyPages(src, src.getPageIndices());
      pages.forEach((pg) => out.addPage(pg));
      used += 1;
    }
    if (!used) throw new Error('no-pdf');
    out.setCreator('Zeko Scanner');
    out.setProducer('Zeko Scanner — Mohamed Maged');
    const bytes = await out.save();
    const blob = new Blob([bytes], { type: 'application/pdf' });
    if (!consumeExport()) return;
    await saveAndDeliver(blob, `Zeko Scanner - مجمّع ${new Date().toLocaleDateString('ar-EG')}.pdf`, 'pdf');
    state.docsSel.clear();
    renderDocs();
    toast(`اتجمعوا في ملف واحد (${out.getPageCount()} صفحة)`);
  } catch (e) {
    console.error(e);
    toast('الجمع فشل — جرّب ملفين PDF');
  } finally {
    unbusy();
  }
}

function jpegToCanvas(bytes, maxSide) {
  return new Promise((resolve, reject) => {
    const blob = new Blob([bytes], { type: 'image/jpeg' });
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => {
      const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
      const c = makeCanvas(Math.round(img.width * scale), Math.round(img.height * scale));
      const ctx = c.getContext('2d');
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      resolve(c);
    };
    img.onerror = (e) => {
      URL.revokeObjectURL(url);
      reject(e);
    };
    img.src = url;
  });
}

async function compressDoc(id) {
  const d = await getDoc(id);
  if (!d) return;
  if (d.type !== 'pdf') {
    toast('الضغط بيشتغل على ملفات PDF بس');
    return;
  }
  busy('بنضغط الملف…');
  try {
    const before = new Uint8Array(await d.blob.arrayBuffer());
    const imgs = extractJpegs(before);
    if (!imgs.length) {
      toast('الملف ده مش صور مسكانة — مفيش حاجة أضغطها');
      return;
    }
    const pages = [];
    for (const jpg of imgs) {
      const c = await jpegToCanvas(jpg, 1300);
      const b = await canvasToBlob(c, 'image/jpeg', 0.62);
      pages.push({ jpeg: new Uint8Array(await b.arrayBuffer()), width: c.width, height: c.height });
    }
    const after = writeImagePdf(pages, { pageMode: 'A4', margin: 16 });
    if (after.length >= before.length) {
      toast('الملف أصغر من كده فعلاً — مفيش داعي');
      return;
    }
    const blob = new Blob([after], { type: 'application/pdf' });
    const name = (d.name || 'مستند').replace(/\.pdf$/i, '') + ' - مضغوط.pdf';
    await saveAndDeliver(blob, name, 'pdf');
    const pct = Math.round((1 - after.length / before.length) * 100);
    toast(`اتضغط ${pct}% — من ${(before.length / 1024).toFixed(0)} لـ ${(after.length / 1024).toFixed(0)} ك.ب`);
    renderDocs();
    renderHome();
  } catch (e) {
    console.error(e);
    toast('الضغط فشل على الملف ده');
  } finally {
    unbusy();
  }
}

async function splitDoc(id) {
  const d = await getDoc(id);
  if (!d || d.type !== 'pdf') {
    toast('التقسيم للـ PDF بس');
    return;
  }
  let count = 0;
  try {
    const src = await PDFDocument.load(new Uint8Array(await d.blob.arrayBuffer()));
    count = src.getPageCount();
  } catch (e) {
    toast('مش قادر أقرا الملف ده');
    return;
  }
  if (count < 2) {
    toast('الملف صفحة واحدة — مفيش حاجة تتقسم');
    return;
  }
  const mid = Math.max(1, Math.floor(count / 2));
  openSheet(`
    <h3>تقسيم الملف</h3>
    <p class="sub">الملف فيه ${count} صفحة. اكتب رقم الصفحة اللي التقسيم يحصل بعدها، وهيطلعلك ملفين.</p>
    <input id="sp-input" class="field" type="number" min="1" max="${count - 1}" value="${mid}" />
    <button class="btn btn-primary wide" id="sp-go">قسّم</button>`);
  $('#sp-go').addEventListener('click', async () => {
    const at = parseInt((($('#sp-input') || {}).value || '0'), 10);
    if (!(at >= 1 && at < count)) {
      toast(`اكتب رقم من ١ لـ ${count - 1}`);
      return;
    }
    closeSheet();
    busy('بنقسّم الملف…');
    try {
      const bytes = new Uint8Array(await d.blob.arrayBuffer());
      const base = (d.name || 'مستند').replace(/\.pdf$/i, '');
      const parts = [
        [0, at],
        [at, count],
      ];
      let made = 0;
      for (let i = 0; i < parts.length; i++) {
        const [from, to] = parts[i];
        const src = await PDFDocument.load(bytes);
        const out = await PDFDocument.create();
        const idx = [];
        for (let pg = from; pg < to; pg++) idx.push(pg);
        const pages = await out.copyPages(src, idx);
        pages.forEach((pg) => out.addPage(pg));
        out.setCreator('Zeko Scanner');
        out.setProducer('Zeko Scanner — Mohamed Maged');
        const outBytes = await out.save();
        const blob = new Blob([outBytes], { type: 'application/pdf' });
        await saveDoc({
          id: 'doc-' + Date.now() + '-' + Math.random().toString(36).slice(2, 7),
          name: `${base} - جزء ${i + 1}.pdf`,
          folder: d.folder || '',
          type: 'pdf',
          size: blob.size,
          date: Date.now(),
          blob,
        });
        made += 1;
      }
      toast(`طلعوا ${made} ملفات`);
      renderDocs();
      renderHome();
    } catch (e) {
      console.error(e);
      toast('التقسيم فشل');
    } finally {
      unbusy();
    }
  });
}

async function backupAll() {
  const docs = await listDocs(1000);
  if (!docs.length) {
    toast('مفيش مستندات تعمل لها نسخة');
    return;
  }
  busy('بنجهّز النسخة الاحتياطية…');
  try {
    const files = {};
    const index = [];
    for (const d of docs) {
      const type = d.type === 'docx' ? 'docx' : 'pdf';
      const path = `docs/${d.id}.${type}`;
      files[path] = new Uint8Array(await d.blob.arrayBuffer());
      index.push({ id: d.id, name: d.name, folder: d.folder || '', type, size: d.size, date: d.date, path });
    }
    files['zeko-backup.json'] = new TextEncoder().encode(
      JSON.stringify({ app: 'Zeko Scanner', version: '7.0.0', date: Date.now(), docs: index }, null, 2)
    );
    const zip = zipSync(files, { level: 0 });
    const blob = new Blob([zip], { type: 'application/zip' });
    await deliver(blob, `Zeko Scanner - نسخة احتياطية ${new Date().toISOString().slice(0, 10)}.zip`);
    toast(`النسخة جاهزة — ${index.length} مستند`);
  } catch (e) {
    console.error(e);
    toast('النسخة الاحتياطية فشلت');
  } finally {
    unbusy();
  }
}

async function restoreBackup(file) {
  if (!file) return;
  busy('بنرجّع الملفات…');
  try {
    const zip = unzipSync(new Uint8Array(await file.arrayBuffer()));
    const metaRaw = zip['zeko-backup.json'];
    if (!metaRaw) {
      toast('الملف ده مش نسخة احتياطية من زيكو');
      return;
    }
    const meta = JSON.parse(new TextDecoder().decode(metaRaw));
    let n = 0;
    for (const item of meta.docs || []) {
      const data = zip[item.path];
      if (!data) continue;
      const type = item.type === 'docx' ? 'docx' : 'pdf';
      const blob = new Blob([data], {
        type: type === 'docx' ? 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' : 'application/pdf',
      });
      await saveDoc({
        id: 'doc-' + Date.now() + '-' + Math.random().toString(36).slice(2, 7),
        name: item.name || 'مستند',
        folder: item.folder || '',
        type,
        size: blob.size,
        date: item.date || Date.now(),
        blob,
      });
      n += 1;
    }
    toast(n ? `اترجع ${n} مستند` : 'مفيش ملفات جوه النسخة');
    renderDocs();
    renderHome();
  } catch (e) {
    console.error(e);
    toast('الاسترجاع فشل — الملف ممكن يكون بايظ');
  } finally {
    unbusy();
  }
}

async function scanTextParts() {
  const { ocrCanvas } = await import('./ocr.js');
  const parts = [];
  for (let i = 0; i < state.pages.length; i++) {
    $('#busy-text').textContent = `بنقرا صفحة ${i + 1} من ${state.pages.length}…`;
    const c = renderForOcr(state.pages[i], 1700);
    const res = await ocrCanvas(c, (m) => {
      $('#busy-text').textContent = `بنقرا صفحة ${i + 1} من ${state.pages.length}… ${m}%`;
    });
    parts.push((res.text || '').trim());
  }
  return parts;
}

// بيحوّل كلمات الصفحة لصفوف وأعمدة: كل سطر صف، والمسافة الواسعة بين كلمتين
// معناها عمود جديد، فالجدول اللي على الورقة يطلع جدول في Excel.
function wordsToRows(words, pageWidth) {
  if (!words.length) return [];
  const sorted = words.slice().sort((a, b) => a.y0 - b.y0 || a.x0 - b.x0);
  const heights = sorted.map((w) => w.y1 - w.y0).sort((a, b) => a - b);
  const medH = heights[Math.floor(heights.length / 2)] || 20;
  const lines = [];
  let cur = null;
  for (const w of sorted) {
    const mid = (w.y0 + w.y1) / 2;
    if (!cur || Math.abs(mid - cur.mid) > medH * 0.7) {
      cur = { mid, words: [w] };
      lines.push(cur);
    } else {
      cur.words.push(w);
      cur.mid = (cur.mid * (cur.words.length - 1) + mid) / cur.words.length;
    }
  }
  const gapLimit = Math.max(medH * 1.6, pageWidth * 0.03);
  return lines.map((line) => {
    // العربي بيتقرا من اليمين للشمال: نبدأ من أقصى اليمين
    const ws = line.words.slice().sort((a, b) => b.x0 - a.x0);
    const cells = [];
    let cell = [ws[0]];
    for (let i = 1; i < ws.length; i++) {
      if (ws[i - 1].x0 - ws[i].x1 > gapLimit) {
        cells.push(cell);
        cell = [ws[i]];
      } else {
        cell.push(ws[i]);
      }
    }
    cells.push(cell);
    return cells.map((c) => c.map((w) => w.text).join(' ').trim());
  });
}

async function exportScanExcel() {
  if (!state.pages.length) return;
  if (!requireQuota()) return;
  busy('بنقرا الصفحات عشان نحوّلها جدول…');
  try {
    const { ocrCanvasWords } = await import('./ocr.js');
    const rows = [];
    for (let i = 0; i < state.pages.length; i++) {
      $('#busy-text').textContent = `بنقرا صفحة ${i + 1} من ${state.pages.length}…`;
      const c = renderForOcr(state.pages[i], 1700);
      const res = await ocrCanvasWords(c, (m) => {
        $('#busy-text').textContent = `بنقرا صفحة ${i + 1} من ${state.pages.length}… ${m}%`;
      });
      if (state.pages.length > 1) rows.push([`صفحة ${i + 1}`]);
      const pageRows = res.words.length
        ? wordsToRows(res.words, res.width)
        : (res.text || '')
            .split('\n')
            .map((l) => [l.trim()])
            .filter((r) => r[0]);
      pageRows.forEach((r) => {
        if (r.some((c2) => c2)) rows.push(r);
      });
    }
    if (!rows.length) {
      toast('مفيش نص اتقرأ — مفيش حاجة تتحول');
      return;
    }
    const bytes = buildXlsx(rows, 'البيانات');
    const blob = new Blob([bytes], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
    if (!consumeExport()) return;
    await saveAndDeliver(blob, `Zeko Scanner - جدول ${new Date().toLocaleDateString('ar-EG')}.xlsx`, 'xlsx');
    toast(`الجدول جاهز — ${rows.length} صف`);
  } catch (e) {
    console.error(e);
    toast('تحويل Excel فشل — محتاج نت لقراءة النص');
  } finally {
    unbusy();
  }
}

async function exportScanPptx() {
  if (!state.pages.length) return;
  if (!requireQuota()) return;
  busy('بنجهّز العرض…');
  try {
    const pages = [];
    for (const p of state.pages) {
      const c = renderPage(p, 1800);
      if (p.sig) await stampSignature(c, p.sig);
      const b = await canvasToBlob(c, 'image/jpeg', 0.9);
      pages.push({ jpeg: new Uint8Array(await b.arrayBuffer()), width: c.width, height: c.height });
    }
    const bytes = buildPptx(pages);
    const blob = new Blob([bytes], { type: 'application/vnd.openxmlformats-officedocument.presentationml.presentation' });
    if (!consumeExport()) return;
    await saveAndDeliver(blob, `Zeko Scanner - عرض ${new Date().toLocaleDateString('ar-EG')}.pptx`, 'pptx');
    toast(`العرض جاهز — ${pages.length} شريحة`);
  } catch (e) {
    console.error(e);
    toast('تحويل PowerPoint فشل');
  } finally {
    unbusy();
  }
}

async function copyScanText() {
  if (!state.pages.length) {
    toast('مفيش صفحات');
    return;
  }
  busy('بنقرا النص من الصفحات…');
  try {
    const parts = await scanTextParts();
    const text = parts.join('\n\n').trim();
    openSheet(`
      <h3>النص اللي اتقرأ</h3>
      <p class="sub">قراءة من صورة، فمش دقيقة ١٠٠٪ — راجعه قبل ما تستخدمه.</p>
      <textarea id="ocr-out" class="field ocr-out">${escapeHtml(text || '')}</textarea>
      <button class="btn btn-primary wide" id="ocr-copy">انسخ النص</button>`);
    $('#ocr-copy').addEventListener('click', async () => {
      const ta = $('#ocr-out');
      try {
        await navigator.clipboard.writeText(ta.value);
        toast('اتنسخ');
      } catch (e) {
        ta.select();
        try { document.execCommand('copy'); toast('اتنسخ'); } catch (e2) { toast('النسخ مش متاح — اختار النص بإيدك'); }
      }
    });
  } catch (e) {
    console.error(e);
    toast('قراءة النص فحتاجة نت — جرّب وانت متصل');
  } finally {
    unbusy();
  }
}

async function downloadDoc(id) {
  const d = await getDoc(id);
  if (!d) return;
  await deliver(d.blob, d.name);
}

async function removeDoc(id) {
  await deleteDoc(id);
  state.docsSel.delete(id);
  toast('اتحذف من الجهاز');
  renderDocs();
  renderHome();
}

/* ------------------------------------------------------------ file delivery */
function blobToBase64(blob) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(',')[1] || '');
    r.onerror = reject;
    r.readAsDataURL(blob);
  });
}

// Inside the Android app a browser download does nothing, so the file is
// written to the device Documents folder and handed to the share sheet.
async function deliverNative(blob, filename) {
  const cap = window.Capacitor;
  const fs = cap && cap.Plugins && cap.Plugins.Filesystem;
  if (!fs) return false;
  try {
    const data = await blobToBase64(blob);
    const res = await fs.writeFile({ path: filename, data, directory: 'DOCUMENTS', recursive: true });
    const share = cap.Plugins.Share;
    if (share) {
      await share.share({ title: filename, url: res.uri });
    } else {
      toast('الملف اتحفظ في مجلد المستندات: ' + filename, 5000);
    }
    return true;
  } catch (e) {
    console.error('native save failed', e);
    return false;
  }
}

async function deliver(blob, filename, mime) {
  if (await deliverNative(blob, filename)) return;
  const file = new File([blob], filename, { type: mime || blob.type });
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: filename });
      return;
    } catch (e) {
      if (e && e.name === 'AbortError') return;
    }
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

async function saveAndDeliver(blob, name, type) {
  const entry = {
    id: 'doc-' + Date.now() + '-' + Math.random().toString(36).slice(2, 7),
    name,
    type,
    size: blob.size,
    date: Date.now(),
    blob,
  };
  try {
    await saveDoc(entry);
  } catch (e) {
    /* storage may be full; the file still gets delivered */
  }
  await deliver(blob, name);
  renderHome();
}

/* ------------------------------------------------------------------ camera */
async function startCamera() {
  const video = $('#camera');
  try {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) throw new Error('no-camera');
    state.stream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: { ideal: 'environment' }, width: { ideal: 2560 }, height: { ideal: 1440 } },
      audio: false,
    });
    video.srcObject = state.stream;
    await video.play();
    $('#camera-empty').hidden = true;
    const track = state.stream.getVideoTracks()[0];
    const caps = (track && track.getCapabilities) ? track.getCapabilities() : {};
    $('#btn-torch').hidden = !caps.torch;
  } catch (e) {
    $('#camera-empty').hidden = false;
    video.style.display = 'none';
    const p = $('#camera-empty p');
    const name = (e && e.name) || '';
    if (name === 'NotAllowedError' || name === 'SecurityError') {
      p.textContent = 'إذن الكاميرا مرفوض. اسمح للمتصفح بالكاميرا من إعدادات الموقع، أو اختار صورة من المعرض.';
    } else if (name === 'NotFoundError' || name === 'OverconstrainedError') {
      p.textContent = 'مفيش كاميرا متاحة على الجهاز ده. تقدر تختار صورة من المعرض.';
    } else if (name === 'NotReadableError') {
      p.textContent = 'الكاميرا مشغولة بتطبيق تاني. اقفل التطبيق الآخر وجرب تاني.';
    } else {
      p.textContent = 'الكاميرا مش مفتوحة. اختار صورة من المعرض أو اسمح بالكاميرا من إعدادات المتصفح.';
    }
  }
}

function stopCamera() {
  if (state.stream) {
    state.stream.getTracks().forEach((t) => t.stop());
    state.stream = null;
  }
  $('#btn-torch').hidden = true;
  state.torchOn = false;
}

function showCamera() {
  $('#scan-camera').hidden = false;
  $('#scan-review').hidden = true;
  startCamera();
}

function showReview() {
  stopCamera();
  $('#scan-camera').hidden = true;
  $('#scan-review').hidden = false;
  renderReview();
}

async function captureFrame() {
  const video = $('#camera');
  if (!video.videoWidth) {
    toast('الكاميرا لسه مش جاهزة');
    return;
  }
  const c = makeCanvas(video.videoWidth, video.videoHeight);
  c.getContext('2d').drawImage(video, 0, 0);
  addPageFromCanvas(c);
}

function addPageFromCanvas(source) {
  const orig = fitCanvas(source, 2400);
  const fallback = [[0.03, 0.03], [0.97, 0.03], [0.97, 0.97], [0.03, 0.97]];
  let quad = fallback;
  try { quad = detectPageQuad(orig, fallback); } catch (e) { quad = fallback; }
  state.pages.push({
    id: 'p' + Date.now() + Math.random().toString(36).slice(2, 5),
    orig,
    quad,
    rot: 0,
    fine: 0,
    filter: 'color',
    sig: null,
    thumb: null,
  });
  renderStrip();
  $('#btn-scan-done').disabled = state.pages.length === 0;
  $('#scan-count').textContent = state.pages.length;
}

async function addPageFromFile(file) {
  const img = await loadImageFromFile(file);
  if (state.cardSlot) {
    cardCapture(img);
    return;
  }
  addPageFromCanvas(img);
}

function renderStrip() {
  const strip = $('#scan-strip');
  strip.innerHTML = state.pages
    .map(
      (p, i) => `<div class="strip-item">
        <img src="${p.thumb || ''}" alt="صفحة ${i + 1}">
        <button onclick="window.__zs.removePage(${i})">×</button>
      </div>`
    )
    .join('');
  if (!state.pages.length) strip.innerHTML = '';
}

function removePage(i) {
  state.pages.splice(i, 1);
  renderStrip();
  $('#scan-count').textContent = state.pages.length;
  $('#btn-scan-done').disabled = state.pages.length === 0;
  if (state.view === 'scan' && state.pages.length === 0) showCamera();
}



/* ------------------------------------------------------------- card mode */
// وش وضهر البطاقة في صفحة واحدة بمقاس بطاقة
function startCardMode() {
  state.card = { front: null, back: null };
  state.cardSlot = 'front';
  toast('صوّر وش البطاقة');
  shootNativeCamera();
}

function cancelCardMode() {
  state.cardSlot = null;
  state.card = null;
}

function cardCanvas(img, w, h) {
  const c = makeCanvas(w, h);
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, w, h);
  const ratio = w / h;
  const sr = img.width / img.height;
  let sw = img.width;
  let sh = img.height;
  let sx = 0;
  let sy = 0;
  if (sr > ratio) {
    sw = Math.round(img.height * ratio);
    sx = Math.round((img.width - sw) / 2);
  } else {
    sh = Math.round(img.width / ratio);
    sy = Math.round((img.height - sh) / 2);
  }
  ctx.drawImage(img, sx, sy, sw, sh, 0, 0, w, h);
  return c;
}

function composeCardPage(front, back) {
  const W = 1600;
  const cardW = 1400;
  const cardH = Math.round(cardW / (85.6 / 54));
  const H = cardH * 2 + 260;
  const page = makeCanvas(W, H);
  const ctx = page.getContext('2d');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, W, H);
  const x = (W - cardW) / 2;
  ctx.drawImage(cardCanvas(front, cardW, cardH), x, 70);
  ctx.drawImage(cardCanvas(back, cardW, cardH), x, 70 + cardH + 120);
  return page;
}

function cardCapture(img) {
  if (state.cardSlot === 'front') {
    state.card.front = img;
    state.cardSlot = 'back';
    toast('صوّر ضهر البطاقة');
    shootNativeCamera();
    return;
  }
  if (state.cardSlot === 'back') {
    state.card.back = img;
    state.cardSlot = null;
    const page = composeCardPage(state.card.front, state.card.back);
    state.pages.push({
      id: 'p' + Date.now() + Math.random().toString(36).slice(2, 5),
      orig: page,
      quad: [[0, 0], [1, 0], [1, 1], [0, 1]],
      rot: 0,
      fine: 0,
      filter: 'color',
      sig: null,
      thumb: null,
    });
    refreshThumb(state.pages[state.pages.length - 1]);
    renderStrip();
    $('#scan-count').textContent = state.pages.length;
    $('#btn-scan-done').disabled = state.pages.length === 0;
    showReview();
    toast('البطاقة اتضافت في صفحة واحدة');
  }
}

/* --------------------------------------------------- book mode: split a page */
// صفحتين في صورة واحدة (كتاب مفتوح) -> صفحتين منفصلتين، كل واحدة بكشف حدودها
function splitPage() {
  const p = editor.page;
  if (!p) return;
  const src = p.orig;
  const half = Math.floor(src.width / 2);
  const crop = (x0, w0) => {
    const c = makeCanvas(w0, src.height);
    c.getContext('2d').drawImage(src, x0, 0, w0, src.height, 0, 0, w0, src.height);
    return c;
  };
  const make = (canvas) => {
    let quad = [[0.03, 0.03], [0.97, 0.03], [0.97, 0.97], [0.03, 0.97]];
    try {
      quad = detectPageQuad(canvas, quad);
    } catch (e) {
      /* fall back to the full frame */
    }
    return {
      id: 'p' + Date.now() + Math.random().toString(36).slice(2, 5),
      orig: canvas,
      quad,
      rot: 0,
      fine: 0,
      filter: p.filter,
      sig: null,
      thumb: null,
    };
  };
  const a = make(crop(0, half));
  const b = make(crop(half, src.width - half));
  const idx = state.pages.indexOf(p);
  state.pages.splice(idx, 1, a, b);
  refreshThumb(a);
  refreshThumb(b);
  renderStrip();
  $('#scan-count').textContent = state.pages.length;
  $('#btn-scan-done').disabled = state.pages.length === 0;
  go('scan');
  toast('اتقسمت لصفحتين (' + state.pages.length + ' صفحة)');
}


/* ------------------------------------------------------- page annotations */
// ملاحظات على الصفحة: نص، تظليل، رسم بالقلم — كلها بإحداثيات نسبية (0..1)
// فبتفضل في مكانها مهما اتغير مقاس الصفحة، وبتتحرق على الصفحة عند التصدير.
function drawAnnots(ctx, w, h, page) {
  const list = page.annots || [];
  for (const a of list) {
    if (a.t === 'pen') {
      if (!a.pts || a.pts.length < 2) continue;
      ctx.strokeStyle = a.color || '#c0392b';
      ctx.lineWidth = Math.max(1, (a.w || 0.004) * w);
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(a.pts[0][0] * w, a.pts[0][1] * h);
      for (let i = 1; i < a.pts.length; i++) ctx.lineTo(a.pts[i][0] * w, a.pts[i][1] * h);
      ctx.stroke();
    } else if (a.t === 'hl') {
      ctx.save();
      ctx.globalAlpha = 0.38;
      ctx.fillStyle = a.color || '#ffd400';
      ctx.fillRect(a.x * w, a.y * h, a.w * w, a.h * h);
      ctx.restore();
    } else if (a.t === 'text') {
      const size = Math.max(10, (a.size || 0.045) * h);
      ctx.fillStyle = a.color || '#111';
      ctx.font = '600 ' + size + 'px Cairo, Tahoma, sans-serif';
      ctx.textBaseline = 'top';
      const lines = String(a.text || '').split('\n');
      lines.forEach((line, i) => ctx.fillText(line, a.x * w, a.y * h + i * size * 1.35));
    }
  }
  if (state.watermark && state.watermark.on && state.watermark.text) {
    ctx.save();
    ctx.globalAlpha = 0.13;
    ctx.fillStyle = '#000';
    ctx.font = '700 ' + Math.round(w * 0.09) + 'px Cairo, Tahoma, sans-serif';
    ctx.translate(w / 2, h / 2);
    ctx.rotate(-Math.PI / 6);
    ctx.textAlign = 'center';
    ctx.fillText(state.watermark.text, 0, 0);
    ctx.restore();
  }
}

function addAnnot(kind) {
  const page = editor.page;
  if (!page) return;
  if (!page.annots) page.annots = [];
  if (kind === 'text') {
    openSheet(`
      <h3>نص على الصفحة</h3>
      <textarea id="annot-text" class="field" rows="3" placeholder="اكتب اللي عايزه يظهر على الصفحة"></textarea>
      <button class="btn btn-primary wide" id="annot-save">حط النص</button>
    `);
    const save = $('#annot-save');
    if (save)
      save.addEventListener('click', () => {
        const v = (($('#annot-text') || {}).value || '').trim();
        if (!v) return;
        page.annots.push({ t: 'text', text: v, x: 0.1, y: 0.12, size: 0.042, color: '#111' });
        closeSheet();
        drawEditor();
        toast('اتضاف على الصفحة');
      });
    return;
  }
  editor.annotMode = kind;
  toast(kind === 'pen' ? 'ارسم بإيدك على الصفحة' : 'اسحب على السطر عشان تظلّله');
}

function bindAnnots() {
  const canvas = $('#editor-canvas');
  if (!canvas) return;
  const pos = (e) => {
    const r = canvas.getBoundingClientRect();
    return [
      Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)),
      Math.min(1, Math.max(0, (e.clientY - r.top) / r.height)),
    ];
  };
  let live = null;
  canvas.addEventListener('pointerdown', (e) => {
    const page = editor.page;
    if (!page || !editor.annotMode) return;
    const [x, y] = pos(e);
    if (!page.annots) page.annots = [];
    if (editor.annotMode === 'pen') {
      live = { t: 'pen', color: '#c0392b', w: 0.004, pts: [[x, y]] };
      page.annots.push(live);
    } else if (editor.annotMode === 'hl') {
      live = { t: 'hl', color: '#ffd400', x, y, w: 0, h: 0 };
      page.annots.push(live);
    }
    try { canvas.setPointerCapture(e.pointerId); } catch (err) {}
    e.preventDefault();
  });
  canvas.addEventListener('pointermove', (e) => {
    if (!live) return;
    const [x, y] = pos(e);
    const ctx = canvas.getContext('2d');
    if (live.t === 'pen') {
      const prev = live.pts[live.pts.length - 1];
      live.pts.push([x, y]);
      ctx.strokeStyle = live.color;
      ctx.lineWidth = Math.max(1, live.w * canvas.width);
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(prev[0] * canvas.width, prev[1] * canvas.height);
      ctx.lineTo(x * canvas.width, y * canvas.height);
      ctx.stroke();
    } else {
      live.w = x - live.x;
      live.h = y - live.y;
      drawEditor();
    }
  });
  const end = () => {
    if (!live) return;
    const page = editor.page;
    if (live.t === 'hl') {
      if (Math.abs(live.w) < 0.01 || Math.abs(live.h) < 0.01) page.annots.pop();
      else {
        if (live.w < 0) { live.x += live.w; live.w = -live.w; }
        if (live.h < 0) { live.y += live.h; live.h = -live.h; }
      }
    }
    live = null;
    drawEditor();
  };
  canvas.addEventListener('pointerup', end);
  canvas.addEventListener('pointercancel', end);
}

/* ------------------------------------------------------------- page render */
function renderPage(page, maxSide = 2000) {
  const src = page.orig;
  const quadPx = page.quad.map(([x, y]) => [x * src.width, y * src.height]);
  let c = warpPerspective(src, quadPx, maxSide);
  for (let i = 0; i < page.rot; i++) c = rotate90(c, 1);
  if (page.fine) c = rotateFine(c, page.fine);
  c = applyFilter(c, page.filter);
  drawAnnots(c.getContext('2d'), c.width, c.height, page);
  return c;
}

// OCR reads better on the grey render than on the hard black/white one
// (measured 8.1/10 words vs 7.7/10 on a printed Arabic page).
function renderForOcr(page, maxSide = 1700) {
  const src = page.orig;
  const quadPx = page.quad.map(([x, y]) => [x * src.width, y * src.height]);
  let c = warpPerspective(src, quadPx, maxSide);
  for (let i = 0; i < page.rot; i++) c = rotate90(c, 1);
  if (page.fine) c = rotateFine(c, page.fine);
  return applyFilter(c, 'gray');
}

async function refreshThumb(page) {
  const c = renderPage(page, 320);
  const blob = await canvasToBlob(c, 'image/jpeg', 0.8);
  page.thumb = URL.createObjectURL(blob);
  return page.thumb;
}

async function renderReview() {
  $('#review-count').textContent = state.pages.length + ' صفحة';
  const host = $('#review-list');
  const cards = [];
  for (let i = 0; i < state.pages.length; i++) {
    const p = state.pages[i];
    if (!p.thumb) await refreshThumb(p);
    const first = i === 0;
    const last = i === state.pages.length - 1;
    cards.push(`<div class="page-card">
      <div class="pc-img"><img src="${p.thumb}" alt="صفحة ${i + 1}"><span class="pc-num">${i + 1}</span></div>
      <div class="pc-tools pc-order">
        <button ${first ? 'disabled' : ''} onclick="window.__zs.movePage(${i},-1)" title="حرّك قبل">◀</button>
        <button onclick="window.__zs.rotatePage(${i})" title="لف ٩٠°">لف</button>
        <button ${last ? 'disabled' : ''} onclick="window.__zs.movePage(${i},1)" title="حرّك بعد">▶</button>
      </div>
      <div class="pc-tools">
        <button onclick="window.__zs.editPage(${i})">تعديل</button>
        <button onclick="window.__zs.placeSignature(${i})">${p.sig ? '✓ توقيع' : 'توقيع'}</button>
        <button class="danger" onclick="window.__zs.removePage(${i})">حذف</button>
      </div>
    </div>`);
  }
  host.innerHTML = cards.join('');
}

function rotatePage(i) {
  const p = state.pages[i];
  if (!p) return;
  p.rot = ((p.rot || 0) + 1) % 4;
  p.thumb = null;
  refreshThumb(p).then(() => renderReview());
}

function movePage(i, dir) {
  const j = i + dir;
  if (j < 0 || j >= state.pages.length) return;
  [state.pages[i], state.pages[j]] = [state.pages[j], state.pages[i]];
  renderReview();
}

/* ------------------------------------------------------------------ editor */
let editor = { page: null, index: -1, cropMode: false, dragIdx: -1 };

function editPage(i) {
  const page = state.pages[i];
  editor.page = page;
  editor.index = i;
  editor.cropMode = false;
  $('#fine-angle').value = page.fine || 0;
  $('#fine-out').textContent = (page.fine || 0) + '°';
  $$('#filter-chips .chip').forEach((c) => c.classList.toggle('active', c.dataset.filter === page.filter));
  $('#crop-layer').hidden = true;
  go('editor');
  drawEditor();
}

function drawEditor() {
  const page = editor.page;
  if (!page) return;
  const canvas = $('#editor-canvas');
  const out = renderPage(page, 1200);
  canvas.width = out.width;
  canvas.height = out.height;
  canvas.getContext('2d').drawImage(out, 0, 0);
  if (editor.cropMode) layoutCrop();
}

function layoutCrop() {
  const canvas = $('#editor-canvas');
  const layer = $('#crop-layer');
  const rect = canvas.getBoundingClientRect();
  const stageRect = $('.editor-stage').getBoundingClientRect();
  layer.style.width = rect.width + 'px';
  layer.style.height = rect.height + 'px';
  layer.style.left = rect.left - stageRect.left + 'px';
  layer.style.top = rect.top - stageRect.top + 'px';
  const poly = $('#crop-poly');
  const q = editor.page.quad;
  poly.setAttribute('points', q.map(([x, y]) => `${x * rect.width},${y * rect.height}`).join(' '));
  $$('#crop-layer .handle').forEach((h, i) => {
    h.style.left = q[i][0] * rect.width + 'px';
    h.style.top = q[i][1] * rect.height + 'px';
  });
}

function bindCrop() {
  const layer = $('#crop-layer');
  layer.addEventListener('pointerdown', (e) => {
    const h = e.target.closest('.handle');
    if (!h) return;
    editor.dragIdx = Number(h.dataset.i);
    h.setPointerCapture(e.pointerId);
    e.preventDefault();
  });
  layer.addEventListener('pointermove', (e) => {
    if (editor.dragIdx < 0) return;
    const canvas = $('#editor-canvas');
    const rect = canvas.getBoundingClientRect();
    const x = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
    const y = Math.min(1, Math.max(0, (e.clientY - rect.top) / rect.height));
    editor.page.quad[editor.dragIdx] = [x, y];
    layoutCrop();
  });
  layer.addEventListener('pointerup', () => {
    if (editor.dragIdx < 0) return;
    editor.dragIdx = -1;
    drawEditor();
  });
}

/* ----------------------------------------------------------------- exports */
async function fontBytes(family) {
  const dir = family === 'almarai' ? 'almarai' : 'amiri';
  const [reg, bold] = await Promise.all([
    fetch(`fonts/${dir}-regular.ttf`).then((r) => r.arrayBuffer()),
    fetch(`fonts/${dir}-bold.ttf`).then((r) => r.arrayBuffer()),
  ]);
  return { regular: reg, bold };
}

function bindWatermark() {
  const on = $('#wm-on');
  const text = $('#wm-text');
  if (!on || !text) return;
  on.checked = !!(state.watermark && state.watermark.on);
  text.value = (state.watermark && state.watermark.text) || 'Zeko Scanner';
  const apply = () => {
    state.watermark = { on: !!on.checked, text: (text.value || '').trim() || 'Zeko Scanner' };
    persist();
    state.pages.forEach((p) => (p.thumb = null));
    renderReview();
  };
  on.addEventListener('change', apply);
  text.addEventListener('change', apply);
  text.addEventListener('blur', apply);
}

function bindPdfLock() {
  const on = $('#lock-on');
  const pass = $('#lock-pass');
  const hint = $('#lock-hint');
  if (!on || !pass) return;
  const sync = () => {
    const locked = !!on.checked;
    pass.hidden = !locked;
    if (hint) hint.hidden = !locked;
    if (!locked) pass.value = '';
  };
  on.addEventListener('change', sync);
  sync();
}

function pdfPassword() {
  const on = $('#lock-on');
  const pass = $('#lock-pass');
  if (!on || !pass || !on.checked) return '';
  return (pass.value || '').trim();
}

async function stampSignature(canvas, sig) {
  if (!sig || !sig.dataUrl) return;
  const img = await new Promise((res, rej) => {
    const im = new Image();
    im.onload = () => res(im);
    im.onerror = rej;
    im.src = sig.dataUrl;
  });
  const ctx = canvas.getContext('2d');
  const r = sig.rect || { x: 0.55, y: 0.78, w: 0.32, h: 0.1 };
  ctx.drawImage(img, r.x * canvas.width, r.y * canvas.height, r.w * canvas.width, r.h * canvas.height);
}

async function exportScanPdf() {
  if (!state.pages.length) return;
  if (!requireQuota()) return;
  busy('بنجهّز صفحات الـ PDF…');
  try {
    // ضغط ذكي: جودة عالية أول، ولو الملف كبر عن الحد ننزل بالجودة والدقة
    // تدريجيًا بدل ما نضغط كل الصفحات بنفس القسوة من الأول.
    const presets = [
      { side: 2400, q: 0.94, budget: 6.5e6 },
      { side: 2200, q: 0.86, budget: 9e6 },
      { side: 1900, q: 0.78, budget: 1.4e7 },
      { side: 1600, q: 0.7, budget: Infinity },
    ];
    let pages = [];
    let used = null;
    for (const preset of presets) {
      pages = [];
      let total = 0;
      for (let i = 0; i < state.pages.length; i++) {
        const p = state.pages[i];
        const c = renderPage(p, preset.side);
        const q = p.filter === 'color' ? preset.q : Math.min(0.92, preset.q + 0.04);
        const blob = await canvasToBlob(c, 'image/jpeg', q);
        total += blob.size;
        pages.push({ jpeg: new Uint8Array(await blob.arrayBuffer()), width: c.width, height: c.height });
      }
      used = { ...preset, total };
      if (total <= preset.budget) break;
    }
    const pwd = pdfPassword();
    let bytes;
    if (pwd) {
      if (pwd.length < 4) {
        unbusy();
        toast('كلمة السر لازم ٤ حروف على الأقل');
        return;
      }
      // مسار مقفول: التوقيع بيترسم جوه الصفحة، والملف بيتكتب مشفّر
      const locked = [];
      for (const p of state.pages) {
        const c = renderPage(p, 2200);
        if (p.sig) await stampSignature(c, p.sig);
        const b = await canvasToBlob(c, 'image/jpeg', 0.92);
        locked.push({ jpeg: new Uint8Array(await b.arrayBuffer()), width: c.width, height: c.height });
      }
      bytes = writeImagePdf(locked, { pageMode: 'A4', margin: 16, password: pwd });
    } else {
      const sigs = state.pages
        .map((p, i) => (p.sig ? { id: p.sig.id, page: i, rect: p.sig.rect, png: dataUrlToBytes(p.sig.dataUrl) } : null))
        .filter(Boolean);
      bytes = await buildImagePdf({ pages, pageMode: 'A4', margin: 16, sigs });
    }
    const blob = new Blob([bytes], { type: 'application/pdf' });
    const name = `Zeko Scanner - مسح ${new Date().toLocaleDateString('ar-EG')}.pdf`;
    if (!consumeExport()) return;
    await saveAndDeliver(blob, name, 'pdf');
    toast('الـ PDF جاهز — ' + (used ? (used.total / 1048576).toFixed(1) + ' ميجا' : ''));
  } catch (e) {
    console.error(e);
    toast('حصلت مشكلة في التصدير');
  } finally {
    unbusy();
  }
}

async function exportScanWord() {
  if (!state.pages.length) return;
  if (!requireQuota()) return;
  busy('بنقرا النص من الصفحات… (أول مرة بينزّل محرك القراءة)');
  try {
    const { ocrCanvas } = await import('./ocr.js');
    const parts = [];
    let words = 0;
    let confSum = 0;
    let confCount = 0;
    for (let i = 0; i < state.pages.length; i++) {
      const c = renderForOcr(state.pages[i], 1700);
      $('#busy-text').textContent = `بنقرا صفحة ${i + 1} من ${state.pages.length}…`;
      const res = await ocrCanvas(c, (m) => {
        $('#busy-text').textContent = `بنقرا صفحة ${i + 1} من ${state.pages.length}… ${m}%`;
      });
      words += res.words;
      if (res.confidence != null) {
        confSum += res.confidence;
        confCount += 1;
      }
      parts.push((res.text || '').trim());
    }
    const body = parts.map((t, i) => `## صفحة ${i + 1}\n\n${t}`).join('\n\n');
    const bytes = buildDocx({ title: 'مستند مسكان', body });
    const blob = new Blob([bytes], { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' });
    if (!consumeExport()) return;
    await saveAndDeliver(blob, 'Zeko Scanner - مستند مسكان.docx', 'docx');
    const conf = confCount ? Math.round(confSum / confCount) : null;
    openSheet(`
      <h3>ملف Word جاهز — راجعه قبل ما تستخدمه</h3>
      <p class="sub">ده اللي المحرك قاله عن الملف ده بالظبط:</p>
      <ul class="about-list">
        <li>عدد الكلمات اللي اتقرأت: <b>${words}</b></li>
        <li>متوسط ثقة المحرك: <b>${conf == null ? 'غير متاح' : conf + '%'}</b> (ده مش مقياس لدقة الكلمات، هو بس مؤشر إن الصورة كانت واضحة ولا لأ)</li>
        <li>الجداول والأرقام والعناوين الكبيرة معروف إنها بتطلع غلط — شوفها بنفسك</li>
      </ul>
      <p class="sub">القياس الحقيقي اللي عندنا: على ورقة بسيطة وواضحة بتوصل ٨ كلمات صح من كل ١٠، وعلى مستند مطبوع كثيف فيه فقرات وجداول بتنزل لـ٤–٦. اعتبر الناتج مسودة تحتاج مراجعة.</p>
      <button class="btn btn-primary wide" onclick="window.__zs.closeSheet()">تمام</button>
    `);
  } catch (e) {
    console.error(e);
    toast('قراءة النص فشلت على الجهاز ده');
  } finally {
    unbusy();
  }
}

async function createPdf() {
  const title = $('#doc-title').value.trim();
  const body = $('#doc-body').value;
  if (!body.trim()) {
    toast('اكتب النص الأول');
    return;
  }
  if (!requireQuota()) return;
  busy('بنعمل الـ PDF…');
  try {
    const family = $('#doc-font').value;
    const bytes = await fontBytes(family);
    const pdf = await buildTextPdf({
      title,
      body,
      family,
      fontSize: Number($('#doc-size').value),
      pageSize: $('#doc-page').value,
      fontBytes: bytes,
    });
    const blob = new Blob([pdf], { type: 'application/pdf' });
    if (!consumeExport()) return;
    await saveAndDeliver(blob, `Zeko Scanner - ${slug(title) || 'مستند'}.pdf`, 'pdf');
    toast('الـ PDF جاهز');
  } catch (e) {
    console.error(e);
    toast('حصلت مشكلة في التصدير');
  } finally {
    unbusy();
  }
}

async function createWord() {
  const title = $('#doc-title').value.trim();
  const body = $('#doc-body').value;
  if (!body.trim()) {
    toast('اكتب النص الأول');
    return;
  }
  if (!requireQuota()) return;
  busy('بنعمل ملف Word…');
  try {
    const bytes = buildDocx({ title, body });
    const blob = new Blob([bytes], { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' });
    if (!consumeExport()) return;
    await saveAndDeliver(blob, `Zeko Scanner - ${slug(title) || 'مستند'}.docx`, 'docx');
    toast('ملف Word جاهز');
  } catch (e) {
    console.error(e);
    toast('حصلت مشكلة في التصدير');
  } finally {
    unbusy();
  }
}

/* ------------------------------------------------------------------ upload */
const uploads = [];

async function handleFiles(files) {
  const host = $('#upload-list');
  for (const f of Array.from(files)) {
    const item = { id: 'u' + Date.now() + Math.random().toString(36).slice(2, 5), file: f, name: f.name, status: '' };
    uploads.push(item);
  }
  renderUploads();
}

function renderUploads() {
  const host = $('#upload-list');
  host.innerHTML = uploads
    .map((u) => {
      const ext = (u.name.split('.').pop() || '').toLowerCase();
      const isImg = /^(jpg|jpeg|png|webp|gif|bmp|heic|heif)$/.test(ext);
      const kind = isImg ? 'صورة' : ext === 'docx' ? 'Word' : ext === 'txt' ? 'نص' : ext === 'pdf' ? 'PDF' : ext;
      const actions = isImg
        ? `<button onclick="window.__zs.imageToPdf('${u.id}')">→ PDF</button>`
        : ext === 'pdf'
        ? `<button onclick="window.__zs.downloadDoc('${u.id}')" disabled>PDF — اتصدّر خلاص</button>`
        : `<button onclick="window.__zs.textToPdf('${u.id}')">→ PDF</button>
           <button onclick="window.__zs.textToWord('${u.id}')">→ Word</button>`;
      return `<div class="up-item">
        <div class="u-main"><div class="u-name">${escapeHtml(u.name)}</div><div class="u-type">${kind} · ${fmtSize(u.file.size)}</div></div>
        <div class="u-act">${actions}</div>
      </div>`;
    })
    .join('');
  const images = uploads.filter((u) => /\.(jpe?g|png|webp|gif|bmp)$/i.test(u.name));
  if (images.length > 1) {
    host.insertAdjacentHTML(
      'afterbegin',
      `<button class="btn btn-primary wide" onclick="window.__zs.imagesToPdf()">اجمع ${images.length} صور في PDF واحد</button>`
    );
  }
  if (!uploads.length) host.innerHTML = '';
}

// Several picked images -> one multi-page PDF, in the order they were picked.
async function imagesToPdf() {
  const images = uploads.filter((u) => /\.(jpe?g|png|webp|gif|bmp)$/i.test(u.name));
  if (images.length < 2) return;
  if (!requireQuota()) return;
  busy('بنجهّز الصفحات…');
  try {
    const pages = [];
    for (let i = 0; i < images.length; i++) {
      $('#busy-text').textContent = `صفحة ${i + 1} من ${images.length}…`;
      const img = await loadImageFromFile(images[i].file);
      const c = imageToCanvas(img, 2200);
      const blob = await canvasToBlob(c, 'image/jpeg', 0.88);
      pages.push({ jpeg: new Uint8Array(await blob.arrayBuffer()), width: c.width, height: c.height });
    }
    const bytes = await buildImagePdf({ pages, pageMode: 'A4' });
    if (!consumeExport()) return;
    await saveAndDeliver(
      new Blob([bytes], { type: 'application/pdf' }),
      `Zeko Scanner - ${images.length} صفحات.pdf`,
      'pdf'
    );
    toast('الـ PDF جاهز');
  } catch (e) {
    console.error(e);
    toast('حصلت مشكلة في التجميع');
  } finally {
    unbusy();
  }
}

async function readTextFile(file) {
  const buf = await file.arrayBuffer();
  const utf8 = new TextDecoder('utf-8').decode(buf);
  if (/\uFFFD/.test(utf8)) {
    try {
      return new TextDecoder('windows-1256').decode(buf);
    } catch (e) {
      return utf8;
    }
  }
  return utf8;
}

async function imageToPdf(id) {
  const u = uploads.find((x) => x.id === id);
  if (!u) return;
  if (!requireQuota()) return;
  busy('بنحوّل الصورة لـ PDF…');
  try {
    const img = await loadImageFromFile(u.file);
    const c = imageToCanvas(img, 2200);
    const blob = await canvasToBlob(c, 'image/jpeg', 0.88);
    const bytes = await buildImagePdf({
      pages: [{ jpeg: new Uint8Array(await blob.arrayBuffer()), width: c.width, height: c.height }],
      pageMode: 'A4',
    });
    if (!consumeExport()) return;
    await saveAndDeliver(new Blob([bytes], { type: 'application/pdf' }), `Zeko Scanner - ${slug(u.name.replace(/\.[^.]+$/, ''))}.pdf`, 'pdf');
    toast('الـ PDF جاهز');
  } catch (e) {
    console.error(e);
    toast('مش قادر يقرا الصورة دي');
  } finally {
    unbusy();
  }
}

async function textToPdf(id) {
  const u = uploads.find((x) => x.id === id);
  if (!u) return;
  if (!requireQuota()) return;
  busy('بنعمل الـ PDF…');
  try {
    const text = u.name.toLowerCase().endsWith('.docx') ? readDocx(await u.file.arrayBuffer()) : await readTextFile(u.file);
    const bytes = await fontBytes('amiri');
    const pdf = await buildTextPdf({ title: u.name.replace(/\.[^.]+$/, ''), body: text, family: 'amiri', fontSize: 12, fontBytes: bytes });
    if (!consumeExport()) return;
    await saveAndDeliver(new Blob([pdf], { type: 'application/pdf' }), `Zeko Scanner - ${slug(u.name.replace(/\.[^.]+$/, ''))}.pdf`, 'pdf');
    toast('الـ PDF جاهز');
  } catch (e) {
    console.error(e);
    toast('حصلت مشكلة في التحويل');
  } finally {
    unbusy();
  }
}

async function textToWord(id) {
  const u = uploads.find((x) => x.id === id);
  if (!u) return;
  if (!requireQuota()) return;
  busy('بنعمل ملف Word…');
  try {
    const text = u.name.toLowerCase().endsWith('.docx') ? readDocx(await u.file.arrayBuffer()) : await readTextFile(u.file);
    const bytes = buildDocx({ title: u.name.replace(/\.[^.]+$/, ''), body: text });
    if (!consumeExport()) return;
    await saveAndDeliver(
      new Blob([bytes], { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' }),
      `Zeko Scanner - ${slug(u.name.replace(/\.[^.]+$/, ''))}.docx`,
      'docx'
    );
    toast('ملف Word جاهز');
  } catch (e) {
    console.error(e);
    toast('حصلت مشكلة في التحويل');
  } finally {
    unbusy();
  }
}

async function pdfToWord(id) {
  toast('تحويل PDF لـ Word محتاج قراءة الصفحات — مش مدعوم في النسخة دي');
}

/* -------------------------------------------------------------- signatures */
let padCtx = null;
let padDrawing = false;
let padHasInk = false;

function initPad() {
  const canvas = $('#sign-pad');
  const ratio = window.devicePixelRatio || 1;
  const rect = canvas.getBoundingClientRect();
  canvas.width = rect.width * ratio;
  canvas.height = 300 * ratio;
  canvas.style.height = '300px';
  padCtx = canvas.getContext('2d');
  padCtx.scale(ratio, ratio);
  padCtx.lineWidth = 3.2;
  padCtx.lineCap = 'round';
  padCtx.lineJoin = 'round';
  padCtx.strokeStyle = '#0B1526';
}

function padPos(e) {
  const canvas = $('#sign-pad');
  const rect = canvas.getBoundingClientRect();
  return { x: e.clientX - rect.left, y: e.clientY - rect.top };
}

function bindPad() {
  const canvas = $('#sign-pad');
  canvas.addEventListener('pointerdown', (e) => {
    padDrawing = true;
    padHasInk = true;
    $('#pad-hint').style.display = 'none';
    const p = padPos(e);
    padCtx.beginPath();
    padCtx.moveTo(p.x, p.y);
    canvas.setPointerCapture(e.pointerId);
  });
  canvas.addEventListener('pointermove', (e) => {
    if (!padDrawing) return;
    const p = padPos(e);
    padCtx.lineTo(p.x, p.y);
    padCtx.stroke();
  });
  canvas.addEventListener('pointerup', () => {
    padDrawing = false;
  });
  canvas.addEventListener('pointercancel', () => {
    padDrawing = false;
  });
}

function clearPad() {
  const canvas = $('#sign-pad');
  padCtx.clearRect(0, 0, canvas.width, canvas.height);
  padHasInk = false;
  $('#pad-hint').style.display = 'grid';
}

async function savePad() {
  if (!padHasInk) {
    toast('ارسم التوقيع الأول');
    return;
  }
  const canvas = $('#sign-pad');
  const trimmed = trimCanvas(canvas, 12);
  const dataUrl = trimmed.toDataURL('image/png');
  addSignature(dataUrl, 'توقيع مرسوم');
}

function addSignature(dataUrl, name) {
  const sig = { id: 's' + Date.now(), name, dataUrl };
  state.signatures.unshift(sig);
  persist();
  renderSignatures();
  toast('التوقيع اتحفظ');
}

function renderSignatures() {
  const host = $('#sign-list');
  if (!state.signatures.length) {
    host.innerHTML = `<div class="empty">مفيش توقيعات محفوظة. ارسم توقيعك فوق أو ارفع صورة.</div>`;
    return;
  }
  host.innerHTML = state.signatures
    .map(
      (s) => `<div class="sign-card">
        <img src="${s.dataUrl}" alt="${escapeHtml(s.name)}">
        <div class="s-name">${escapeHtml(s.name)}</div>
        <button class="s-del" onclick="window.__zs.deleteSignature('${s.id}')">×</button>
      </div>`
    )
    .join('');
}

function deleteSignature(id) {
  state.signatures = state.signatures.filter((s) => s.id !== id);
  persist();
  renderSignatures();
}

function trimCanvas(canvas, padding = 0) {
  const ctx = canvas.getContext('2d');
  const { width: w, height: h } = canvas;
  const data = ctx.getImageData(0, 0, w, h).data;
  let minX = w;
  let minY = h;
  let maxX = 0;
  let maxY = 0;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const a = data[(y * w + x) * 4 + 3];
      if (a > 12) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }
  if (minX > maxX || minY > maxY) return canvas;
  minX = Math.max(0, minX - padding);
  minY = Math.max(0, minY - padding);
  maxX = Math.min(w - 1, maxX + padding);
  maxY = Math.min(h - 1, maxY + padding);
  const out = makeCanvas(maxX - minX + 1, maxY - minY + 1);
  out.getContext('2d').drawImage(canvas, minX, minY, out.width, out.height, 0, 0, out.width, out.height);
  return out;
}

// Turn a photo of a signature into a transparent PNG: crop to the ink and make
// the paper white transparent.
async function signatureFromImage(file) {
  const img = await loadImageFromFile(file);
  const c = imageToCanvas(img, 1600);
  const ctx = c.getContext('2d');
  const imgData = ctx.getImageData(0, 0, c.width, c.height);
  const d = imgData.data;
  // estimate paper level from the borders
  let paper = 0;
  let count = 0;
  const sample = (x, y) => {
    const i = (y * c.width + x) * 4;
    const lum = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
    paper += lum;
    count++;
  };
  for (let x = 0; x < c.width; x += 4) {
    sample(x, 1);
    sample(x, c.height - 2);
  }
  for (let y = 0; y < c.height; y += 4) {
    sample(1, y);
    sample(c.width - 2, y);
  }
  paper = count ? paper / count : 245;
  const floor = Math.min(200, paper - 45);
  for (let i = 0; i < d.length; i += 4) {
    const lum = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
    let a = Math.round(((paper - lum) / Math.max(18, paper - floor)) * 255);
    a = Math.max(0, Math.min(255, a));
    if (a < 10) a = 0;
    d[i] = 18;
    d[i + 1] = 24;
    d[i + 2] = 38;
    d[i + 3] = a;
  }
  ctx.putImageData(imgData, 0, 0);
  const trimmed = trimCanvas(c, 10);
  return trimmed.toDataURL('image/png');
}

/* ------------------------------------------------------- signature placing */
function openSignaturePlacement(pageIndex) {
  if (!state.signatures.length) {
    openSheet(`
      <h3>مفيش توقيع محفوظ</h3>
      <p class="sub">ارسم توقيعك مرة واحدة أو ارفع صورة توقيع، وبعدها تحطه على أي صفحة.</p>
      <button class="btn btn-primary wide" onclick="window.__zs.closeSheet();window.__zs.go('sign')">افتح التوقيعات</button>
    `);
    return;
  }
  const page = state.pages[pageIndex];
  openSheet(`
    <h3>حط توقيع على صفحة ${pageIndex + 1}</h3>
    <p class="sub">اختار التوقيع، وبعدها حرّكه وكبّره بإصبعك.</p>
    <div class="sig-pick">
      ${state.signatures
        .map((s) => `<button onclick="window.__zs.pickSignature('${s.id}',${pageIndex})"><img src="${s.dataUrl}" alt=""></button>`)
        .join('')}
    </div>
  `);
}

async function pickSignature(sigId, pageIndex) {
  const sig = state.signatures.find((s) => s.id === sigId);
  if (!sig) return;
  const page = state.pages[pageIndex];
  if (!page.thumb) await refreshThumb(page);
  page.sig = page.sig && page.sig.id === sigId ? page.sig : { id: sigId, dataUrl: sig.dataUrl, rect: { x: 0.55, y: 0.78, w: 0.32, h: 0.1 } };
  openPlacementEditor(pageIndex);
}

function openPlacementEditor(pageIndex) {
  const page = state.pages[pageIndex];
  const sig = page.sig;
  if (!sig) return;
  openSheet(`
    <h3>مكان التوقيع — صفحة ${pageIndex + 1}</h3>
    <p class="sub">اسحب التوقيع عشان تحرّكه، ومن الدايرة اللي تحت تكبّره أو تصغّره.</p>
    <div class="place-wrap" id="place-wrap">
      <img class="page-bg" src="${page.thumb}" alt="">
      <div class="sig-box" id="sig-box">
        <img src="${sig.dataUrl}" alt="">
        <span class="rz" id="sig-rz"></span>
      </div>
    </div>
    <div class="row gap">
      <button class="btn btn-ghost" onclick="window.__zs.clearSignature(${pageIndex})">شيل التوقيع</button>
      <button class="btn btn-primary" onclick="window.__zs.closeSheet()">تم</button>
    </div>
  `);
  requestAnimationFrame(() => bindPlacement(pageIndex));
}

function bindPlacement(pageIndex) {
  const page = state.pages[pageIndex];
  const box = $('#sig-box');
  const wrap = $('#place-wrap');
  const rz = $('#sig-rz');
  if (!box || !wrap) return;
  const apply = () => {
    const r = page.sig.rect;
    box.style.left = r.x * 100 + '%';
    box.style.top = r.y * 100 + '%';
    box.style.width = r.w * 100 + '%';
    box.style.height = r.h * 100 + '%';
  };
  apply();

  let mode = null;
  let start = null;

  const down = (e, m) => {
    mode = m;
    const wr = wrap.getBoundingClientRect();
    start = { x: e.clientX, y: e.clientY, rect: { ...page.sig.rect }, wr };
    e.preventDefault();
  };
  box.addEventListener('pointerdown', (e) => {
    if (e.target === rz) return;
    down(e, 'move');
    box.setPointerCapture(e.pointerId);
  });
  rz.addEventListener('pointerdown', (e) => {
    down(e, 'resize');
    rz.setPointerCapture(e.pointerId);
    e.stopPropagation();
  });
  const move = (e) => {
    if (!mode) return;
    const dx = (e.clientX - start.x) / start.wr.width;
    const dy = (e.clientY - start.y) / start.wr.height;
    const r = page.sig.rect;
    if (mode === 'move') {
      r.x = Math.min(1 - r.w, Math.max(0, start.rect.x + dx));
      r.y = Math.min(1 - r.h, Math.max(0, start.rect.y + dy));
    } else {
      const aspect = r.h / r.w || 0.4;
      r.w = Math.min(1 - r.x, Math.max(0.08, start.rect.w + dx));
      r.h = Math.min(1 - r.y, r.w * aspect);
    }
    apply();
  };
  const up = () => {
    mode = null;
    persist();
  };
  box.addEventListener('pointermove', move);
  rz.addEventListener('pointermove', move);
  window.addEventListener('pointermove', move);
  box.addEventListener('pointerup', up);
  rz.addEventListener('pointerup', up);
  window.addEventListener('pointerup', up);
}

function clearSignature(pageIndex) {
  state.pages[pageIndex].sig = null;
  closeSheet();
  if (state.view === 'scan') renderReview();
}

/* --------------------------------------------------------------- sheet/plan */
function openSheet(html) {
  $('#sheet').innerHTML = html;
  $('#overlay').hidden = false;
}
function closeSheet() {
  $('#overlay').hidden = true;
}

function renderPlan() {
  // static markup in HTML; only the activation state changes
}

function activatePro() {
  openSheet(`
    <h3>كود التفعيل</h3>
    <p class="sub">اكتب الكود اللي وصلك من صاحب البرنامج. التفعيل بيشتغل على الجهاز ده أوفلاين.</p>
    <label class="field"><input id="code-input" placeholder="ZS-PRO-XXXX-XXXX" autocomplete="off"></label>
    <button class="btn btn-primary wide" onclick="window.__zs.checkCode()">تفعيل</button>
    <button class="btn btn-ghost wide" onclick="window.__zs.closeSheet()">إلغاء</button>
  `);
}

function checkCode() {
  const raw = ($('#code-input').value || '').trim().toUpperCase().replace(/\s+/g, '');
  if (validCode(raw)) {
    state.pro = true;
    persist();
    closeSheet();
    renderPlanCard();
    saveSubRecord({ name: 'تفعيل بكود', plan: 'Pro', amount: 0, date: Date.now(), status: 'paid' });
    toast('تم تفعيل Pro على الجهاز ده');
  } else {
    toast('الكود مش صح');
  }
}

function validCode(code) {
  const m = /^ZS-PRO-([A-Z0-9]{4})-([A-Z0-9]{4})$/.exec(code);
  if (!m) return false;
  const serial = m[1];
  let h = 0;
  for (const ch of serial) h = (h * 31 + ch.charCodeAt(0)) % 46656;
  const expect = h.toString(36).toUpperCase().padStart(3, '0');
  return m[2].slice(1) === expect;
}


/* ------------------------------------------------------ native camera path */
function nativeCameraAvailable() {
  const C = window.Capacitor;
  // جوه التطبيق: مسار input capture شغال دايمًا، حتى لو مفيش أي إضافة كاميرا
  return !!(C && typeof C.isNativePlatform === 'function' && C.isNativePlatform());
}

function setCamPath(label) {
  state.camPath = label;
  const el = $('#cam-path');
  if (el) el.textContent = 'مسار الكاميرا: ' + label;
}

async function acceptBase64(b64, format) {
  const bin = atob(b64 || '');
  if (!bin.length) throw new Error('empty-photo');
  const u8 = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
  const fmt = format === 'png' ? 'png' : 'jpeg';
  const file = new File([u8], 'scan-' + Date.now() + '.' + fmt, { type: 'image/' + fmt });
  await addPageFromFile(file);
  showReview();
  toast('الصفحة اتضافت (' + state.pages.length + ')');
}

// المسار صفر: input type=file مع capture — بيفتح كاميرا النظام جوه الويب فيو
// من غير أي إضافة ولا نشاط مخصص. ده أبسط مسار وأول واحد بنجربه.
function shootWithInputCapture() {
  return new Promise((resolve, reject) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'image/*';
    input.setAttribute('capture', 'environment');
    input.style.cssText = 'position:fixed;left:-9999px;top:0;width:1px;height:1px;opacity:0';
    let done = false;
    const finish = (fn, arg) => {
      if (done) return;
      done = true;
      window.removeEventListener('focus', onFocus);
      try { input.remove(); } catch (e) {}
      fn(arg);
    };
    const onFocus = () => {
      setTimeout(() => {
        if (!done) {
          state.lastCapture = 'input: رجع من غير صورة';
          finish(reject, new Error('cancelled'));
        }
      }, 2500);
    };
    input.addEventListener('change', async () => {
      const f = (input.files || [])[0];
      if (!f) {
        state.lastCapture = 'input: مفيش ملف';
        finish(reject, new Error('no-file'));
        return;
      }
      state.lastCapture = 'input: صورة وصلت (' + f.size + ' بايت)';
      try {
        await addPageFromFile(f);
        showReview();
        finish(resolve, true);
      } catch (e) {
        finish(reject, e);
      }
    });
    document.body.appendChild(input);
    window.addEventListener('focus', onFocus);
    input.click();
  });
}

function cameraDiagnostics() {
  const C = window.Capacitor;
  const has = (x) => (x ? 'موجود' : 'مش موجود');
  const lines = [
    'window.Capacitor: ' + has(C),
    'isNativePlatform: ' + has(C && C.isNativePlatform && C.isNativePlatform()),
    'كاميرا كاباسيتور: ' + has(C && C.Plugins && C.Plugins.Camera),
    'كاميرا جافا (ZekoCamera): ' + has(C && C.Plugins && C.Plugins.ZekoCamera),
    'آخر محاولة التقاط: ' + (state.lastCapture || 'لسه مفيش محاولة'),
    'المسار اللي اشتغل قبل كده: ' + (state.camPath || 'لسه'),
  ];
  alert(lines.join('\n'));
}

// المسار الأول: الكاميرا المكتوبة جوه التطبيق (جافا). لو فشلت، بنروح لكاميرا كاباسيتور.
async function shootNativeCamera() {
  const P = window.Capacitor.Plugins || {};
  // ١) input capture
  try {
    await shootWithInputCapture();
    setCamPath('input capture (كاميرا النظام)');
    return;
  } catch (e) {
    const m = String((e && e.message) || e || '');
    if (/cancel/i.test(m)) return;
    console.warn('input capture failed:', m);
    setCamPath('input capture مجابش صورة — بجرب كاميرا التطبيق');
  }
  // ٢) الكاميرا المكتوبة جوه التطبيق (جافا)
  if (P.ZekoCamera && typeof P.ZekoCamera.takePicture === 'function') {
    try {
      const res = await P.ZekoCamera.takePicture({});
      await acceptBase64(res && res.base64, res && res.format);
      setCamPath('كاميرا التطبيق (جافا)');
      return;
    } catch (e) {
      const msg = String((e && (e.message || e.errorMessage)) || e || '');
      if (/cancel/i.test(msg)) return;
      console.warn('ZekoCamera failed:', msg);
      state.lastCapture = 'java: ' + msg;
      setCamPath('الكاميرا الأصلية فشلت (' + msg + ') — بجرب المسار التاني');
    }
  }
  if (!P.Camera) {
    toast('مفيش كاميرا متاحة على الجهاز ده');
    return;
  }
  try {
    const photo = await P.Camera.getPhoto({
      source: 'CAMERA',
      resultType: 'base64',
      quality: 92,
      width: 2600,
      correctOrientation: true,
      saveToGallery: false,
      promptLabelHeader: 'مسح صفحة',
      promptLabelPicture: 'صوّر',
      promptLabelPhoto: 'من المعرض',
      promptLabelCancel: 'إلغاء',
    });
    await acceptBase64(photo && photo.base64String, photo && photo.format);
    state.lastCapture = 'capacitor: صورة وصلت';
    setCamPath('إضافة كاباسيتور');
  } catch (e) {
    const msg = String((e && (e.message || e.errorMessage)) || e || '');
    if (/cancel/i.test(msg)) return;
    console.error(e);
    state.lastCapture = 'capacitor: ' + msg;
    setCamPath('الكاميرا فشلت (' + msg + ')');
    toast('مش قادر أفتح الكاميرا');
  }
}

function paintOwnerLine() {
  const html = `<div class="owner-footer"><span class="of-ar">${OWNER_LINE.ar}</span><span class="of-en">${OWNER_LINE.en}</span></div>`;
  ['home', 'plan'].forEach((v) => {
    const el = document.getElementById('view-' + v);
    if (el && !el.querySelector('.owner-footer')) el.insertAdjacentHTML('beforeend', html);
  });
  document.querySelectorAll('[data-owner-ar]').forEach((n) => (n.textContent = OWNER_LINE.ar));
  document.querySelectorAll('[data-owner-en]').forEach((n) => (n.textContent = OWNER_LINE.en));
}

function initNativeCamera() {
  if (!nativeCameraAvailable()) return;
  document.body.classList.add('has-native-camera');
  const open = $('#btn-open-camera');
  if (open) open.textContent = 'صوّر صفحة بكاميرا الموبايل';
  const note = document.querySelector('#camera-empty p');
  if (note) note.textContent = 'بتفتح بكاميرا الموبايل وترجع للبرنامج';
  const shutter = $('#btn-capture');
  if (shutter) shutter.hidden = true;
}



/* --------------------------------------------------- manual payment (InstaPay) */
function renderPayBox() {
  const box = $('#pay-box');
  if (!box) return;
  const cfg = effectiveConfig();
  const pending = subRecords().find((r) => r.status === 'pending');
  const number = cfg.payNumber
    ? `<div class="pay-target"><span>${cfg.payMethod}</span><b dir="ltr">${cfg.payNumber}</b>
         <span class="pay-name">باسم ${cfg.payName}</span></div>`
    : '<p class="hint">رقم التحصيل بيتحط من لوحة المالك.</p>';
  box.innerHTML = `
    <h3>الدفع اليدوي</h3>
    ${number}
    <ol class="pay-steps">
      <li>حوّل مبلغ الخطة على الرقم اللي فوق.</li>
      <li>خد رقم العملية من التطبيق اللي حوّلت منه.</li>
      <li>اكتب الرقم هنا واضغط إرسال، والاشتراك يتفعّل بعد التأكيد.</li>
    </ol>
    ${
      pending
        ? `<div class="pay-pending"><b>طلبك مستني تأكيد</b><span>رقم العملية: <span dir="ltr">${pending.ref || ''}</span></span>
             <span>الخطة: ${pending.plan || 'Pro'} — ${pending.amount || 0} جنيه</span></div>`
        : `<input id="pay-ref" class="field" placeholder="رقم العملية أو رقم المحفظة" autocomplete="off" dir="ltr" />
           <button class="btn btn-primary wide" id="btn-pay-send">إرسال طلب الاشتراك</button>`
    }`;
  const send = $('#btn-pay-send');
  if (send)
    send.addEventListener('click', () => {
      const ref = (($('#pay-ref') || {}).value || '').trim();
      if (ref.length < 4) {
        toast('اكتب رقم العملية صح');
        return;
      }
      const price = (CONFIG.prices || {})[billingCycle] || 0;
      saveSubRecord({
        name: 'طلب من الجهاز ده',
        plan: billingCycle === 'yearly' ? 'Pro سنوي' : billingCycle === 'lifetime' ? 'Pro مدى الحياة' : 'Pro شهري',
        cycle: billingCycle,
        amount: price,
        ref,
        date: Date.now(),
        status: 'pending',
      });
      renderPayBox();
      toast('الطلب اتسجل — مستني تأكيد المالك');
    });
}

function approveRequest(index) {
  const all = subRecords();
  const rec = all[index];
  if (!rec) return;
  rec.status = 'paid';
  rec.approvedAt = Date.now();
  rec.days = rec.cycle === 'yearly' ? 365 : rec.cycle === 'lifetime' ? 36500 : 30;
  all[index] = rec;
  localStorage.setItem('zs_subs', JSON.stringify(all));
  state.pro = true;
  persist();
  renderPlanCard();
  renderOwner();
  toast('الاشتراك اتفعّل');
}

/* ------------------------------------------------------------- owner panel */
function subRecords() {
  try {
    return JSON.parse(localStorage.getItem('zs_subs') || '[]');
  } catch (e) {
    return [];
  }
}

function saveSubRecord(rec) {
  const all = subRecords();
  all.unshift(rec);
  localStorage.setItem('zs_subs', JSON.stringify(all.slice(0, 500)));
}

async function renderOwner() {
  const box = $('#owner-body');
  if (!box) return;
  if (!state.ownerUnlocked) {
    box.innerHTML = `
      <div class="card owner-lock">
        <h3>لوحة المالك</h3>
        <p class="sub">مخصصة لصاحب البرنامج فقط.</p>
        <input id="owner-pass" class="field" type="password" placeholder="كلمة سر المالك" autocomplete="off" />
        <button class="btn btn-primary wide" id="btn-owner-enter">دخول</button>
        <p class="hint" id="owner-err"></p>
      </div>`;
    const submit = async () => {
      const val = ($('#owner-pass') || {}).value || '';
      const ok = await checkOwnerPass(val);
      if (!ok) {
        $('#owner-err').textContent = 'كلمة السر مش صح';
        return;
      }
      state.ownerUnlocked = true;
      state.pro = true;
      persist();
      renderPlanCard();
      renderOwner();
    };
    $('#btn-owner-enter').addEventListener('click', submit);
    $('#owner-pass').addEventListener('keydown', (e) => {
      if (e.key === 'Enter') submit();
    });
    return;
  }

  let docCount = 0;
  try {
    docCount = (await listDocs()).length;
  } catch (e) {
    docCount = 0;
  }
  const subs = subRecords();
  const paid = subs.filter((r) => r.status === 'paid');
  const pending = subs.filter((r) => r.status === 'pending');
  const total = paid.reduce((a, r) => a + (Number(r.amount) || 0), 0);
  const fmt = (t) => new Date(t).toLocaleDateString('ar-EG', { year: 'numeric', month: 'long', day: 'numeric' });
  const cfg = effectiveConfig();

  const pendingRows = pending.length
    ? pending
        .map((r) => {
          const idx = subs.indexOf(r);
          return `<tr><td dir="ltr">${r.ref || ''}</td><td>${r.plan || 'Pro'}</td><td>${r.amount || 0} جنيه</td>
            <td>${fmt(r.date)}</td><td><button class="btn btn-primary sm" data-approve="${idx}">تأكيد</button></td></tr>`;
        })
        .join('')
    : '<tr><td colspan="5" class="empty-row">مفيش طلبات مستنية</td></tr>';

  const paidRows = paid.length
    ? paid
        .map(
          (r) => `<tr><td dir="ltr">${r.ref || '—'}</td><td>${r.plan || 'Pro'}</td><td>${r.amount || 0} جنيه</td>
          <td>${fmt(r.date)}</td><td>${r.days || 30} يوم</td></tr>`
        )
        .join('')
    : '<tr><td colspan="5" class="empty-row">مفيش اشتراكات مفعّلة</td></tr>';

  box.innerHTML = `
    <div class="owner-stats">
      <div class="stat"><b>${paid.length}</b><span>مشترك مدفوع</span></div>
      <div class="stat"><b>${pending.length}</b><span>طلب مستني</span></div>
      <div class="stat"><b>${total}</b><span>إجمالي التحصيل (جنيه)</span></div>
      <div class="stat"><b>${docCount}</b><span>مستندات على الجهاز</span></div>
    </div>

    <div class="card">
      <h3>طلبات الاشتراك</h3>
      <table class="owner-table">
        <thead><tr><th>رقم العملية</th><th>الخطة</th><th>المبلغ</th><th>التاريخ</th><th>إجراء</th></tr></thead>
        <tbody>${pendingRows}</tbody>
      </table>
    </div>

    <div class="card">
      <h3>الاشتراكات المفعّلة</h3>
      <table class="owner-table">
        <thead><tr><th>رقم العملية</th><th>الخطة</th><th>المبلغ</th><th>التاريخ</th><th>المدة</th></tr></thead>
        <tbody>${paidRows}</tbody>
      </table>
    </div>

    <div class="card">
      <h3>إعدادات الدفع</h3>
      <label class="lbl">رقم التحصيل (${cfg.payMethod})</label>
      <input id="own-pay-number" class="field" dir="ltr" value="${cfg.payNumber || ''}" placeholder="01000000000" />
      <label class="lbl">الاسم على الرقم</label>
      <input id="own-pay-name" class="field" value="${cfg.payName || ''}" />
      <label class="lbl">مدة التجربة المجانية (أيام)</label>
      <input id="own-trial" class="field" type="number" min="1" max="90" value="${cfg.trialDays}" />
      <button class="btn btn-primary wide" id="btn-own-save">حفظ الإعدادات</button>
      <p class="hint">التغيير ده بيتحفظ على الجهاز ده. لو عايزه لكل المستخدمين من غير تحديث التطبيق، حُط نفس القيم في config.json على الموقع.</p>
    </div>

    <button class="btn btn-ghost wide" id="btn-owner-lock">اقفل اللوحة</button>
    <p class="hint">الأرقام دي من الجهاز ده. لما يبقى فيه سيرفر، نفس الشاشة هتقرا المشتركين الحقيقيين منه.</p>`;

  box.querySelectorAll('[data-approve]').forEach((btn) =>
    btn.addEventListener('click', () => approveRequest(Number(btn.dataset.approve)))
  );
  const saveBtn = $('#btn-own-save');
  if (saveBtn)
    saveBtn.addEventListener('click', () => {
      CONFIG = saveConfigLocal({
        payNumber: ($('#own-pay-number') || {}).value.trim(),
        payName: ($('#own-pay-name') || {}).value.trim(),
        trialDays: Math.max(1, Number(($('#own-trial') || {}).value) || CONFIG.trialDays),
      });
      renderPayBox();
      renderOwner();
      toast('الإعدادات اتحفظت');
    });
  const lock = $('#btn-owner-lock');
  if (lock)
    lock.addEventListener('click', () => {
      state.ownerUnlocked = false;
      renderOwner();
    });
}

/* -------------------------------------------------------------------- init */
function bindEvents() {
  document.body.addEventListener('click', (e) => {
    const goEl = e.target.closest('[data-go]');
    if (goEl) {
      e.preventDefault();
      go(goEl.dataset.go);
    }
  });
  $('#btn-about').addEventListener('click', () => go('about'));
  const ownerLink = $('#btn-owner-open');
  if (ownerLink)
    ownerLink.addEventListener('click', () => {
      go('owner');
      renderOwner();
    });
  $('#btn-open-camera').addEventListener('click', () => {
    if (nativeCameraAvailable()) shootNativeCamera();
    else startCamera();
  });
  $('#btn-capture').addEventListener('click', captureFrame);
  $('#btn-torch').addEventListener('click', async () => {
    const track = state.stream && state.stream.getVideoTracks()[0];
    if (!track) return;
    state.torchOn = !state.torchOn;
    try {
      await track.applyConstraints({ advanced: [{ torch: state.torchOn }] });
    } catch (e) {
      toast('الفلاش مش متاح');
    }
  });
  $('#btn-scan-done').addEventListener('click', showReview);
  $('#btn-scan-more').addEventListener('click', () => {
    if (nativeCameraAvailable()) shootNativeCamera();
    else showCamera();
  });
  bindWatermark();
  bindPdfLock();
  $('#btn-export-pdf').addEventListener('click', exportScanPdf);
  $('#btn-export-word').addEventListener('click', exportScanWord);
  const copyText = $('#btn-copy-text');
  if (copyText) copyText.addEventListener('click', copyScanText);
  const xlsBtn = $('#btn-export-xlsx');
  if (xlsBtn) xlsBtn.addEventListener('click', exportScanExcel);
  const pptBtn = $('#btn-export-pptx');
  if (pptBtn) pptBtn.addEventListener('click', exportScanPptx);
  const docsSearch = $('#docs-search');
  if (docsSearch)
    docsSearch.addEventListener('input', (e) => {
      state.docsQuery = e.target.value || '';
      paintDocs();
    });
  const bkBtns = [
    ['#btn-docs-backup', backupAll],
    ['#btn-docs-restore', () => { const i = $('#backup-input'); if (i) i.click(); }],
    ['#btn-merge-docs', mergeSelected],
    ['#btn-clear-sel', clearDocSel],
  ];
  bkBtns.forEach(([sel, fn]) => {
    const el = $(sel);
    if (el) el.addEventListener('click', fn);
  });
  const bkInput = $('#backup-input');
  if (bkInput)
    bkInput.addEventListener('change', async (e) => {
      const f = (e.target.files || [])[0];
      e.target.value = '';
      if (f) await restoreBackup(f);
    });

  const pickInput = document.createElement('input');
  pickInput.type = 'file';
  pickInput.accept = 'image/*';
  pickInput.multiple = true;
  pickInput.id = 'photo-input';
  document.body.appendChild(pickInput);
  pickInput.addEventListener('change', async () => {
    for (const f of Array.from(pickInput.files || [])) await addPageFromFile(f);
    if (state.pages.length) showReview();
  });
  $('#btn-pick-photo').addEventListener('click', () => pickInput.click());
  $('#btn-camera-pick').addEventListener('click', () => pickInput.click());


  // subscription screen
  let billingCycle = 'monthly';
  const cycleBtns = Array.from(document.querySelectorAll('.cycle-btn'));
  const paintPlan = () => {
    const price = (CONFIG.prices || {})[billingCycle] || 0;
    const el = $('#pro-price');
    if (el) el.textContent = String(price);
    const unit = $('#pro-unit');
    const units = { monthly: 'جنيه / شهر', yearly: 'جنيه / سنة', lifetime: 'جنيه / مرة واحدة' };
    if (unit) unit.textContent = units[billingCycle] || 'جنيه';
    const note = $('#pro-note');
    if (note)
      note.textContent =
        billingCycle === 'yearly'
          ? 'يعني ' + Math.round(price / 12) + ' جنيه في الشهر — الأوفر، تدفع مرة واحدة في السنة'
          : billingCycle === 'lifetime'
          ? 'تدفع مرة واحدة، والبرنامج ليك للأبد بدون تجديد'
          : 'يتجدد شهريًا، وتقدر تلغي في أي وقت';
    cycleBtns.forEach((b) => b.classList.toggle('is-active', b.dataset.cycle === billingCycle));
  };
  cycleBtns.forEach((b) =>
    b.addEventListener('click', () => {
      billingCycle = b.dataset.cycle;
      paintPlan();
    })
  );
  paintPlan();
  renderPayBox();
  const subscribeBtn = $('#btn-subscribe');
  if (subscribeBtn)
    subscribeBtn.addEventListener('click', () => {
      const box = $('#pay-box');
      if (box) box.scrollIntoView({ behavior: 'smooth', block: 'center' });
      toast('حوّل المبلغ واكتب رقم العملية تحت');
    });
  const cardBtn = $('#btn-card-mode');
  if (cardBtn) cardBtn.addEventListener('click', startCardMode);
  const diagBtn = $('#btn-cam-diag');
  if (diagBtn) diagBtn.addEventListener('click', cameraDiagnostics);
  initNativeCamera();
  paintOwnerLine();

  // editor
  $('#btn-editor-close').addEventListener('click', () => go('scan'));
  const annotText = $('#btn-annot-text');
  if (annotText) annotText.addEventListener('click', () => addAnnot('text'));
  const annotHl = $('#btn-annot-hl');
  if (annotHl) annotHl.addEventListener('click', () => addAnnot('hl'));
  const annotPen = $('#btn-annot-pen');
  if (annotPen) annotPen.addEventListener('click', () => addAnnot('pen'));
  const annotClear = $('#btn-annot-clear');
  if (annotClear)
    annotClear.addEventListener('click', () => {
      if (editor.page) {
        editor.page.annots = [];
        drawEditor();
        toast('التعديلات اتشالت');
      }
    });
  bindAnnots();
  const splitBtn = $('#btn-editor-split');
  if (splitBtn) splitBtn.addEventListener('click', splitPage);
  $('#btn-rot-l').addEventListener('click', () => {
    editor.page.rot = (editor.page.rot + 3) % 4;
    drawEditor();
  });
  $('#btn-rot-r').addEventListener('click', () => {
    editor.page.rot = (editor.page.rot + 1) % 4;
    drawEditor();
  });
  $('#btn-crop').addEventListener('click', () => {
    editor.cropMode = !editor.cropMode;
    $('#crop-layer').hidden = !editor.cropMode;
    if (editor.cropMode) layoutCrop();
  });
  $('#btn-reset').addEventListener('click', () => {
    editor.page.quad = [[0.03, 0.03], [0.97, 0.03], [0.97, 0.97], [0.03, 0.97]];
    editor.page.rot = 0;
    editor.page.fine = 0;
    editor.page.filter = 'color';
    $('#fine-angle').value = 0;
    $('#fine-out').textContent = '0°';
    $$('#filter-chips .chip').forEach((c) => c.classList.toggle('active', c.dataset.filter === 'color'));
    drawEditor();
  });
  $('#fine-angle').addEventListener('input', (e) => {
    editor.page.fine = Number(e.target.value);
    $('#fine-out').textContent = e.target.value + '°';
    clearTimeout(window.__fineT);
    window.__fineT = setTimeout(drawEditor, 120);
  });
  $('#filter-chips').addEventListener('click', (e) => {
    const chip = e.target.closest('.chip');
    if (!chip) return;
    editor.page.filter = chip.dataset.filter;
    $$('#filter-chips .chip').forEach((c) => c.classList.toggle('active', c === chip));
    drawEditor();
  });
  $('#btn-editor-apply').addEventListener('click', async () => {
    await refreshThumb(editor.page);
    renderStrip();
    go('scan');
  });
  $('#btn-editor-delete').addEventListener('click', () => {
    const i = editor.index;
    state.pages.splice(i, 1);
    renderStrip();
    go('scan');
  });
  bindCrop();

  // create
  $('#btn-create-pdf').addEventListener('click', createPdf);
  $('#btn-create-word').addEventListener('click', createWord);
  $('#doc-title').addEventListener('input', (e) => {
    state.createDraft.title = e.target.value;
    persist();
  });
  $('#doc-body').addEventListener('input', (e) => {
    state.createDraft.body = e.target.value;
    persist();
  });

  // upload
  $('#file-input').addEventListener('change', (e) => handleFiles(e.target.files));

  // signatures
  $('#btn-sign-clear').addEventListener('click', clearPad);
  $('#btn-sign-save').addEventListener('click', savePad);
  $('#btn-sign-upload').addEventListener('click', () => $('#sign-file').click());
  $('#sign-file').addEventListener('change', async (e) => {
    const f = (e.target.files || [])[0];
    if (!f) return;
    busy('بنشيل خلفية الورقة…');
    try {
      const dataUrl = await signatureFromImage(f);
      addSignature(dataUrl, 'توقيع من صورة');
    } catch (err) {
      console.error(err);
      toast('مش قادر يقرا الصورة');
    } finally {
      unbusy();
      e.target.value = '';
    }
  });

  $('#overlay').addEventListener('click', (e) => {
    if (e.target.id === 'overlay') closeSheet();
  });
  $('#btn-activate').addEventListener('click', activatePro);
}

function renderPlanCard() {
  renderHome();
}

window.__zs = {
  _state: state,
  rotatePage,
  startCardMode,
  detectPageQuad,
  splitPage,
  go,
  closeSheet,
  removePage,
  editPage,
  movePage,
  downloadDoc,
  removeDoc,
  renameDoc,
  setDocFolder,
  assignFolder,
  setFolderAt,
  toggleDocSel,
  mergeSelected,
  compressDoc,
  splitDoc,
  exportScanExcel,
  exportScanPptx,
  backupAll,
  copyScanText,
  imageToPdf,
  imagesToPdf,
  textToPdf,
  textToWord,
  pdfToWord,
  deleteSignature,
  pickSignature,
  clearSignature,
  placeSignature: openSignaturePlacement,
  checkCode,
};

function init() {
  restore();
  bindEvents();
  bindPad();
  initPad();
  $('#year').textContent = new Date().getFullYear();
  renderHome();
  renderSignatures();
  renderUploads();
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }
  // keep the review list in sync when pages change from the sheet
  window.addEventListener('resize', () => {
    if (editor.page && editor.cropMode) layoutCrop();
  });
}

document.addEventListener('DOMContentLoaded', init);
export { state };
