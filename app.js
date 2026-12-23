import { createPassword, createVault, openVault, withToken } from './vault.js';
import * as hub from './github.js';
import { startFireflies } from './fireflies.js';

const ICONS = {
  home: 'M10,20V14H14V20H19V12H22L12,3L2,12H5V20H10Z',
  game: 'M8,5.14V19.14L19,12.14L8,5.14Z',
  news: 'M12,8H4A2,2 0 0,0 2,10V14A2,2 0 0,0 4,16H5V20A1,1 0 0,0 6,21H8A1,1 0 0,0 9,20V16H12L17,20V4L12,8M21.5,12C21.5,13.71 20.54,15.26 19,16V8C20.53,8.75 21.5,10.3 21.5,12Z',
  server: 'M12,2A10,10 0 0,0 2,12A10,10 0 0,0 12,22A10,10 0 0,0 22,12A10,10 0 0,0 12,2M16.2,16.2L11,13V7H12.5V12.2L17,14.9L16.2,16.2Z',
  rules: 'M13,9H18.5L13,3.5V9M6,2H14L20,8V20A2,2 0 0,1 18,22H6C4.89,22 4,21.1 4,20V4C4,2.89 4.89,2 6,2M15,18V16H6V18H15M18,14V12H6V14H18Z',
  log: 'M3,17V19H9V17H3M3,5V7H13V5H3M13,21V19H21V17H13V15H11V21H13M7,9V11H3V13H7V15H9V9H7M21,13V11H11V13H21M15,9H17V7H21V5H17V3H15V9Z',
  access: 'M12,1L3,5V11C3,16.55 6.84,21.74 12,23C17.16,21.74 21,16.55 21,11V5L12,1Z',
  person: 'M12,4A4,4 0 0,1 16,8A4,4 0 0,1 12,12A4,4 0 0,1 8,8A4,4 0 0,1 12,4M12,14C16.42,14 20,15.79 20,18V20H4V18C4,15.79 7.58,14 12,14Z',
  logout: 'M16,17V14H9V10H16V7L21,12L16,17M14,2A2,2 0 0,1 16,4V6H14V4H5V20H14V18H16V20A2,2 0 0,1 14,22H5A2,2 0 0,1 3,20V4A2,2 0 0,1 5,2H14Z',
  eye: 'M12,9A3,3 0 0,0 9,12A3,3 0 0,0 12,15A3,3 0 0,0 15,12A3,3 0 0,0 12,9M12,17A5,5 0 0,1 7,12A5,5 0 0,1 12,7A5,5 0 0,1 17,12A5,5 0 0,1 12,17M12,4.5C7,4.5 2.73,7.61 1,12C2.73,16.39 7,19.5 12,19.5C17,19.5 21.27,16.39 23,12C21.27,7.61 17,4.5 12,4.5Z',
  download: 'M5,20H19V18H5M19,9H15V3H9V9H5L12,16L19,9Z',
  upload: 'M9,16V10H5L12,3L19,10H15V16H9M5,20V18H19V20H5Z',
};
const SKYLINE = 'M0,24V20H6V16L10,12L14,16V20H18V10H20V4L21,0L22,4V10H24V20H28V14L33,10L38,14V20H42V17H48V20H52V12L55,8L58,12V20H64V24Z';
const STATES = { '': 'Сам визначає (рекомендовано)', Maintenance: 'Техроботи', Updating: 'Оновлюється', Offline: 'Вимкнено' };
const TAGS = { News: 'Новина', Event: 'Подія', Update: 'Оновлення' };
const IDLE = 60 * 60_000;
const SESSION = 'krp-admin';
const root = document.getElementById('root');

// ---------------------------------------------------------------- дрібні помічники

function svg(path, box = '0 0 24 24', cls = 'icon') {
  const node = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  node.setAttribute('viewBox', box);
  node.setAttribute('class', cls);
  node.setAttribute('aria-hidden', 'true');
  const shape = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  shape.setAttribute('d', path);
  node.append(shape);
  return node;
}
const icon = name => svg(ICONS[name]);

/** Увесь текст іде через textContent, тож чужа розмітка в новинах чи описах не виконується. */
function h(tag, props = {}, ...children) {
  const [name, ...classes] = tag.split('.');
  const node = document.createElement(name || 'div');
  if (classes.length) node.className = classes.join(' ');
  for (const [key, value] of Object.entries(props)) {
    if (value === undefined || value === null || value === false) continue;
    if (key === 'i') node.style.setProperty('--i', value);
    else if (key.startsWith('on')) node.addEventListener(key.slice(2), value);
    else if (key in node && key !== 'list' && key !== 'form') node[key] = value;
    else node.setAttribute(key, value === true ? '' : value);
  }
  node.append(...children.flat().filter(c => c !== null && c !== undefined && c !== false));
  return node;
}

function toast(text, bad = false) {
  const node = h('div.toast' + (bad ? '.bad' : ''), {}, text);
  const box = document.getElementById('toasts');
  while (box.children.length > 2) box.firstChild.remove();
  box.append(node);
  setTimeout(() => node.remove(), bad ? 9000 : 4500);
}

const formatDate = value => new Date(value).toLocaleString('uk-UA', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });
const today = () => new Date(Date.now() - new Date().getTimezoneOffset() * 60_000).toISOString().slice(0, 10);

/** Кнопка, яка блокується на час дії та показує помилку. */
function action(label, run, { cls = '', symbol, ...props } = {}) {
  const button = h('button' + cls, { type: 'button', ...props }, symbol ? icon(symbol) : null, label);
  button.addEventListener('click', async () => {
    button.disabled = true;
    button.classList.add('busy');
    try { await run(); } catch (e) { toast(e.message, true); }
    button.classList.remove('busy');
    button.disabled = false;
  });
  return button;
}

