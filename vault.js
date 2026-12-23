// Сейф: зашифрований ключ доступу до GitHub. Сам файл публічний, відкриває його лише логін разом із паролем.
// Пароль → PBKDF2-SHA256 → ключ, яким зашифровано «ключ даних» окремо для кожного логіна; ключем даних зашифровано доступ.

export const ITERATIONS = 600_000;
const encoder = new TextEncoder();
const decoder = new TextDecoder();

const toBase64 = bytes => btoa(String.fromCharCode(...new Uint8Array(bytes)));
const fromBase64 = text => Uint8Array.from(atob(text), c => c.charCodeAt(0));
const random = size => crypto.getRandomValues(new Uint8Array(size));

async function deriveKey(login, password, salt, iterations) {
  const material = await crypto.subtle.importKey('raw', encoder.encode(password), 'PBKDF2', false, ['deriveKey']);
  const name = encoder.encode(login.trim().toLowerCase());
  const mixed = new Uint8Array(salt.length + name.length);
  mixed.set(salt);
  mixed.set(name, salt.length);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt: mixed, iterations }, material, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}

async function seal(key, value) {
  const iv = random(12);
  const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, encoder.encode(JSON.stringify(value)));
  return { iv: toBase64(iv), data: toBase64(data) };
}

async function open(key, box) {
  const data = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: fromBase64(box.iv) }, key, fromBase64(box.data));
  return JSON.parse(decoder.decode(data));
}

const importDataKey = raw => crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']);

/** Новий сейф: новий ключ даних, тож старі копії файлу нового доступу не відкриють. */
export async function createVault(logins, password, token) {
  const salt = random(16);
  const raw = random(32);
  const users = [];
  for (const login of logins) {
    users.push(await seal(await deriveKey(login, password, salt, ITERATIONS), { login, key: toBase64(raw) }));
  }
  return { version: 1, iterations: ITERATIONS, salt: toBase64(salt), users, secret: await seal(await importDataKey(raw), { logins, token: token ?? '' }) };
}

/** null — логін або пароль неправильні. */
export async function openVault(vault, login, password) {
  const key = await deriveKey(login, password, fromBase64(vault.salt), Math.max(vault.iterations, ITERATIONS));
  for (const box of vault.users) {
    try {
      const user = await open(key, box);
      const secret = await open(await importDataKey(fromBase64(user.key)), vault.secret);
      return { login: user.login, dataKey: user.key, ...secret };
    } catch {
      // Конверт іншого користувача.
    }
  }
  return null;
}

/** Той самий сейф з іншим доступом. */
export async function withToken(vault, session, token) {
  return { ...vault, secret: await seal(await importDataKey(fromBase64(session.dataKey)), { logins: session.logins, token }) };
}

const ALPHABET = 'abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';

/** П'ять груп по п'ять знаків без схожих між собою літер, близько 145 біт. */
export function createPassword() {
  let text = '';
  while (text.length < 25) {
    const [value] = random(1);
    if (value < ALPHABET.length * Math.floor(256 / ALPHABET.length)) {
      text += ALPHABET[value % ALPHABET.length];
    }
  }
  return text.match(/.{5}/g).join('-');
}
