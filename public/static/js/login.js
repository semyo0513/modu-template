import { api, h, toast } from './common.js';
import { getGasUrl, isGasConfigured, setGasUrl, setToken } from './config.js';

const form = document.getElementById('form');
const err = document.getElementById('err');

// GAS URL 미설정 시 로그인 카드에 설정 안내 표시
if (!isGasConfigured()) {
  const box = h('div', { class: 'notice', style: { marginBottom: '16px', fontSize: '13px' } },
    h('div', { style: { fontWeight: 600, marginBottom: '6px' } }, 'GAS 웹앱 URL 설정 필요'),
    h('div', { style: { marginBottom: '8px' } }, 'Google Apps Script 배포 주소를 입력하거나 static/js/config.js에 저장하세요.'),
    (() => {
      const inp = h('input', {
        type: 'url',
        placeholder: 'https://script.google.com/macros/s/.../exec',
        value: getGasUrl(),
        style: { width: '100%', marginBottom: '6px' },
      });
      const btn = h('button', {
        type: 'button',
        class: 'btn sm',
        onclick: () => {
          setGasUrl(inp.value);
          if (isGasConfigured()) {
            toast('GAS URL을 저장했습니다.');
            box.remove();
          } else {
            toast('올바른 GAS 웹앱 URL(https://script.google.com/macros/s/.../exec)을 입력하세요.', true);
          }
        },
      }, 'URL 저장');
      return h('div', {}, inp, btn);
    })(),
  );
  form.querySelector('.card-body').insertBefore(box, form.querySelector('.field'));
}

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  err.textContent = '';
  const fd = new FormData(form);
  try {
    const res = await api('login', { username: fd.get('username'), password: fd.get('password') });
    if (res.token) setToken(res.token);
    const next = new URLSearchParams(location.search).get('next');
    location.href = next && !next.startsWith('//') && !next.includes(':') ? next : 'admin.html';
  } catch (ex) {
    err.textContent = ex.message;
  }
});
