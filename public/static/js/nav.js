// Top-right navigation shared by admin pages.
import { api, h } from './common.js';
import { setToken } from './config.js';

export async function setupNav() {
  const me = await api('me');
  const nav = document.getElementById('nav');
  if (nav) {
    nav.innerHTML = '';
    nav.append(...[
      h('span', { class: 'who' }, me.name || me.username, ' ', h('span', { class: 'role' + (me.role === 'super' ? '' : ' admin') }, me.role === 'super' ? '최고 관리자' : '관리자')),
      me.role === 'super' ? h('a', { class: 'btn sm', href: 'users.html' }, '관리자 관리') : null,
      h('a', { class: 'btn sm', href: 'account.html' }, '내 계정'),
      h('button', { class: 'btn sm', onclick: async () => { await api('logout').catch(() => {}); setToken(''); location.href = 'login.html'; } }, '로그아웃'),
    ].filter(Boolean));
  }
  return me;
}