function field(label, control, hint) {
  return h('label.field', {}, h('span', {}, label), control, hint ? h('span.hint', {}, hint) : null);
}

function passwordField(label, props = {}) {
  const input = h('input', { type: 'password', ...props });
  const eye = h('button.flat.icon-only', { type: 'button', 'aria-label': 'Показати або сховати пароль', onclick: () => { input.type = input.type === 'password' ? 'text' : 'password'; } }, icon('eye'));
  return { input, node: h('div.field.stack.tight', {}, h('label', { htmlFor: input.id = props.id }, label), h('div.password', {}, input, eye)) };
}

/** Закривати через finish(): подія close у вкладці, яку зараз не видно, може не прийти. */
function showDialog(content, cls = '', onClose) {
  const dialog = h('dialog' + cls, {}, content);
  let over = false;
  dialog.finish = () => {
    if (over) return;
    over = true;
    if (dialog.open) dialog.close();
    dialog.remove();
    onClose?.();
  };
  dialog.addEventListener('close', dialog.finish);
  document.body.append(dialog);
  dialog.showModal();
  return dialog;
}

function ask(title, text, yes) {
  return new Promise(resolve => {
    let answer = false;
    const dialog = showDialog(h('div.stack', {},
      h('h2', {}, title), h('p.muted.pre', {}, text),
      h('div.row', { style: 'justify-content:flex-end' },
        h('button', { type: 'button', onclick: () => dialog.finish() }, 'Скасувати'),
        h('button.primary', { type: 'button', onclick: () => { answer = true; dialog.finish(); } }, yes))), '.ask', () => resolve(answer));
  });
}

// ---------------------------------------------------------------- сеанс

let session = null;
let idleTimer = 0;
let uploading = false;

function touch() {
  clearTimeout(idleTimer);
  if (session) idleTimer = setTimeout(() => { if (uploading) touch(); else { logout(); toast('Година без дій: ви вийшли.'); } }, IDLE);
}
['pointerdown', 'keydown'].forEach(name => addEventListener(name, touch, { passive: true }));
addEventListener('beforeunload', e => { if (uploading) e.preventDefault(); });

function startSession(value) {
  session = value;
  hub.setToken(value.token);
  // Лише для цієї вкладки: закрили її — потрібен пароль.
  sessionStorage.setItem(SESSION, JSON.stringify({ ...value, at: Date.now() }));
  touch();
}

function logout() {
  session = null;
  hub.setToken('');
  sessionStorage.removeItem(SESSION);
  clearTimeout(idleTimer);
  stopLive();
  showLogin();
}

function restore() {
  try {
    const saved = JSON.parse(sessionStorage.getItem(SESSION));
    if (saved && Date.now() - saved.at < IDLE) { startSession(saved); return true; }
  } catch { /* зіпсований запис */ }
  sessionStorage.removeItem(SESSION);
  return false;
}

// ---------------------------------------------------------------- вхід

function showLogin() {
  const login = h('input', { autocomplete: 'username', autocapitalize: 'none', spellcheck: false, required: true, maxLength: 40 });
  const password = passwordField('Пароль', { id: 'password', autocomplete: 'current-password', required: true, maxLength: 128 });
  const error = h('p.error', { role: 'alert' });
  const submit = h('button.primary.pulse', { type: 'submit' }, 'Увійти');
  const form = h('form.panel.stack.enter', { onsubmit: async e => {
    e.preventDefault();
    if (submit.disabled) return;
    error.textContent = '';
    submit.disabled = true;
    submit.classList.add('busy');
    try {
      const vault = await hub.readVault();
      if (!vault) throw new Error('Сховище доступу не знайдено.');
      const opened = await openVault(vault, login.value, password.input.value.trim());
      if (!opened) {
        await new Promise(r => setTimeout(r, 800));
        throw new Error('Невірний логін або пароль.');
      }
      startSession(opened);
      showApp(opened.token ? 'home' : 'access');
      return;
    } catch (err) {
      error.textContent = err.message;
      form.classList.remove('enter', 'shake');
      void form.offsetWidth;
      form.classList.add('shake');
    }
    submit.disabled = false;
    submit.classList.remove('busy');
  } },
    h('header', {}, svg(SKYLINE, '0 0 64 24', 'skyline'), h('h1.brand', {}, 'Курахівка ', h('b', {}, 'RP')), h('p.muted', {}, 'Керування лаунчером і грою')),
    field('Логін', login), password.node, error, submit);
  root.replaceChildren(h('div.login', {}, form));
  login.focus();
}

// ---------------------------------------------------------------- каркас

const PAGES = [
  ['home', 'Огляд', 'home', homePage],
  ['game', 'Гра', 'game', gamePage],
  ['news', 'Новини', 'news', newsPage],
  ['server', 'Сервер', 'server', serverPage],
  ['rules', 'Правила', 'rules', rulesPage],
  ['log', 'Журнал', 'log', logPage],
  ['access', 'Доступ', 'access', accessPage],
];
let view = null;
let navigation = null;
let visit = 0;

