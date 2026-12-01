// Shared helpers: GAS API calls, document rendering (PDF / image), fonts, field text drawing.
import * as pdfjsLib from 'https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.min.mjs';
import { getGasUrl, getToken, setToken } from './config.js';

const PDFJS_CDN = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38';
pdfjsLib.GlobalWorkerOptions.workerSrc = `${PDFJS_CDN}/build/pdf.worker.min.mjs`;

export const FONTS = [
  { family: 'Noto Sans KR', label: '본고딕 (Noto Sans KR)' },
  { family: 'Noto Serif KR', label: '본명조 (Noto Serif KR)' },
  { family: 'Nanum Gothic', label: '나눔고딕' },
  { family: 'Nanum Myeongjo', label: '나눔명조' },
  { family: 'Gowun Dodum', label: '고운돋움' },
  { family: 'Gowun Batang', label: '고운바탕' },
  { family: 'Nanum Pen Script', label: '나눔손글씨 펜' },
];

export const FIELD_TYPES = {
  text: { label: '텍스트', icon: 'T', w: 0.25, h: 0.03 },
  textarea: { label: '여러 줄 텍스트', icon: '¶', w: 0.4, h: 0.08 },
  date: { label: '날짜', icon: '📅', w: 0.2, h: 0.03 },
  checkbox: { label: '체크박스', icon: '✓', w: 0.025, h: 0.018 },
  signature: { label: '서명', icon: '✍', w: 0.2, h: 0.06 },
};

export function loadFontStylesheet() {
  if (document.getElementById('gfonts')) return;
  const fams = FONTS.map((f) => 'family=' + f.family.replace(/ /g, '+') + ':wght@400;700').join('&');
  const link = document.createElement('link');
  link.id = 'gfonts';
  link.rel = 'stylesheet';
  link.href = `https://fonts.googleapis.com/css2?${fams}&display=swap`;
  document.head.appendChild(link);
}

/** Waits until the given font can render `text` (needed before drawing on canvas). */
export async function ensureFont(family, text = '가나다abc123', px = 16) {
  try { await document.fonts.load(`${px}px "${family}"`, text || 'a'); } catch { /* fallback font is fine */ }
}

// ---------- GAS API ----------
function isAdminPage() {
  const p = location.pathname.split('/').pop() || '';
  return ['admin.html', 'editor.html', 'submissions.html', 'users.html', 'account.html'].includes(p);
}

export function shareLink(slug) {
  return new URL(`fill.html?s=${encodeURIComponent(slug)}`, location.href).href;
}

export async function api(action, payload = {}) {
  const gasUrl = getGasUrl();
  if (!gasUrl) {
    if (isAdminPage()) {
      location.href = 'login.html?next=' + encodeURIComponent(location.pathname.split('/').pop() + location.search);
    }
    throw new Error('GAS 웹앱 URL이 설정되지 않았습니다.');
  }
  const body = { action, ...payload };
  const token = getToken();
  if (token && body.token === undefined) body.token = token;

  const res = await fetch(gasUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify(body),
  });
  let data = null;
  const text = await res.text();
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error(`서버 응답을 해석할 수 없습니다. (${res.status})`);
  }
  if (!res.ok || (data && data.ok === false)) {
    const status = (data && data.status) || res.status;
    if (status === 401 && isAdminPage()) {
      setToken('');
      location.href = 'login.html?next=' + encodeURIComponent(location.pathname.split('/').pop() + location.search);
    }
    throw new Error((data && data.error) || `요청 실패 (${status})`);
  }
  return data;
}

export function base64ToUint8Array(b64) {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

export function blobToBase64(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const res = String(reader.result || '');
      const idx = res.indexOf(',');
      resolve(idx >= 0 ? res.slice(idx + 1) : res);
    };
    reader.onerror = () => reject(new Error('파일을 읽지 못했습니다.'));
    reader.readAsDataURL(blob);
  });
}

export function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename || 'download';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

export function openBlobInNewTab(blob) {
  const url = URL.createObjectURL(blob);
  window.open(url, '_blank', 'noopener');
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

// ---------- UI helpers ----------
export function toast(msg, isError = false) {
  let el = document.getElementById('toast');
  if (!el) { el = document.createElement('div'); el.id = 'toast'; document.body.appendChild(el); }
  el.textContent = msg;
  el.className = 'show' + (isError ? ' error' : '');
  clearTimeout(el._t);
  el._t = setTimeout(() => { el.className = ''; }, isError ? 4000 : 2200);
}

export function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
    else if (k === 'dataset') Object.assign(el.dataset, v);
    else if (v === true) el.setAttribute(k, '');
    else el.setAttribute(k, v);
  }
  for (const c of children.flat()) {
    if (c == null || c === false) continue;
    el.appendChild(typeof c === 'string' || typeof c === 'number' ? document.createTextNode(String(c)) : c);
  }
  return el;
}

