// Робота з GitHub: файли, випуски та передавання нової версії гри.

const local = ['localhost', '127.0.0.1'].includes(location.hostname);
export const OWNER = 'wxsdr';
export const REPO = 'kurahivka-game';
export const LAUNCHER_REPO = 'kurahivka-launcher';
// На комп'ютері розробника сторінка працює з окремою гілкою через місцевий сервер і не чіпає справжніх даних.
export const TEST = local;
export const BRANCH = local ? 'admin-test' : 'main';
const API = local ? '/api' : 'https://api.github.com';
const RAW = `https://raw.githubusercontent.com/${OWNER}/${REPO}/${BRANCH}/`;
const REPO_URL = `/repos/${OWNER}/${REPO}`;

let token = '';
export const setToken = value => { token = value; };

export class GitHubError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function explain(status, body) {
  if (status === 401) return 'GitHub не прийняв ключ доступу. Можливо, термін його дії минув: замініть його на сторінці «Доступ».';
  if (status === 403 || status === 429) return /rate limit/i.test(body?.message ?? '') ? 'GitHub просить зачекати кілька хвилин.' : 'Ключ доступу не має потрібного дозволу. Потрібен дозвіл Contents: Read and write для kurahivka-game.';
  if (status === 404) return 'GitHub цього не знайшов або ключ доступу не бачить репозиторію.';
  if (status === 409) return 'Хтось саме змінив ці дані. Спробуйте ще раз.';
  return `GitHub відповів помилкою ${status}: ${body?.message ?? 'без пояснення'}`;
}