function showApp(page) {
  navigation = h('nav', { 'aria-label': 'Розділи' }, PAGES.map(([id, title, symbol], i) =>
    h('button.enter', { type: 'button', i, onclick: () => go(id), 'data-page': id }, icon(symbol), title)));
  view = h('main', { tabIndex: -1 });
  root.replaceChildren(h('div.app', {},
    h('aside.side', {},
      h('div', {}, svg(SKYLINE, '0 0 64 24', 'skyline'), h('div.brand', {}, 'Курахівка ', h('b', {}, 'RP')), h('div.muted.small', {}, 'Керування')),
      navigation,
      h('div.who', {}, h('div', {}, h('b', {}, session.login), h('span.muted.small', {}, 'Адміністратор')),
        h('button.flat.icon-only', { type: 'button', 'aria-label': 'Вийти', title: 'Вийти', onclick: () => { if (uploading) toast('Дочекайтеся кінця завантаження гри.', true); else logout(); } }, icon('logout')))),
    view));
  go(page);
}

async function go(id) {
  if (uploading && id !== 'game') { toast('Гра ще завантажується. Не залишайте цю сторінку.', true); return; }
  if (!session.token && id !== 'access') { toast('Спершу додайте ключ доступу.', true); id = 'access'; }
  const [, title, , render] = PAGES.find(p => p[0] === id);
  for (const button of navigation.children) button.toggleAttribute('aria-current', button.dataset.page === id);
  const mine = ++visit;
  stopLive();
  const body = h('div.stack', {}, h('p.muted.enter', {}, 'Завантажую…'));
  const badge = h('span.badge.live', { hidden: true, role: 'status' });
  view.replaceChildren(h('div.stack', {}, h('div.row', {}, h('h1.enter', {}, title), badge), body));
  scrollTo(0, 0);
  try {
    const page = LIVE[id];
    const data = page ? await page.load() : null;
    const content = await render(data);
    if (mine !== visit) return;
    body.replaceChildren(...[content].flat());
    [...body.children].forEach((node, i) => { node.classList.add('enter'); node.style.setProperty('--i', i); });
    if (page) startLive(page, data, body, badge);
  } catch (e) {
    if (mine !== visit) return;
    body.replaceChildren(h('div.panel.stack', {}, h('p.error', {}, e.message), h('div', {}, h('button', { type: 'button', onclick: () => go(id) }, 'Спробувати ще раз'))));
  }
}

// ---------------------------------------------------------------- наживо

const LIVE_EVERY = 5000;
const LIVE_PAUSE = 60_000;
/** load — що питати в GitHub; update(дані, сторінка) — показати зміни. Форми «Сервер» і «Правила» сюди не входять, щоб не стерти введене. */
const LIVE = {
  home: { load: homeData, update: redraw(homePage) },
  game: { load: gameData, update: (data, body) => body.querySelector('.releases')?.replaceWith(releaseList(data)) },
  news: { load: newsData, update: redraw(newsPage) },
  log: { load: hub.readLog, update: redraw(logPage) },
};
let live = null;

function redraw(render) {
  return (data, body) => {
    body.replaceChildren(...[render(data)].flat());
    // Поява сторінки вже відбулася: під час оновлення картки не мають стрибати.
    body.querySelectorAll('.enter').forEach(node => node.classList.remove('enter'));
  };
}

function stopLive() {
  clearTimeout(live?.timer);
  live = null;
}

function startLive(page, data, body, badge) {
  const mine = live = { timer: 0, wake: null };
  let known = JSON.stringify(data);
  const show = ok => {
    badge.hidden = false;
    badge.className = 'badge live' + (ok ? ' ok' : '');
    const text = ok ? 'Наживо' : 'Немає зв’язку з GitHub';
    if (badge.textContent !== text) badge.textContent = text;
  };
  const plan = delay => { if (live === mine) mine.timer = setTimeout(check, delay); };
  const check = async () => {
    clearTimeout(mine.timer);
    if (document.hidden) return; // Продовжимо, щойно вкладку відкриють.
    let delay = LIVE_EVERY;
    try {
      const next = await page.load();
      if (live !== mine) return;
      const text = JSON.stringify(next);
      // Не перемальовуємо під руками: під час дії чи у відкритому вікні почекаємо наступного разу.
      if (text !== known && !document.querySelector('dialog[open], main .busy')) {
        announce(data, next);
        known = text;
        data = next;
        page.update(next, body);
      }
      show(true);
    } catch (e) {
      if (live !== mine) return;
      show(false);
      if (e.status === 403 || e.status === 429) delay = LIVE_PAUSE;
    }
    plan(delay);
  };
  mine.wake = check;
  show(true);
  plan(LIVE_EVERY);
}
document.addEventListener('visibilitychange', () => { if (!document.hidden) live?.wake?.(); });

function announce(old, next) {
  if (next.game && next.game.tag_name !== old.game?.tag_name) toast(`Гравцям вийшла гра ${next.game.tag_name.slice(1)}.`);
  if (next.launcher && next.launcher.tag_name !== old.launcher?.tag_name) toast(`Вийшов лаунчер ${next.launcher.tag_name.slice(1)}.`);
}

// ---------------------------------------------------------------- онлайн

const ONLINE = 'krp-admin-online';
const SERVER = { Online: 'Працює', Offline: 'Вимкнено', Unreachable: 'Не відповідає', Maintenance: 'Техроботи', Updating: 'Оновлюється', NotConfigured: 'Немає адреси' };
let online; // undefined — ще не питали, null — лаунчер не відповів.

/** Питати починаємо після кнопки: браузер спершу просить дозвіл на зв'язок із програмами комп'ютера. */
const usesOnline = () => localStorage.getItem(ONLINE) === '1';

function onlinePanel() {
  const panel = h('div.panel.stack.online');
  fillOnline(panel);
  return panel;
}

