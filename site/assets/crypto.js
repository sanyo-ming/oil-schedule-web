/**
 * 浏览器端原生 Web Crypto API 加密模块（零第三方依赖）
 * - 主密钥加密（用于保护 GitHub 仓库中的客户名册、草稿与排班源数据）
 * - 信封加密（一客一密：随机 DEK 加密公开数据，每个启用客户用独立账号+密码包裹 DEK）
 */
window.OilCrypto = (function () {
  const PBKDF2_ITERATIONS = 120000;
  const encoder = new TextEncoder();
  const decoder = new TextDecoder();

  function assertSubtle() {
    if (!window.crypto || !window.crypto.subtle) {
      throw new Error(
        '当前页面未处于安全上下文（请双击 preview.bat 通过 http://localhost:8080 预览，或部署到 https 网址访问）'
      );
    }
    return window.crypto.subtle;
  }

  function bytesToBase64(bytes) {
    let bin = '';
    const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    for (let i = 0; i < arr.length; i += 1) {
      bin += String.fromCharCode(arr[i]);
    }
    return btoa(bin);
  }

  function base64ToBytes(b64) {
    const bin = atob(String(b64 || '').replace(/\s/g, ''));
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i += 1) {
      bytes[i] = bin.charCodeAt(i);
    }
    return bytes;
  }

  function bytesToHex(bytes) {
    return Array.from(new Uint8Array(bytes))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }

  function randomBytes(len) {
    const arr = new Uint8Array(len);
    window.crypto.getRandomValues(arr);
    return arr;
  }

  async function sha256Hex(text) {
    const subtle = assertSubtle();
    const digest = await subtle.digest('SHA-256', encoder.encode(text));
    return bytesToHex(digest);
  }

  async function deriveAesKey(password, saltBytes, iterations) {
    const subtle = assertSubtle();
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
        iterations: iterations || PBKDF2_ITERATIONS,
        hash: 'SHA-256'
      },
      keyMaterial,
      { name: 'AES-GCM', length: 256 },
      false,
      ['encrypt', 'decrypt']
    );
  }

  /**
   * 用单一主密码加密 JSON 对象（用于 drafts/*.enc.json 和 vault/*.enc.json）
   */
  async function encryptWithPassword(obj, password) {
    const subtle = assertSubtle();
    if (!password) throw new Error('主加密密钥不能为空');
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

  /**
   * 用单一主密码解密 JSON 对象
   */
  async function decryptWithPassword(box, password) {
    const subtle = assertSubtle();
    if (!password) throw new Error('请填写主加密密钥');
    const salt = base64ToBytes(box.salt);
    const iv = base64ToBytes(box.iv);
    const cipherBytes = base64ToBytes(box.data);
    const key = await deriveAesKey(password, salt, box.iter || PBKDF2_ITERATIONS);
    try {
      const plainBuf = await subtle.decrypt({ name: 'AES-GCM', iv }, key, cipherBytes);
      return JSON.parse(decoder.decode(plainBuf));
    } catch (err) {
      throw new Error('主加密密钥错误或密文已损坏');
    }
  }

  async function computeClientLookupId(pepper, username) {
    const norm = String(username || '').trim().toLowerCase();
    return sha256Hex(`${pepper}:${norm}`);
  }

  /**
   * 角色分离信封加密：把公开排班数据加密成 site/data/published.enc.json
   * - 普通客户信封：仅含 { role: 'customer', dek, displayName }，绝不含任何写入凭证
   * - 管理员信封：含 { role: 'admin', dek, displayName, adminSecrets }，登录即自动获得管理权限
   * - 停用或删除任何账号后重新生成全新随机 DEK，被移出者立刻无法解密
   */
  async function encryptPublishedBundle(publishedData, accounts, adminSecrets) {
    const subtle = assertSubtle();
    const activeAccounts = (accounts || []).filter(
      (c) => c && c.enabled !== false && String(c.username || '').trim() && String(c.password || '').trim()
    );

    // 1. 生成全新随机 256-bit DEK
    const dekRaw = randomBytes(32);
    const dekKey = await subtle.importKey('raw', dekRaw, { name: 'AES-GCM' }, false, ['encrypt']);
    const dekB64 = bytesToBase64(dekRaw);

    // 2. 用 DEK 加密完整排班与通知数据
    const payloadIv = randomBytes(12);
    const plainBytes = encoder.encode(JSON.stringify(publishedData));
    const payloadCipher = await subtle.encrypt({ name: 'AES-GCM', iv: payloadIv }, dekKey, plainBytes);

    // 3. 为每个启用账号单独包裹信封（账号名经 pepper+SHA256 隐藏）
    const pepper = bytesToHex(randomBytes(16));
    const keys = [];

    for (const acc of activeAccounts) {
      const id = await computeClientLookupId(pepper, acc.username);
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

  /**
   * 统一登录解密：自动识别 role ('admin' | 'customer')，仅管理员返回 adminSecrets
   */
  async function decryptPublishedBundle(bundle, username, password) {
    const subtle = assertSubtle();
    const normUser = String(username || '').trim();
    const pass = String(password || '').trim();

    if (!normUser || !pass) {
      throw new Error('请输入账号和密码');
    }
    if (!bundle || !bundle.payload || !Array.isArray(bundle.keys)) {
      throw new Error('加密数据包格式无效');
    }

    const lookupId = await computeClientLookupId(bundle.pepper || '', normUser);
    const entry = bundle.keys.find((k) => k.id === lookupId);
    if (!entry) {
      const err = new Error('账号不存在或访问权限已被管理员停用');
      err.code = 'USER_NOT_FOUND';
      throw err;
    }

    let envelope;
    try {
      const kek = await deriveAesKey(pass, base64ToBytes(entry.salt), bundle.iter || PBKDF2_ITERATIONS);
      const unwrappedBuf = await subtle.decrypt(
        { name: 'AES-GCM', iv: base64ToBytes(entry.iv) },
        kek,
        base64ToBytes(entry.wrapped)
      );
      envelope = JSON.parse(decoder.decode(unwrappedBuf));
    } catch (e) {
      const err = new Error('密码错误，请核对后重试');
      err.code = 'BAD_PASSWORD';
      throw err;
    }

    try {
      const dekKey = await subtle.importKey(
        'raw',
        base64ToBytes(envelope.dek),
        { name: 'AES-GCM' },
        false,
        ['decrypt']
      );
      const plainBuf = await subtle.decrypt(
        { name: 'AES-GCM', iv: base64ToBytes(bundle.payload.iv) },
        dekKey,
        base64ToBytes(bundle.payload.data)
      );
      const role = envelope.role === 'admin' ? 'admin' : 'customer';
      return {
        role,
        displayName: envelope.displayName || normUser,
        adminSecrets: role === 'admin' ? (envelope.adminSecrets || null) : null,
        data: JSON.parse(decoder.decode(plainBuf))
      };
    } catch (e) {
      throw new Error('数据解密失败，请联系管理员重新发布');
    }
  }

  return {
    encryptWithPassword,
    decryptWithPassword,
    encryptPublishedBundle,
    decryptPublishedBundle
  };
})();