export function modal({ title, body, footer, onClose, wide }) {
  const back = h('div', { class: 'modal-back' });
  const close = () => { back.remove(); document.removeEventListener('keydown', onKey); onClose && onClose(); };
  const onKey = (e) => { if (e.key === 'Escape') close(); };
  const box = h('div', { class: 'modal', style: wide ? { maxWidth: '680px' } : null },
    h('header', {}, h('h3', {}, title), h('button', { class: 'close-x', 'aria-label': '닫기', onclick: close }, '×')),
    h('div', { class: 'body' }, body),
    footer ? h('footer', {}, footer) : null);
  back.appendChild(box);
  back.addEventListener('pointerdown', (e) => { if (e.target === back) close(); });
  document.addEventListener('keydown', onKey);
  document.body.appendChild(back);
  return { close, el: box };
}

export function formatDate(iso, fmt) {
  if (!iso) return '';
  const [y, m, d] = iso.split('-').map(Number);
  if (!y) return iso;
  const p = (n) => String(n).padStart(2, '0');
  if (fmt === 'YYYY. MM. DD.') return `${y}. ${p(m)}. ${p(d)}.`;
  if (fmt === 'YYYY-MM-DD') return `${y}-${p(m)}-${p(d)}`;
  return `${y}년 ${m}월 ${d}일`;
}
export function todayIso() {
  const t = new Date();
  return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`;
}

// ---------- document loading ----------
/**
 * Loads a PDF or image and returns { pages: [{ baseW, baseH, render(canvas, widthPx) }] }.
 * baseW/baseH are the page size in "document units" (PDF points, or image pixels);
 * field font sizes are expressed in the same units so they scale with the page.
 */
export async function loadDocument(source, mime) {
  let bytes;
  let actualMime = mime;
  if (source && typeof source === 'object' && source.action) {
    const fileRes = await api(source.action, source.params || {});
    bytes = base64ToUint8Array(fileRes.dataBase64);
    actualMime = fileRes.mime || mime;
  } else if (source && typeof source === 'object' && source.dataBase64) {
    bytes = base64ToUint8Array(source.dataBase64);
    actualMime = source.mime || mime;
  } else {
    throw new Error('지원하지 않는 문서 소스입니다.');
  }

  if (actualMime === 'application/pdf') {
    const pdf = await pdfjsLib.getDocument({
      data: bytes,
      cMapUrl: `${PDFJS_CDN}/cmaps/`,
      cMapPacked: true,
      standardFontDataUrl: `${PDFJS_CDN}/standard_fonts/`,
      wasmUrl: `${PDFJS_CDN}/wasm/`,
      iccUrl: `${PDFJS_CDN}/iccs/`,
      isEvalSupported: false,
      enableScripting: false,
    }).promise;
    const pages = [];
    for (let i = 1; i <= pdf.numPages; i++) {
      const page = await pdf.getPage(i);
      const vp = page.getViewport({ scale: 1 });
      pages.push({
        baseW: vp.width,
        baseH: vp.height,
        async render(canvas, widthPx) {
          const scale = widthPx / vp.width;
          const viewport = page.getViewport({ scale });
          canvas.width = Math.round(viewport.width);
          canvas.height = Math.round(viewport.height);
          const ctx = canvas.getContext('2d');
          ctx.fillStyle = '#fff';
          ctx.fillRect(0, 0, canvas.width, canvas.height);
          if (canvas._task) { try { canvas._task.cancel(); } catch { /* ignore */ } }
          const task = page.render({ canvasContext: ctx, canvas, viewport, annotationMode: pdfjsLib.AnnotationMode.ENABLE });
          canvas._task = task;
          try { await task.promise; } catch (e) { if (e && e.name !== 'RenderingCancelledException') throw e; }
        },
      });
    }
    return { pages, kind: 'pdf' };
  }
  const blobUrl = URL.createObjectURL(new Blob([bytes], { type: actualMime }));
  const img = await new Promise((resolve, reject) => {
    const im = new Image();
    im.onload = () => { URL.revokeObjectURL(blobUrl); resolve(im); };
    im.onerror = () => { URL.revokeObjectURL(blobUrl); reject(new Error('이미지를 불러오지 못했습니다.')); };
    im.src = blobUrl;
  });
  return {
    kind: 'image',
    pages: [{
      baseW: img.naturalWidth,
      baseH: img.naturalHeight,
      img,
      async render(canvas, widthPx) {
        canvas.width = Math.round(widthPx);
        canvas.height = Math.round(widthPx * img.naturalHeight / img.naturalWidth);
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#fff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      },
    }],
  };
}

/** Resolve the effective style of a field given document defaults. */
export function fieldStyle(field, settings) {
  return {
    fontFamily: field.fontFamily || settings.fontFamily || 'Noto Sans KR',
    fontSize: Number(field.fontSize || settings.fontSize || 12),
    color: field.color || settings.color || '#111111',
    align: field.align || 'left',
  };
}

export function cssFont(family, px, bold = false) {
  return `${bold ? '700 ' : ''}${px}px "${family}", "Noto Sans KR", sans-serif`;
}

/**
 * Draws a field's value onto a canvas. rect is in canvas pixels, `k` = canvas px per document unit.
 * Mirrors the CSS used by the on-screen inputs so the output matches what the user typed.
 */
export function drawFieldValue(ctx, field, value, rect, k, settings, extra = {}) {
  const st = fieldStyle(field, settings);
  const px = st.fontSize * k;
  ctx.save();
  ctx.beginPath();
  ctx.rect(rect.x, rect.y, rect.w, rect.h);
  ctx.clip();
  ctx.fillStyle = st.color;
  if (field.type === 'checkbox') {
    if (value) {
      const s = Math.min(rect.w, rect.h);
      ctx.strokeStyle = st.color;
      ctx.lineWidth = Math.max(1.5, s * 0.14);
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      const cx = rect.x + rect.w / 2, cy = rect.y + rect.h / 2;
      ctx.beginPath();
      ctx.moveTo(cx - s * 0.32, cy + s * 0.02);
      ctx.lineTo(cx - s * 0.08, cy + s * 0.27);
      ctx.lineTo(cx + s * 0.34, cy - s * 0.28);
      ctx.stroke();
    }
    ctx.restore();
    return;
  }
  if (field.type === 'signature') {
    const img = extra.signatureImage;
    if (img) {
      const r = Math.min(rect.w / img.width, rect.h / img.height);
      const w = img.width * r, hgt = img.height * r;
      ctx.drawImage(img, rect.x + (rect.w - w) / 2, rect.y + (rect.h - hgt) / 2, w, hgt);
    }
    ctx.restore();
    return;
  }
  let text = value || '';
  if (field.type === 'date') text = formatDate(text, field.dateFormat);
  if (!text) { ctx.restore(); return; }
  ctx.font = cssFont(st.fontFamily, px);
  ctx.textBaseline = 'middle';
  const padX = 0.15 * px;
  const alignX = (lineW) => {
    if (st.align === 'center') return rect.x + (rect.w - lineW) / 2;
    if (st.align === 'right') return rect.x + rect.w - padX - lineW;
    return rect.x + padX;
  };
  if (field.type === 'textarea') {
    const lh = px * 1.3;
    const lines = wrapText(ctx, text, rect.w - padX * 2);
    let y = rect.y + 0.1 * px + lh / 2;
    for (const line of lines) {
      ctx.fillText(line, alignX(ctx.measureText(line).width), y);
      y += lh;
    }
  } else {
    const oneLine = text.replace(/\s*\n\s*/g, ' ');
    ctx.fillText(oneLine, alignX(ctx.measureText(oneLine).width), rect.y + rect.h / 2);
  }
  ctx.restore();
}

export function wrapText(ctx, text, maxW) {
  const out = [];
  for (const para of String(text).split('\n')) {
    if (!para) { out.push(''); continue; }
    let line = '';
    // break by characters (works for Korean) but prefer spaces when possible
    const tokens = para.match(/\S+\s*|\s+/g) || [];
    for (const tok of tokens) {
      if (ctx.measureText(line + tok).width <= maxW) { line += tok; continue; }
      if (line) { out.push(line.trimEnd()); line = ''; }
      if (ctx.measureText(tok).width <= maxW) { line = tok; continue; }
      for (const ch of tok) {
        if (ctx.measureText(line + ch).width > maxW && line) { out.push(line); line = ''; }
        line += ch;
      }
    }
    out.push(line.trimEnd());
  }
  return out;
}

export function debounce(fn, ms) {
  let t;
  return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); };
}

export function copyText(text) {
  if (navigator.clipboard && window.isSecureContext) return navigator.clipboard.writeText(text);
  const ta = h('textarea', { style: { position: 'fixed', opacity: '0' } });
  ta.value = text;
  document.body.appendChild(ta);
  ta.select();
  document.execCommand('copy');
  ta.remove();
  return Promise.resolve();
}
