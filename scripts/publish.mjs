import fs from 'node:fs';
import path from 'node:path';
import {
  decryptWithPassword,
  encryptWithPassword,
  encryptPublishedBundle
} from './crypto-node.mjs';

const ROOT = process.cwd();
const DRAFTS_DIR = path.join(ROOT, 'drafts');
const VAULT_DIR = path.join(ROOT, 'vault');
const CLIENTS_VAULT_PATH = path.join(VAULT_DIR, 'clients.enc.json');
const SOURCE_VAULT_PATH = path.join(VAULT_DIR, 'published-source.enc.json');
const PUBLIC_ENC_PATH = path.join(ROOT, 'site', 'data', 'published.enc.json');

function getBeijingDate(offsetDays = 0) {
  const now = new Date();
  const utcMs = now.getTime() + now.getTimezoneOffset() * 60000;
  const bj = new Date(utcMs + 8 * 3600000 + offsetDays * 86400000);
  const pad = (n) => String(n).padStart(2, '0');
  const y = bj.getFullYear();
  const m = pad(bj.getMonth() + 1);
  const d = pad(bj.getDate());
  const hh = pad(bj.getHours());
  const mm = pad(bj.getMinutes());
  const ss = pad(bj.getSeconds());
  return {
    dateStr: `${y}-${m}-${d}`,
    fullStr: `${y}-${m}-${d} ${hh}:${mm}:${ss}`
  };
}

function readJsonFile(filePath) {
  const raw = fs.readFileSync(filePath, 'utf8').replace(/^\uFEFF/, '');
  return JSON.parse(raw);
}

async function main() {
  const masterKey = (process.env.SCHEDULE_MASTER_KEY || '').trim();
  if (!masterKey) {
    throw new Error(
      '缺少环境变量 SCHEDULE_MASTER_KEY。请在 GitHub 仓库 Settings -> Secrets and variables -> Actions 中添加 SCHEDULE_MASTER_KEY。'
    );
  }

  const today = getBeijingDate(0);
  const tomorrow = getBeijingDate(1);
  const dayAfter = getBeijingDate(2);
  const targetDates = [today.dateStr, tomorrow.dateStr, dayAfter.dateStr];

  if (!fs.existsSync(CLIENTS_VAULT_PATH)) {
    throw new Error('未找到 vault/clients.enc.json，请先在管理员后台保存一次客户白名单。');
  }

  const clientsVault = await decryptWithPassword(readJsonFile(CLIENTS_VAULT_PATH), masterKey);
  const rawAccounts = Array.isArray(clientsVault.accounts)
    ? clientsVault.accounts
    : Array.isArray(clientsVault.clients)
      ? clientsVault.clients
      : [];
  const accounts = rawAccounts.map((c) => Object.assign({ role: 'customer' }, c));
  const adminGateway = clientsVault.adminGateway || {};
  const adminSecrets = {
    repo: adminGateway.repo || '',
    branch: adminGateway.branch || 'main',
    token: adminGateway.token || '',
    analyticsUrl: adminGateway.analyticsUrl || '',
    analyticsKey: adminGateway.analyticsKey || '',
    masterKey
  };

  let sourceData = {
    siteTitle: '油库提货时间查询',
    publishTimeText: '15:00',
    updatedAt: '',
    schedules: {}
  };

  if (fs.existsSync(SOURCE_VAULT_PATH)) {
    sourceData = await decryptWithPassword(readJsonFile(SOURCE_VAULT_PATH), masterKey);
    sourceData.schedules = sourceData.schedules || {};
  }

  let promotedCount = 0;

  if (fs.existsSync(DRAFTS_DIR)) {
    for (const dateStr of targetDates) {
      const encDraftPath = path.join(DRAFTS_DIR, `${dateStr}.enc.json`);
      if (!fs.existsSync(encDraftPath)) continue;

      const draftData = await decryptWithPassword(readJsonFile(encDraftPath), masterKey);
      draftData.date = dateStr;
      draftData.publishedAt = today.fullStr;
      delete draftData.savedAt;

      sourceData.schedules[dateStr] = draftData;
      sourceData.updatedAt = today.fullStr;

      fs.unlinkSync(encDraftPath);
      promotedCount += 1;
      console.log(`[publish] Promoted encrypted draft ${dateStr}.enc.json`);
    }
  }

  // 清理 10 天前的历史记录
  const allDates = Object.keys(sourceData.schedules).sort();
  let prunedCount = 0;
  if (allDates.length > 10) {
    for (const oldDate of allDates.slice(0, allDates.length - 10)) {
      delete sourceData.schedules[oldDate];
      prunedCount += 1;
    }
  }

  if (promotedCount === 0 && prunedCount === 0 && fs.existsSync(PUBLIC_ENC_PATH)) {
    console.log(`[publish] No pending encrypted drafts for ${targetDates.join(', ')}.`);
    return;
  }

  // 1. 回写加密的源排班库
  const nextSourceVault = await encryptWithPassword(sourceData, masterKey);
  fs.writeFileSync(SOURCE_VAULT_PATH, JSON.stringify(nextSourceVault, null, 2) + '\n', 'utf8');

  // 2. 用全新随机 DEK 重新信封加密公开文件 site/data/published.enc.json（严格区分管理员信封与客户信封）
  const encBundle = await encryptPublishedBundle(sourceData, accounts, adminSecrets);
  fs.writeFileSync(PUBLIC_ENC_PATH, JSON.stringify(encBundle, null, 2) + '\n', 'utf8');

  console.log(
    `[publish] Encrypted bundle updated (${promotedCount} draft(s) promoted, ${encBundle.activeCount} active accounts).`
  );
}

main().catch((err) => {
  console.error('[publish] ERROR:', err.message);
  process.exit(1);
});