function fillOnline(panel) {
  const text = online ? `${online.players ?? '?'}${online.max ? ` / ${online.max}` : ''}` : '';
  panel.replaceChildren(...[
    h('div.row', {}, h('h2', {}, 'Онлайн'), online ? h('span.badge' + (online.state === 'Online' ? '.ok' : ''), {}, SERVER[online.state] ?? online.state) : null),
    online?.state === 'Online'
      ? h('div.row', {}, h('b.count', {}, text), h('span.muted', {}, `гравців на сервері · пінг ${online.ping ?? '?'} мс`))
      : h('p.muted', {}, !usesOnline() ? 'Онлайн сайт бере з лаунчера на цьому комп’ютері.' : online === undefined ? 'Питаю лаунчер…' : online ? 'Гравців зараз немає: сервер не працює.' : 'Лаунчер на цьому комп’ютері не відповідає.'),
    online ? null : h('p.hint', {}, 'Відкрийте лаунчер (версія 0.9.1 або новіша), у «Налаштуваннях» поставте галочку «Показувати онлайн на сайті адмін-панелі». Якщо браузер попросить дозвіл на доступ до програм на пристрої, дозвольте.'),
    usesOnline() ? null : h('div', {}, h('button.primary', { type: 'button', onclick: () => { localStorage.setItem(ONLINE, '1'); fillOnline(panel); pollOnline(); } }, 'Показувати онлайн')),
  ].filter(Boolean));
}

let asking = false;
async function pollOnline() {
  if (asking || document.hidden || !session || !usesOnline() || !document.querySelector('.online')) return;
  asking = true;
  const next = await hub.readOnline();
  asking = false;
  const changed = JSON.stringify(next) !== JSON.stringify(online);
  online = next;
  const panel = document.querySelector('.online');
  if (changed && panel) fillOnline(panel);
}
setInterval(pollOnline, 5000);
document.addEventListener('visibilitychange', pollOnline);

// ---------------------------------------------------------------- огляд

const gameDownloads = release => release.assets.find(a => a.name.endsWith('.zip'))?.download_count ?? 0;

async function homeData() {
  const [game, launcher, all, server, content] = await Promise.all([
    hub.readLatest(hub.REPO), hub.readLatest(hub.LAUNCHER_REPO), hub.readReleases(hub.REPO), hub.readJson('server.json'), hub.readJson('launcher.json')]);
  return { game, launcher, all, server, content };
}

function homePage({ game, launcher, all, server, content }) {
  setTimeout(pollOnline);
  const stat = (symbol, value, label, i) => h('div.panel.stat.enter', { i }, icon(symbol), h('b', {}, String(value)), h('span.muted.small', {}, label));
  const news = (content.data?.news ?? []).filter(n => n.published).length;
  return [
    h('div.stats', {},
      stat('game', game?.tag_name.slice(1) ?? 'Немає', 'Версія гри', 0),
      stat('download', game ? gameDownloads(game) : 0, 'Завантажень цієї версії', 1),
      stat('home', launcher?.tag_name.slice(1) ?? 'Немає', 'Версія лаунчера', 2),
      stat('news', news, 'Новин у лаунчері', 3),
      stat('server', content.data?.state ? STATES[content.data.state] ?? content.data.state : 'Сам визначає', 'Стан сервера', 4)),
    onlinePanel(),
    h('div.panel.stack', {},
      h('h2', {}, 'Що бачать гравці'),
      h('div.stack.tight', {},
        h('p', {}, 'Адреса сервера: ', h('span.accent', {}, server.data?.address || 'не вказано')),
        h('p.pre', {}, 'Оголошення: ', h('span.accent', {}, server.data?.message?.uk || 'немає'))),
      h('div.row', {},
        h('button.primary', { type: 'button', onclick: () => go('game') }, icon('upload'), 'Оновити гру'),
        h('button', { type: 'button', onclick: () => go('news') }, icon('news'), 'Додати новину'),
        h('button', { type: 'button', onclick: () => go('server') }, icon('server'), 'Сервер'))),
    all.length ? h('div.panel.stack', {}, h('h2', {}, 'Останні версії'), h('div', {}, all.filter(r => !r.draft).slice(0, 3).map(r => releaseLine(r, game)))) : null,
  ].filter(Boolean);
}

function releaseLine(release, latest, buttons) {
  return h('div.item', {}, h('div.grow.stack.tight', {},
    h('div.row', {}, h('b', {}, release.tag_name.slice(1)), release.id === latest?.id ? h('span.badge.ok', {}, 'Зараз у гравців') : null,
      h('span.muted.small', {}, `${formatDate(release.published_at)} · завантажень: ${gameDownloads(release)}`)),
    h('p.muted.pre.small', {}, release.body || 'Без опису')), buttons ?? null);
}

// ---------------------------------------------------------------- гра

const compare = (a, b) => {
  const [x, y] = [a, b].map(v => v.replace(/^v/, '').split('.').map(Number));
  for (let i = 0; i < 4; i++) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) - (y[i] ?? 0);
  return 0;
};

async function gameData() {
  const [releases, game] = await Promise.all([hub.readReleases(hub.REPO), hub.readLatest(hub.REPO)]);
  return { game, shown: releases.filter(r => !r.draft && /^v\d+(\.\d+)+$/.test(r.tag_name)) };
}

