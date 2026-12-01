// Google Apps Script 웹앱 배포 URL 설정
// GAS 배포 후 발급받은 https://script.google.com/macros/s/.../exec 주소를 아래에 입력하세요.
// 비워두거나 기본값이면 로그인 화면에서 직접 입력해 저장(localStorage)할 수도 있습니다.
export const DEFAULT_GAS_URL = 'https://script.google.com/macros/s/AKfycby5TwLccEp95Shwl-H8He_W5dqr2hyB6539dt6TcDt6iPU5S46CRY8y04_slnrjfVZV/exec';

const GAS_URL_KEY = 'modu_gas_url';
const TOKEN_KEY = 'modu_token';

// URL 파라미터 ?gas=... 로 전달된 경우 자동 저장
(() => {
  try {
    const p = new URLSearchParams(location.search).get('gas');
    if (p && /^https:\/\/script\.google\.com\/macros\/s\/.+\/exec/.test(p)) {
      localStorage.setItem(GAS_URL_KEY, p.trim());
    }
  } catch (_) {}
})();

export function getGasUrl() {
  const saved = localStorage.getItem(GAS_URL_KEY) || '';
  return (DEFAULT_GAS_URL || saved).trim();
}

export function setGasUrl(url) {
  const u = String(url || '').trim();
  if (!u) localStorage.removeItem(GAS_URL_KEY);
  else localStorage.setItem(GAS_URL_KEY, u);
}

export function isGasConfigured() {
  return /^https:\/\/script\.google\.com\/macros\/s\/.+\/exec/.test(getGasUrl());
}

export function getToken() {
  return localStorage.getItem(TOKEN_KEY) || '';
}

export function setToken(token) {
  if (!token) localStorage.removeItem(TOKEN_KEY);
  else localStorage.setItem(TOKEN_KEY, token);
}