export async function api(method, path, body) {
  let response;
  try {
    response = await fetch(API + path, {
      method,
      // Браузер сам питає «чи змінилося?»; незмінену відповідь GitHub не зараховує до ліміту, тож питати можна часто.
      cache: method === 'GET' ? 'no-cache' : 'no-store',
      headers: { Accept: 'application/vnd.github+json', ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new GitHubError(0, 'Немає зв’язку з GitHub. Перевірте інтернет.');
  }
  const text = await response.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { /* не JSON */ }
  if (!response.ok) throw new GitHubError(response.status, explain(response.status, data));
  return data;
}

const bytesToBase64 = bytes => {
  let text = '';
  for (let i = 0; i < bytes.length; i += 32768) text += String.fromCharCode(...bytes.subarray(i, i + 32768));
  return btoa(text);
};
const textToBase64 = text => bytesToBase64(new TextEncoder().encode(text));
const base64ToText = text => new TextDecoder().decode(Uint8Array.from(atob(text.replace(/\s/g, '')), c => c.charCodeAt(0))).replace(/^\uFEFF/, '');

/** Повертає {data, sha}; файлу немає — data = null. */
export async function readJson(path, ref = BRANCH) {
  try {
    const file = await api('GET', `${REPO_URL}/contents/${path}?ref=${encodeURIComponent(ref)}`);
    return { data: JSON.parse(base64ToText(file.content)), sha: file.sha };
  } catch (e) {
    if (e.status === 404) return { data: null, sha: undefined };
    if (e instanceof SyntaxError) throw new Error(`Файл ${path} пошкоджено: це не JSON.`);
    throw e;
  }
}

/** Сейф читаємо до входу, коли ключа ще немає; якщо ліміт GitHub вичерпано, беремо копію з raw. */
export async function readVault() {
  try {
    return (await readJson('admin/vault.json')).data;
  } catch (e) {
    const response = await fetch(`${RAW}admin/vault.json`, { cache: 'no-store' }).catch(() => null);
    if (!response?.ok) throw e;
    return response.json();
  }
}

const say = (login, text) => `Адмінка, ${login}: ${text}`;
const putFile = (path, content, sha, message) =>
  api('PUT', `${REPO_URL}/contents/${path}`, { message, content, sha, branch: BRANCH });

/** Читає свіжий файл, змінює й записує; якщо хтось устиг раніше — повторює на нових даних. */
export async function changeJson(path, change, login, action) {
  for (let attempt = 0; ; attempt++) {
    const { data, sha } = await readJson(path);
    const next = change(structuredClone(data ?? {}));
    try {
      await putFile(path, textToBase64(JSON.stringify(next, null, 2) + '\n'), sha, say(login, action));
      return next;
    } catch (e) {
      if (e.status !== 409 || attempt >= 3) throw e;
      await new Promise(r => setTimeout(r, 400 * (attempt + 1)));
    }
  }
}

export const uploadImage = async (name, blob, login) =>
  putFile(`news/${name}`, bytesToBase64(new Uint8Array(await blob.arrayBuffer())), undefined, say(login, 'картинка новини'));

export async function deleteImage(name, login) {
  try {
    const { sha } = await api('GET', `${REPO_URL}/contents/news/${name}?ref=${BRANCH}`);
    await api('DELETE', `${REPO_URL}/contents/news/${name}`, { message: say(login, 'прибрано картинку новини'), sha, branch: BRANCH });
  } catch (e) {
    if (e.status !== 404) throw e;
  }
}

/** Для дій, які не змінюють файлів: слід у журналі. */
export async function logAction(login, action) {
  await changeJson('admin/last-action.json', () => ({ who: login, what: action, at: new Date().toISOString() }), login, action);
}

export const imageUrl = name => RAW + 'news/' + name;

export async function readLog() {
  const commits = await api('GET', `${REPO_URL}/commits?sha=${BRANCH}&per_page=100`);
  return commits.map(c => {
    const line = c.commit.message.split('\n')[0];
    const match = /^Адмінка, ([^:]+): (.+)$/.exec(line);
    return { who: match?.[1] ?? c.author?.login ?? c.commit.author.name, what: match?.[2] ?? line, at: c.commit.committer.date, panel: !!match };
  }).filter(e => e.what !== 'картинка новини' && e.what !== 'прибрано картинку новини');
}

export const readReleases = repo => api('GET', `/repos/${OWNER}/${repo}/releases?per_page=30`);
export async function readLatest(repo) {
  try { return await api('GET', `/repos/${OWNER}/${repo}/releases/latest`); } catch (e) { if (e.status === 404) return null; throw e; }
}
export const editRelease = (id, change) => api('PATCH', `${REPO_URL}/releases/${id}`, change);

/** Онлайн каже лаунчер на цьому комп'ютері: браузер не вміє питати сервер гри. null — лаунчер не відповів. */
export async function readOnline() {
  try {
    const response = await fetch('http://127.0.0.1:47822/online', { cache: 'no-store', signal: AbortSignal.timeout(8000) });
    return response.ok ? await response.json() : null;
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------- нова версія гри

const PART = 4 * 1024 * 1024;
const MAX_TOTAL = 700 * 1024 * 1024;

/** Назви файлів у zip без розпакування: читаємо лише зміст у кінці архіву. */
async function zipNames(file) {
  const tail = new DataView(await file.slice(Math.max(0, file.size - 65_600)).arrayBuffer());
  let at = tail.byteLength - 22;
  while (at >= 0 && tail.getUint32(at, true) !== 0x06054b50) at--;
  if (at < 0) throw new Error('Це не zip-архів або він пошкоджений.');
  const size = tail.getUint32(at + 12, true);
  const start = tail.getUint32(at + 16, true);
  const list = new DataView(await file.slice(start, start + size).arrayBuffer());
  const names = [];
  for (let i = 0; i + 46 <= list.byteLength && list.getUint32(i, true) === 0x02014b50;) {
    const length = list.getUint16(i + 28, true);
    names.push(new TextDecoder().decode(new Uint8Array(list.buffer, i + 46, length)));
    i += 46 + length + list.getUint16(i + 30, true) + list.getUint16(i + 32, true);
  }
  return names;
}

const base = name => name.split(/[\\/]/).pop();
const PROJECT = 'Це проєкт Godot, а не зібрана гра. Його код потрапив би у відкритий доступ. Спершу зберіть гру: Project → Export, без Embed PCK.';

/** Перевіряє вибране й повертає файли для передавання: [{name, file, pack}]. */
export async function chooseGameFiles(files) {
  if (files.some(f => f.name === 'project.godot')) throw new Error(PROJECT);
  const useful = files.filter(f => /\.(zip|exe|pck)$/i.test(f.name) && !/\.console\.exe$/i.test(f.name));
  const of = kind => useful.filter(f => f.name.toLowerCase().endsWith(kind));
  const [zips, exes, packs] = [of('.zip'), of('.exe'), of('.pck')];
  let result;
  if (zips.length === 1 && !packs.length) {
    const names = await zipNames(zips[0]);
    if (names.some(n => base(n) === 'project.godot')) throw new Error(PROJECT);
    if (names.filter(n => /\.pck$/i.test(n)).length !== 1 || !names.some(n => /\.exe$/i.test(n))) throw new Error('В архіві мають бути .exe гри та один .pck поруч із ним.');
    result = [{ name: 'game.zip', file: zips[0], pack: false }];
  } else if (packs.length === 1 && exes.length <= 1) {
    const magic = new Uint8Array(await packs[0].slice(0, 4).arrayBuffer());
    if (String.fromCharCode(...magic) !== 'GDPC') throw new Error('Файл .pck пошкоджений або це не гра Godot.');
    result = [{ name: 'game.pck', file: packs[0], pack: true }];
    if (exes.length) result.push({ name: 'game.exe', file: exes[0], pack: true });
  } else if (exes.length && !packs.length) {
    throw new Error('Потрібен ще файл .pck. У Godot під час експорту вимкніть «Embed PCK».');
  } else {
    throw new Error('Виберіть один zip із грою або файли .exe і .pck однієї збірки.');
  }
  if (result.reduce((sum, f) => sum + f.file.size, 0) > MAX_TOTAL) throw new Error('Файли завеликі: разом більше ніж 700 МБ.');
  return result;
}

const toDataUrl = blob => new Promise((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve(reader.result.slice(reader.result.indexOf(',') + 1));
  reader.onerror = () => reject(new Error('Файл не читається. Можливо, його змінили або перемістили.'));
  reader.readAsDataURL(blob);
});

/** Під час довгого передавання GitHub часом відмовляє й справжньому ключу (навіть 401), тому повторюємо. */
async function persist(method, path, body) {
  for (let attempt = 0; ; attempt++) {
    try {
      return await api(method, path, body);
    } catch (e) {
      if (attempt >= 4 || [404, 422].includes(e.status)) throw e;
      await new Promise(r => setTimeout(r, 2000 * (attempt + 1)));
    }
  }
}

const sendPart = async blob => (await persist('POST', `${REPO_URL}/git/blobs`, { content: await toDataUrl(blob), encoding: 'base64' })).sha;

const refUrl = id => `${REPO_URL}/git/refs/heads/upload-${id}`;

/**
 * Передає файли частинами в тимчасову гілку та просить GitHub зібрати випуск.
 * onStage('pack' | 'send' | 'build'), onProgress(0..1).
 */
export async function sendGame({ files, version, notes, login }, onStage, onProgress) {
  onStage('pack');
  const manifest = { version, notes, by: login, test: TEST, files: [] };
  const packed = [];
  for (const { name, file, pack } of files) {
    const blob = pack ? await new Response(file.stream().pipeThrough(new CompressionStream('gzip'))).blob() : file;
    const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', await blob.arrayBuffer()));
    packed.push(blob);
    manifest.files.push({ name, gzip: pack, size: blob.size, parts: Math.ceil(blob.size / PART), sha256: [...hash].map(b => b.toString(16).padStart(2, '0')).join('') });
  }

  onStage('send');
  const queue = [];
  packed.forEach((blob, f) => {
    for (let i = 0; i * PART < blob.size; i++) queue.push({ path: `${manifest.files[f].name}.${String(i).padStart(3, '0')}`, blob: blob.slice(i * PART, (i + 1) * PART) });
  });
  const tree = [{ path: 'manifest.json', mode: '100644', type: 'blob', content: JSON.stringify(manifest) }];
  const total = queue.length;
  let done = 0;
  const worker = async () => {
    for (let item; (item = queue.shift());) {
      try {
        tree.push({ path: item.path, mode: '100644', type: 'blob', sha: await sendPart(item.blob) });
      } catch (e) {
        queue.length = 0;
        throw e;
      }
      onProgress(++done / total);
    }
  };
  await Promise.all([worker(), worker()]);

  const id = `${Date.now()}-${Math.random().toString(36).slice(2, 8).padEnd(6, '0')}`;
  const { sha: treeSha } = await persist('POST', `${REPO_URL}/git/trees`, { tree });
  const { sha } = await persist('POST', `${REPO_URL}/git/commits`, { message: `Файли гри ${version}`, tree: treeSha, parents: [] });
  await api('POST', `${REPO_URL}/git/refs`, { ref: `refs/heads/upload-${id}`, sha });
  onStage('build');
  try {
    await persist('POST', `${REPO_URL}/dispatches`, { event_type: 'game-update', client_payload: { id } });
  } catch (e) {
    await api('DELETE', refUrl(id)).catch(() => {});
    throw e;
  }
  return id;
}

/** Чекає, доки GitHub збере випуск: успіх прибирає тимчасову гілку, невдача лишає в ній пояснення. */
export async function waitForGame(id, { minutes = 20, pause = 5000 } = {}) {
  const end = Date.now() + minutes * 60_000;
  let misses = 0;
  while (Date.now() < end) {
    await new Promise(r => setTimeout(r, pause));
    try {
      await api('GET', `${REPO_URL}/git/ref/heads/upload-${id}`);
      const { data } = await readJson('result.json', `upload-${id}`);
      misses = 0;
      if (data?.error) {
        await api('DELETE', refUrl(id)).catch(() => {});
        throw Object.assign(new Error(data.error), { final: true });
      }
    } catch (e) {
      if (e.final) throw e;
      if (e.status === 404) return;
      if (++misses > 10) throw e;
    }
  }
  throw new Error('GitHub не впорався за 20 хвилин. Подивіться вкладку Actions у репозиторії kurahivka-game.');
}
