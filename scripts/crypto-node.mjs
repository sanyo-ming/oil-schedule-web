import { webcrypto } from 'node:crypto';

const subtle = webcrypto.subtle;
const encoder = new TextEncoder();
const decoder = new TextDecoder();
const PBKDF2_ITERATIONS = 120000;

function bytesToBase64(bytes) {
  return Buffer.from(bytes).toString('base64');
}

function base64ToBytes(b64) {
  return new Uint8Array(Buffer.from(String(b64 || ''), 'base64'));
}

function bytesToHex(bytes) {
  return Buffer.from(bytes).toString('hex');
}

function randomBytes(len) {
  const arr = new Uint8Array(len);
  webcrypto.getRandomValues(arr);
  return arr;
}

async function sha256Hex(text) {
  const digest = await subtle.digest('SHA-256', encoder.encode(text));
  return bytesToHex(new Uint8Array(digest));
}

async function deriveAesKey(password, saltBytes, iterations = PBKDF2_ITERATIONS) {
  const keyMaterial = await subtle.importKey(
    'raw',
    encoder.encode(String(password)),
    'PBKDF2',
    false,
    ['deriveKey']
  );
  return subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: saltBytes,
      iterations,
      hash: 'SHA-256'
    },
    keyMaterial,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

export async function encryptWithPassword(obj, password) {
  if (!password) throw new Error('Master key is required');
  const salt = randomBytes(16);
  const iv = randomBytes(12);
  const key = await deriveAesKey(password, salt, PBKDF2_ITERATIONS);
  const plainBytes = encoder.encode(JSON.stringify(obj));
  const cipherBuf = await subtle.encrypt({ name: 'AES-GCM', iv }, key, plainBytes);
  return {
    v: 2,
    alg: 'PBKDF2-AES-256-GCM',
    iter: PBKDF2_ITERATIONS,
    salt: bytesToBase64(salt),
    iv: bytesToBase64(iv),
    data: bytesToBase64(new Uint8Array(cipherBuf))
  };
}

export async function decryptWithPassword(box, password) {
  if (!password) throw new Error('Master key is required');
  const salt = base64ToBytes(box.salt);
  const iv = base64ToBytes(box.iv);
  const cipherBytes = base64ToBytes(box.data);
  const key = await deriveAesKey(password, salt, box.iter || PBKDF2_ITERATIONS);
  const plainBuf = await subtle.decrypt({ name: 'AES-GCM', iv }, key, cipherBytes);
  return JSON.parse(decoder.decode(plainBuf));
}

export async function encryptPublishedBundle(publishedData, accounts, adminSecrets) {
  const activeAccounts = (accounts || []).filter(
    (c) => c && c.enabled !== false && String(c.username || '').trim() && String(c.password || '').trim()
  );

  const dekRaw = randomBytes(32);
  const dekKey = await subtle.importKey('raw', dekRaw, { name: 'AES-GCM' }, false, ['encrypt']);
  const dekB64 = bytesToBase64(dekRaw);

  const payloadIv = randomBytes(12);
  const plainBytes = encoder.encode(JSON.stringify(publishedData));
  const payloadCipher = await subtle.encrypt({ name: 'AES-GCM', iv: payloadIv }, dekKey, plainBytes);

  const pepper = bytesToHex(randomBytes(16));
  const keys = [];

  for (const acc of activeAccounts) {
    const norm = String(acc.username).trim().toLowerCase();
    const id = await sha256Hex(`${pepper}:${norm}`);
    const salt = randomBytes(16);
    const iv = randomBytes(12);
    const kek = await deriveAesKey(acc.password, salt, PBKDF2_ITERATIONS);
    const role = acc.role === 'admin' ? 'admin' : 'customer';

    const envelopeObj = {
      role,
      dek: dekB64,
      displayName: String(acc.displayName || acc.username).trim()
    };
    if (role === 'admin' && adminSecrets) {
      envelopeObj.adminSecrets = {
        repo: String(adminSecrets.repo || '').trim(),
        branch: String(adminSecrets.branch || 'main').trim() || 'main',
        token: String(adminSecrets.token || '').trim(),
        masterKey: String(adminSecrets.masterKey || '').trim(),
        analyticsUrl: String(adminSecrets.analyticsUrl || '').trim(),
        analyticsKey: String(adminSecrets.analyticsKey || '').trim()
      };
    }

    const envelopePlain = encoder.encode(JSON.stringify(envelopeObj));
    const wrappedBuf = await subtle.encrypt({ name: 'AES-GCM', iv }, kek, envelopePlain);
    keys.push({
      id,
      salt: bytesToBase64(salt),
      iv: bytesToBase64(iv),
      wrapped: bytesToBase64(new Uint8Array(wrappedBuf))
    });
  }

  return {
    v: 3,
    siteTitle: publishedData.siteTitle || '油库提货时间查询',
    publishTimeText: publishedData.publishTimeText || '15:00',
    updatedAt: publishedData.updatedAt || '',
    analyticsEndpoint: String((adminSecrets && adminSecrets.analyticsUrl) || '').trim(),
    pepper,
    iter: PBKDF2_ITERATIONS,
    activeCount: keys.length,
    payload: {
      iv: bytesToBase64(payloadIv),
      data: bytesToBase64(new Uint8Array(payloadCipher))
    },
    keys
  };
}

export async function decryptPublishedBundle(bundle, username, password) {
  const norm = String(username || '').trim().toLowerCase();
  const id = await sha256Hex(`${bundle.pepper}:${norm}`);
  const entry = (bundle.keys || []).find((k) => k.id === id);
  if (!entry) {
    throw new Error('USER_NOT_FOUND');
  }
  const kek = await deriveAesKey(password, base64ToBytes(entry.salt), bundle.iter || PBKDF2_ITERATIONS);
  const unwrappedBuf = await subtle.decrypt(
    { name: 'AES-GCM', iv: base64ToBytes(entry.iv) },
    kek,
    base64ToBytes(entry.wrapped)
  );
  const envelope = JSON.parse(decoder.decode(unwrappedBuf));
  const dekKey = await subtle.importKey('raw', base64ToBytes(envelope.dek), { name: 'AES-GCM' }, false, ['decrypt']);
  const plainBuf = await subtle.decrypt(
    { name: 'AES-GCM', iv: base64ToBytes(bundle.payload.iv) },
    dekKey,
    base64ToBytes(bundle.payload.data)
  );
  const role = envelope.role === 'admin' ? 'admin' : 'customer';
  return {
    role,
    displayName: envelope.displayName,
    adminSecrets: role === 'admin' ? (envelope.adminSecrets || null) : null,
    data: JSON.parse(decoder.decode(plainBuf))
  };
}