function releaseList({ shown, game }) {
  const actions = release => h('div.row', {},
    release.id !== game?.id ? action('Повернути цю версію', async () => {
      if (!await ask(`Повернути версію ${release.tag_name.slice(1)}?`, 'Лаунчери гравців встановлять саме її замість поточної.', 'Повернути')) return;
      await hub.editRelease(release.id, { make_latest: 'true' });
      await hub.logAction(session.login, `гравцям повернуто гру ${release.tag_name.slice(1)}`);
      toast('Готово. Лаунчери побачать зміну за кілька хвилин.');
      go('game');
    }) : null,
    h('button.flat', { type: 'button', onclick: () => editNotes(release) }, 'Змінити опис'));
  return h('div.panel.stack.releases', {}, h('h2', {}, 'Випущені версії'),
    shown.length ? h('div', {}, shown.map(r => releaseLine(r, game, actions(r)))) : h('p.muted', {}, 'Версій ще немає.'));
}

function gamePage(data) {
  const { shown } = data;
  const highest = shown.map(r => r.tag_name.slice(1)).sort(compare).pop() ?? '0.0';
  const [major, minor] = highest.split('.').map(Number);

  const version = h('input', { value: `${major}.${minor + 1}`, inputMode: 'decimal', maxLength: 17, autocomplete: 'off' });
  const notes = h('textarea', { maxLength: 2000, placeholder: 'Наприклад: нові будинки, виправлено двері' });
  const error = h('p.error', { role: 'alert' });
  const picked = h('p.muted.small', {}, 'Архів .zip зі збіркою або файли .exe і .pck. Можна лише .pck: рушій візьметься з попередньої версії.');
  const input = h('input', { type: 'file', multiple: true, accept: '.zip,.exe,.pck' });
  let files = null;

  async function choose(list) {
    error.textContent = '';
    files = null;
    try {
      files = await hub.chooseGameFiles(list);
      picked.textContent = files.map(f => `${f.file.name} (${Math.max(1, Math.round(f.file.size / 1048576))} МБ)`).join(', ');
      picked.className = 'accent';
    } catch (e) {
      picked.textContent = 'Файли не вибрано.';
      picked.className = 'muted small';
      error.textContent = e.message;
    }
  }
  input.addEventListener('change', () => { if (input.files.length) choose([...input.files]); });
  const drop = h('label.drop', {
    ondragover: e => { e.preventDefault(); drop.classList.add('over'); },
    ondragleave: () => drop.classList.remove('over'),
    ondrop: async e => {
      e.preventDefault();
      drop.classList.remove('over');
      choose(await droppedFiles(e.dataTransfer));
    },
  }, icon('upload'), h('b', {}, 'Перетягніть сюди зібрану гру або натисніть'), picked, input);

  const stages = {
    pack: h('li', {}, 'Готую файли'), send: h('li', {}, 'Передаю на GitHub'),
    build: h('li', {}, 'GitHub перевіряє, чи гра запускається, і викладає її (3–6 хвилин)'),
  };
  const fill = h('i');
  const progress = h('div.stack', { hidden: true }, h('ul.stages', {}, Object.values(stages)),
    h('div.bar', { role: 'progressbar', 'aria-label': 'Передавання файлів' }, fill), h('p.hint', {}, 'Не закривайте цю вкладку, доки файли передаються.'));
  const setStage = id => {
    const order = Object.keys(stages);
    order.forEach((key, i) => { stages[key].className = i < order.indexOf(id) ? 'done' : key === id ? 'now' : ''; });
  };

  const publish = h('button.primary', { type: 'button', onclick: async () => {
    error.textContent = '';
    const number = version.value.trim();
    if (!files) { error.textContent = 'Спершу виберіть файли гри.'; return; }
    if (!/^\d{1,5}\.\d{1,5}(\.\d{1,5})?$/.test(number)) { error.textContent = 'Версія — це числа через крапку, наприклад 17.51.'; return; }
    if (compare(number, highest) <= 0) { error.textContent = `Версія має бути більшою за ${highest}.`; return; }
    if (!await ask(`Викласти версію ${number}?`, 'Лаунчери всіх гравців завантажать її самі протягом кількох хвилин.', 'Викласти')) return;
    uploading = true;
    publish.disabled = true;
    publish.classList.add('busy');
    progress.hidden = false;
    fill.style.transform = 'scaleX(0)';
    let stage = 'pack';
    try {
      const id = await hub.sendGame({ files, version: number, notes: notes.value.trim(), login: session.login },
        s => { stage = s; setStage(s); }, part => { fill.style.transform = `scaleX(${part})`; });
      uploading = false; // Далі GitHub працює сам.
      await hub.waitForGame(id);
      setStage('');
      Object.values(stages).forEach(s => { s.className = 'done'; });
      await hub.logAction(session.login, `викладено гру ${number}`).catch(() => {});
      toast(`Версію ${number} викладено. Лаунчери побачать її за кілька хвилин.`);
      if (stages.build.isConnected) go('game');
    } catch (e) {
      stages[stage].className = 'bad';
      error.textContent = `Не викладено. ${e.message}`;
      if (!error.isConnected) toast(error.textContent, true);
    } finally {
      uploading = false;
      publish.disabled = false;
      publish.classList.remove('busy');
    }
  } }, icon('upload'), 'Викласти гравцям');


  return [
    h('div.panel.stack', {}, h('h2', {}, 'Нова версія'), drop,
      h('div.two', {}, field('Номер версії', version, `Остання: ${highest}`), field('Що нового', notes, 'Цей текст побачать гравці')),
      error, progress, h('div', {}, publish)),
    releaseList(data),
  ];
}

