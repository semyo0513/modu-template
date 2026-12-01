import { api, h, toast, copyText, shareLink, base64ToUint8Array, downloadBlob, openBlobInNewTab, FIELD_TYPES } from './common.js';
import { setupNav } from './nav.js';

setupNav();

const id = new URLSearchParams(location.search).get('id');
const table = document.getElementById('table');

async function load() {
  if (!id) throw new Error('문서 ID가 없습니다.');
  const { template: t, submissions } = await api('listSubmissions', { id });
  document.title = `${t.title} · 제출 현황`;
  document.getElementById('title').textContent = `${t.title} — 제출 현황`;
  document.getElementById('editLink').href = `editor.html?id=${encodeURIComponent(t.id)}`;
  const csvBtn = document.getElementById('csv');
  csvBtn.href = '#';
  csvBtn.onclick = async (e) => {
    e.preventDefault();
    try {
      const res = await api('getSubmissionsCsv', { id: t.id });
      downloadBlob(new Blob([res.csv], { type: 'text/csv;charset=utf-8' }), res.fileName);
    } catch (ex) { toast(ex.message, true); }
  };

  const link = shareLink(t.slug);
  const summary = document.getElementById('summary');
  summary.innerHTML = '';
  summary.append(`총 ${submissions.length}건 · `, t.published ? '배포 중 ' : '미배포 ',
    h('a', { href: '#', onclick: (e) => { e.preventDefault(); copyText(link).then(() => toast('주소를 복사했습니다.')); } }, link));

  const cols = t.fields;
  table.innerHTML = '';
  table.appendChild(h('thead', {}, h('tr', {},
    h('th', {}, '#'), h('th', {}, '제출일시'),
    cols.map((f, i) => h('th', {}, f.label || `${FIELD_TYPES[f.type].label} ${i + 1}`)),
    h('th', {}, '문서'))));
  const tbody = h('tbody');
  if (!submissions.length) {
    tbody.appendChild(h('tr', {}, h('td', { colspan: cols.length + 3, class: 'empty' }, '아직 제출된 문서가 없습니다.')));
  }
  submissions.forEach((s, i) => {
    tbody.appendChild(h('tr', {},
      h('td', { class: 'muted' }, submissions.length - i),
      h('td', { style: { whiteSpace: 'nowrap' } }, new Date(s.createdAt).toLocaleString('ko-KR')),
      cols.map((f) => {
        const v = s.values[f.id];
        if (f.type === 'signature') return h('td', {}, v ? '✍ 서명함' : h('span', { class: 'muted' }, '—'));
        if (f.type === 'checkbox') return h('td', {}, v ? '✔' : '');
        return h('td', { style: { whiteSpace: 'pre-wrap', maxWidth: '280px' } }, v ?? '');
      }),
      h('td', { style: { whiteSpace: 'nowrap' } },
        h('button', { class: 'btn sm', onclick: () => viewPdf(s.id, false) }, '보기'), ' ',
        h('button', { class: 'btn sm', onclick: () => viewPdf(s.id, true) }, '저장'), ' ',
        h('button', { class: 'btn sm danger', onclick: () => del(s) }, '삭제'))));
  });
  table.appendChild(tbody);
}

async function viewPdf(subId, download) {
  try {
    const res = await api('getSubmissionPdf', { id: subId });
    const blob = new Blob([base64ToUint8Array(res.dataBase64)], { type: 'application/pdf' });
    if (download) downloadBlob(blob, res.fileName);
    else openBlobInNewTab(blob);
  } catch (e) { toast(e.message, true); }
}

async function del(s) {
  if (!confirm('이 제출본을 삭제할까요? 되돌릴 수 없습니다.')) return;
  try { await api('deleteSubmission', { id: s.id }); toast('삭제했습니다.'); load(); } catch (e) { toast(e.message, true); }
}

load().catch((e) => toast(e.message, true));