async function droppedFiles(transfer) {
  const entries = [...transfer.items].map(i => i.webkitGetAsEntry?.()).filter(Boolean);
  if (!entries.some(e => e.isDirectory)) return [...transfer.files];
  const files = [];
  const walk = async (entry, depth) => {
    if (entry.isFile) { files.push(await new Promise((ok, no) => entry.file(ok, no))); return; }
    if (depth > 2) return;
    const reader = entry.createReader();
    for (let part; (part = await new Promise((ok, no) => reader.readEntries(ok, no))).length;) {
      // Проєкт Godot упізнаємо одразу й не обходимо тисячі його файлів.
      const project = part.find(e => e.name === 'project.godot');
      if (project) { await walk(project, 0); return; }
      for (const child of part) await walk(child, depth + 1);
    }
  };
  for (const entry of entries) await walk(entry, 0);
  return files;
}

function editNotes(release) {
  const text = h('textarea', { value: release.body ?? '', maxLength: 2000 });
  const dialog = showDialog(h('div.stack', {}, h('h2', {}, `Опис версії ${release.tag_name.slice(1)}`), field('Що нового', text),
    h('div.row', {}, action('Зберегти', async () => {
      await hub.editRelease(release.id, { body: text.value.trim() });
      await hub.logAction(session.login, `змінено опис гри ${release.tag_name.slice(1)}`);
      dialog.finish();
      toast('Опис збережено.');
      go('game');
    }, { cls: '.primary' }), h('button', { type: 'button', onclick: () => dialog.finish() }, 'Скасувати'))));
}

// ---------------------------------------------------------------- новини

const pictures = new Map(); // Щойно завантажені картинки: у мережі вони з'являються за кілька хвилин.
const sortNews = list => [...list].sort((a, b) => (b.pinned - a.pinned) || b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt));

async function newsData() {
  return (await hub.readJson('launcher.json')).data ?? {};
}

function newsPage(data) {
  const news = sortNews(data?.news ?? []);
  const change = (id, patch, what) => hub.changeJson('launcher.json', d => ({ ...d, news: (d.news ?? []).map(n => n.id === id ? { ...n, ...patch } : n) }), session.login, what);
  const line = item => h('div.item', {},
    item.image ? h('img', { src: pictures.get(item.image) ?? hub.imageUrl(item.image), alt: '', loading: 'lazy' }) : null,
    h('div.grow.stack.tight', {},
      h('div.row', {}, h('span.badge', {}, TAGS[item.tag] ?? item.tag), item.pinned ? h('span.badge', {}, 'Закріплено') : null, item.published ? null : h('span.badge', {}, 'Чернетка'),
        h('span.muted.small', {}, new Date(item.date + 'T12:00').toLocaleDateString('uk-UA', { day: 'numeric', month: 'long', year: 'numeric' }))),
      h('b', {}, item.title.uk), h('p.muted.small.clip', {}, item.summary?.uk || item.body.uk),
      h('div.row', {},
        h('button', { type: 'button', onclick: () => editNews(item) }, 'Змінити'),
        action(item.published ? 'Сховати' : 'Опублікувати', async () => {
          await change(item.id, { published: !item.published }, `${item.published ? 'сховано' : 'опубліковано'} новину «${item.title.uk}»`);
          go('news');
        }),
        action('Видалити', async () => {
          if (!await ask('Видалити новину?', `«${item.title.uk}» зникне в усіх гравців.`, 'Видалити')) return;
          await hub.changeJson('launcher.json', d => ({ ...d, news: (d.news ?? []).filter(n => n.id !== item.id) }), session.login, `видалено новину «${item.title.uk}»`);
          if (item.image) await hub.deleteImage(item.image, session.login);
          toast('Новину видалено.');
          go('news');
        }, { cls: '.flat.danger' }))));
  return [
    h('div', {}, h('button.primary', { type: 'button', onclick: () => editNews() }, icon('news'), 'Нова новина')),
    h('div.panel', {}, news.length ? news.map(line) : h('p.muted', {}, 'Новин ще немає. Перша з’явиться в усіх відкритих лаунчерах за кілька секунд після публікації.')),
  ];
}

async function shrink(file) {
  let picture;
  try { picture = await createImageBitmap(file); } catch { throw new Error('Це не схоже на картинку. Потрібен файл PNG, JPG або WebP.'); }
  const scale = Math.min(1, 1280 / picture.width, 1280 / picture.height);
  const canvas = h('canvas', { width: Math.max(1, Math.round(picture.width * scale)), height: Math.max(1, Math.round(picture.height * scale)) });
  const context = canvas.getContext('2d');
  context.fillStyle = '#120E1C';
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(picture, 0, 0, canvas.width, canvas.height);
  return new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', 0.86));
}

function editNews(item) {
  const text = (value, max, props = {}) => h(props.long ? 'textarea' : 'input', { value: value ?? '', maxLength: max });
  const title = text(item?.title.uk, 120);
  const summary = text(item?.summary?.uk, 300);
  const body = text(item?.body.uk, 20000, { long: true });
  const titleEn = text(item?.title.en, 120);
  const bodyEn = text(item?.body.en, 20000, { long: true });
  const tag = h('select', {}, Object.entries(TAGS).map(([value, label]) => h('option', { value, selected: item?.tag === value }, label)));
  const date = h('input', { type: 'date', value: item?.date ?? today() });
  const pinned = h('input', { type: 'checkbox', checked: item?.pinned ?? false });
  const image = h('input', { type: 'file', accept: 'image/png,image/jpeg,image/webp' });
  const removeImage = h('input', { type: 'checkbox' });
  const error = h('p.error', { role: 'alert' });

  const save = published => async () => {
    error.textContent = '';
    if (!title.value.trim() || !body.value.trim() || !date.value) { error.textContent = 'Потрібні заголовок, текст і дата.'; return; }
    try {
      let name = removeImage.checked ? null : item?.image ?? null;
      if (image.files[0]) {
        const blob = await shrink(image.files[0]);
        name = crypto.randomUUID().replaceAll('-', '') + '.jpg';
        await hub.uploadImage(name, blob, session.login);
        pictures.set(name, URL.createObjectURL(blob));
      }
      const id = item?.id ?? crypto.randomUUID();
      const next = {
        id, tag: tag.value, date: date.value, title: { uk: title.value.trim(), en: titleEn.value.trim() }, summary: { uk: summary.value.trim(), en: item?.summary?.en ?? '' },
        body: { uk: body.value.trim(), en: bodyEn.value.trim() }, image: name, published, pinned: pinned.checked, createdAt: item?.createdAt ?? new Date().toISOString(),
      };
      await hub.changeJson('launcher.json', d => {
        const news = d.news ?? [];
        return { ...d, news: news.some(n => n.id === id) ? news.map(n => n.id === id ? next : n) : [...news, next] };
      }, session.login, `${item ? 'змінено' : 'додано'} новину «${next.title.uk}»`);
      if (item?.image && item.image !== name) await hub.deleteImage(item.image, session.login);
      dialog.finish();
      toast(published ? 'Новину опубліковано. У відкритих лаунчерах вона з’явиться за кілька секунд.' : 'Чернетку збережено.');
      go('news');
    } catch (e) { error.textContent = e.message; }
  };

  const dialog = showDialog(h('div.stack', {}, h('h2', {}, item ? 'Змінити новину' : 'Нова новина'),
    field('Заголовок', title), field('Короткий опис (необов’язково)', summary), field('Текст', body),
    h('div.two', {}, field('Вид', tag), field('Дата', date)),
    field(item?.image ? 'Замінити картинку' : 'Картинка (необов’язково)', image),
    item?.image ? h('label.check', {}, removeImage, 'Прибрати картинку') : null,
    h('label.check', {}, pinned, 'Закріпити вгорі'),
    h('details', {}, h('summary', {}, 'Англійською (необов’язково)'), h('div.stack', {}, field('Заголовок', titleEn), field('Текст', bodyEn))),
    error, h('div.row', {}, action('Опублікувати', save(true), { cls: '.primary' }), action('Зберегти чернетку', save(false)),
      h('button.flat', { type: 'button', onclick: () => dialog.finish() }, 'Скасувати'))));
  title.focus();
}

// ---------------------------------------------------------------- сервер, правила

async function serverPage() {
  const [server, content] = await Promise.all([hub.readJson('server.json'), hub.readJson('launcher.json')]);
  const address = h('input', { value: server.data?.address ?? '', placeholder: 'назва.gl.at.ply.gg:12345', spellcheck: false, autocapitalize: 'none', maxLength: 260 });
  const message = h('textarea', { value: server.data?.message?.uk ?? '', maxLength: 500 });
  const messageEn = h('input', { value: server.data?.message?.en ?? '', maxLength: 500 });
  const state = h('select', {}, Object.entries(STATES).map(([value, label]) => h('option', { value, selected: (content.data?.state ?? '') === value }, label)));
  const discord = h('input', { type: 'url', value: content.data?.discord ?? '', placeholder: 'https://discord.gg/…', maxLength: 200 });
  const error = h('p.error', { role: 'alert' });
  return [h('div.panel.stack', {},
    field('Адреса сервера', address, 'З playit.gg, разом із портом. Порожньо — кнопка «Грати» відкриє меню гри.'),
    field('Оголошення для гравців', message, 'Видно на головній сторінці лаунчера. Порожньо — оголошення немає.'),
    field('Оголошення англійською (необов’язково)', messageEn),
    field('Стан сервера', state, 'Зазвичай лаунчер сам перевіряє, чи працює сервер. Виберіть інше, якщо треба попередити гравців.'),
    field('Посилання на Discord', discord, 'Відкриває кнопка Discord у лаунчері.'), error,
    h('div', {}, action('Зберегти', async () => {
      error.textContent = '';
      const target = address.value.trim();
      const port = /:(\d+)$/.exec(target)?.[1];
      if (target && (!/^[A-Za-z0-9]([A-Za-z0-9.-]*[A-Za-z0-9])?(:\d{1,5})?$/.test(target) || (port && (+port < 1 || +port > 65535)))) { error.textContent = 'Адреса має виглядати як назва.gl.at.ply.gg:12345, без https:// і пробілів.'; return; }
      const link = discord.value.trim();
      if (link && !/^https:\/\/((www\.)?discord\.com|discord\.gg)\/\S+$/.test(link)) { error.textContent = 'Посилання має починатися з https://discord.gg/ або https://discord.com/.'; return; }
      const next = { address: target, message: { uk: message.value.trim(), en: messageEn.value.trim() } };
      const old = server.data ?? {};
      if (next.address !== (old.address ?? '') || next.message.uk !== (old.message?.uk ?? '') || next.message.en !== (old.message?.en ?? '')) {
        server.data = await hub.changeJson('server.json', d => ({ ...d, ...next }), session.login, next.address !== (old.address ?? '') ? `адреса сервера: ${target || 'прибрано'}` : 'змінено оголошення');
      }
      if (state.value !== (content.data?.state ?? '') || link !== (content.data?.discord ?? '')) {
        content.data = await hub.changeJson('launcher.json', d => ({ ...d, state: state.value, discord: link }), session.login, `стан сервера: ${STATES[state.value]}${link !== (content.data?.discord ?? '') ? ', змінено Discord' : ''}`);
      }
      toast('Збережено. Відкриті лаунчери побачать зміну за кілька секунд.');
    }, { cls: '.primary' })))];
}

async function rulesPage() {
  const { data } = await hub.readJson('launcher.json');
  const uk = h('textarea', { value: data?.rules?.uk ?? '', maxLength: 50000, rows: 16 });
  const en = h('textarea', { value: data?.rules?.en ?? '', maxLength: 50000, rows: 8 });
  return [h('div.panel.stack', {}, h('p.muted', {}, 'Цей текст видно в лаунчері на сторінці «Правила».'),
    field('Правила сервера', uk), field('Англійською (необов’язково)', en),
    h('div', {}, action('Зберегти', async () => {
      await hub.changeJson('launcher.json', d => ({ ...d, rules: { uk: uk.value.trim(), en: en.value.trim() } }), session.login, 'змінено правила');
      toast('Правила збережено.');
    }, { cls: '.primary' })))];
}

// ---------------------------------------------------------------- журнал

function logPage(entries) {
  return [h('p.muted', {}, 'Останні зміни. Пароль спільний, тому ім’я в журналі — це логін, з яким увійшли.'),
    h('div.panel', {}, entries.length ? entries.map(e => h('div.item', {}, icon(e.panel ? 'person' : 'log'),
      h('div.grow', {}, h('b', {}, e.who), h('p.pre', {}, e.what)), h('span.muted.small', {}, formatDate(e.at)))) : h('p.muted', {}, 'Записів ще немає.'))];
}

// ---------------------------------------------------------------- доступ

async function accessPage() {
  const vault = await hub.readVault();
  const token = passwordField('Ключ доступу GitHub', { id: 'token', autocomplete: 'off', placeholder: 'github_pat_…', maxLength: 300 });
  const link = 'https://github.com/settings/personal-access-tokens/new?name=Kurahivka%20admin&description=Kurahivka%20RP%20admin%20site&expires_in=366&contents=write';
  const saveVault = (next, message) => hub.changeJson('admin/vault.json', () => next, session.login, message);

  const tokenPanel = h('div.panel.stack', {},
    h('div.row', {}, h('h2', {}, 'Ключ доступу'), session.token ? h('span.badge.ok', {}, 'Додано') : h('span.badge', {}, 'Потрібно додати')),
    h('p.muted', {}, 'З цим ключем сайт змінює новини, сервер і версії гри. Його один раз створює власник акаунта GitHub wxsdr. Далі він лежить зашифрований, і всім трьом адміністраторам досить логіна й пароля.'),
    h('ol.steps', {},
      h('li', {}, 'Увійдіть на GitHub як wxsdr і відкрийте ', h('a', { href: link, target: '_blank', rel: 'noopener noreferrer' }, 'сторінку створення ключа'), '.'),
      h('li', {}, 'Expiration: виберіть термін дії, наприклад рік. Коли він мине, ключ треба буде замінити тут само.'),
      h('li', {}, 'Repository access: Only select repositories → kurahivka-game.'),
      h('li', {}, 'Permissions → Repository permissions → Contents: Read and write. Інших дозволів не додавайте.'),
      h('li', {}, 'Натисніть Generate token, скопіюйте ключ і вставте його сюди.')),
    token.node,
    h('div', {}, action(session.token ? 'Замінити ключ' : 'Зберегти ключ', async () => {
      const value = token.input.value.trim();
      if (!/^github_pat_[A-Za-z0-9_]{20,}$/.test(value)) throw new Error('Потрібен саме Fine-grained token: він починається з github_pat_. Звичайний ключ ghp_ відкриває весь акаунт, тому сайт його не приймає.');
      const old = session.token;
      hub.setToken(value);
      try {
        await saveVault(await withToken(vault, session, value), 'оновлено ключ доступу');
      } catch (e) {
        hub.setToken(old);
        throw e;
      }
      startSession({ ...session, token: value });
      toast('Ключ працює і збережений зашифрованим.');
      showApp('home');
    }, { cls: '.primary' })));

  if (!session.token) return [tokenPanel];
  const first = passwordField('Новий пароль', { id: 'new-password', autocomplete: 'new-password', maxLength: 128 });
  return [tokenPanel, h('div.panel.stack', {}, h('h2', {}, 'Спільний пароль'),
    h('p.muted', {}, 'Пароль один для логінів: ' + session.logins.join(', ') + '. Якщо він потрапив до чужих, спершу змініть його тут, потім замініть ключ доступу вище, а старий ключ видаліть у налаштуваннях GitHub.'),
    first.node,
    h('div.row', {}, h('button', { type: 'button', onclick: () => { first.input.value = createPassword(); first.input.type = 'text'; } }, 'Придумати надійний'),
      action('Змінити пароль', async () => {
        const value = first.input.value.trim();
        if (value.length < 16) throw new Error('Пароль має містити щонайменше 16 символів. Найпростіше натиснути «Придумати надійний».');
        if (!await ask('Змінити пароль для всіх?', 'Старий пароль перестане діяти. Запишіть новий і передайте іншим адміністраторам.', 'Змінити')) return;
        const next = await createVault(session.logins, value, session.token);
        await saveVault(next, 'змінено спільний пароль');
        startSession(await openVault(next, session.login, value));
        toast('Пароль змінено.');
        go('access');
      }, { cls: '.primary' })))];
}

startFireflies(document.getElementById('fireflies'));
if (restore()) showApp(session.token ? 'home' : 'access'); else showLogin();
