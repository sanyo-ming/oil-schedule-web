import fs from 'node:fs';
import path from 'node:path';
import {
  encryptWithPassword,
  encryptPublishedBundle
} from './crypto-node.mjs';

const ROOT = process.cwd();
const MASTER_KEY = (process.env.SCHEDULE_MASTER_KEY || 'admin2026').trim();

function getBeijingDate(offsetDays = 0) {
  const now = new Date();
  const utcMs = now.getTime() + now.getTimezoneOffset() * 60000;
  const bj = new Date(utcMs + 8 * 3600000 + offsetDays * 86400000);
  const pad = (n) => String(n).padStart(2, '0');
  return `${bj.getFullYear()}-${pad(bj.getMonth() + 1)}-${pad(bj.getDate())}`;
}

function decodePattern24To48(str) {
  const map = { N: 'normal', W: 'warning', S: 'stopped', O: 'off' };
  const out = [];
  str.split('').forEach((ch) => {
    const st = map[ch] || 'off';
    out.push(st, st);
  });
  return out;
}

function makeDay(dateStr, publishedAt, announcement, p) {
  return {
    date: dateStr,
    publishedAt,
    announcement,
    depots: {
      ningbo: {
        name: '宁波海能库',
        fuels: {
          diesel: { slots: decodePattern24To48(p.nb_d), note: '' },
          gas92: { slots: decodePattern24To48(p.nb_92), note: '' },
          gas95: { slots: decodePattern24To48(p.nb_95), note: '' }
        }
      },
      taicang: {
        name: '太仓阳鸿库',
        fuels: {
          diesel: { slots: decodePattern24To48(p.tc_d), note: '' },
          gas92: { slots: decodePattern24To48(p.tc_92), note: '' },
          gas95: { slots: decodePattern24To48(p.tc_95), note: '' }
        }
      },
      hangzhou: {
        name: '杭州梁运库',
        fuels: {
          diesel: { slots: decodePattern24To48(p.hz_d), note: '' },
          gas92: { slots: decodePattern24To48(p.hz_92), note: '' },
          gas95: { slots: decodePattern24To48(p.hz_95), note: '' }
        }
      },
      taizhou: {
        name: '台州远洲库',
        fuels: {
          diesel: { slots: decodePattern24To48(p.tz_d || 'OOOOOONNNNNNNNNNNOOOOOOO'), note: '' },
          gas92: { slots: decodePattern24To48(p.tz_92 || 'OOOOOONNNNNNNNNNNOOOOOOO'), note: '' },
          gas95: { slots: decodePattern24To48(p.tz_95 || 'OOOOOONNNNNNNNNNNOOOOOOO'), note: '' }
        }
      }
    }
  };
}

async function seed() {
  const today = getBeijingDate(0);
  const tomorrow = getBeijingDate(1);

  let initialClients = [
    {
      id: 'a_super_1',
      displayName: '总调度管理员',
      username: 'admin',
      password: 'Admin@2026',
      role: 'admin',
      remark: '默认管理员账号（登录后自动出现管理后台入口，上线前请务必改密）',
      enabled: true
    },
    {
      id: 'c_demo_1',
      displayName: '宁波顺达物流',
      username: 'kehu1',
      password: '123456',
      role: 'customer',
      remark: '演示只读客户1',
      enabled: true
    },
    {
      id: 'c_demo_2',
      displayName: '杭州华通油运',
      username: 'kehu2',
      password: '123456',
      role: 'customer',
      remark: '演示只读客户2（可用来测试单独踢出）',
      enabled: true
    }
  ];

  // 支持通过环境变量 INIT_CLIENTS_JSON 传入正式账号清单（含 role: 'admin' | 'customer'）
  if (process.env.INIT_CLIENTS_JSON) {
    const parsed = JSON.parse(process.env.INIT_CLIENTS_JSON);
    if (!Array.isArray(parsed) || parsed.length === 0) {
      throw new Error('INIT_CLIENTS_JSON must be a non-empty JSON array');
    }
    initialClients = parsed.map((c, idx) => ({
      id: c.id || `${c.role === 'admin' ? 'a' : 'c'}_${Date.now()}_${idx + 1}`,
      displayName: String(c.displayName || c.username || `账号${idx + 1}`).trim(),
      username: String(c.username || '').trim(),
      password: String(c.password || '').trim(),
      role: c.role === 'admin' ? 'admin' : 'customer',
      remark: String(c.remark || '').trim(),
      enabled: c.enabled !== false
    }));
  }
  const demoAccounts = initialClients;
  const adminGateway = {
    repo: String(process.env.ADMIN_GH_REPO || '').trim(),
    branch: String(process.env.ADMIN_GH_BRANCH || 'main').trim() || 'main',
    token: String(process.env.ADMIN_GH_TOKEN || '').trim()
  };
  const adminSecrets = Object.assign({}, adminGateway, { masterKey: MASTER_KEY });

  // 次日数据 1:1 复刻《工作簿2.xlsx》的真实 24 小时排班
  const demoSource = {
    siteTitle: '油库提货时间查询',
    publishTimeText: '15:00',
    updatedAt: `${today} 15:00:00`,
    depotVisibility: {
      ningbo: true,
      taicang: true,
      hangzhou: true,
      taizhou: true
    },
    notices: [
      {
        id: 'n_demo_1',
        title: '关于油库提货报备及安全入场的温馨提示',
        content:
          '各位合作客户：\n1. 请所有提货车辆提前30分钟完成进库预约报备，凭有效提货单按作业时段有序入场。\n2. 如遇当日油库临时卸船停发或库存预警，系统将第一时间更新当日时段并在本区域发布最新调度通知。',
        sourceFile: '',
        pinned: true,
        publishedAt: `${today} 08:30:00`
      }
    ],
    schedules: {
      [today]: makeDay(
        today,
        `${today} 08:00:00`,
        '请各位提货车辆核对逐小时作业时段，合理安排进库时间。',
        {
          nb_d: 'OOOOONNNNNNNNNNNNNNNNNNN',
          nb_92: 'OOOOONNNNNNNNNNNNNNNNNNN',
          nb_95: 'OOOOONNNNWWWWNNNNNNNNNNN',
          tc_d: 'NNNNNNNNNNNNNNNNNNNNNNNN',
          tc_92: 'NNNNNNNNNNNNNNNNNNNNNNNN',
          tc_95: 'NNNNNNNNSSSSSSNNNNNNNNNN',
          hz_d: 'OOOOOONNNNNNNNNNNOOOOOOO',
          hz_92: 'OOOOOONNNNNNNNNNNOOOOOOO',
          hz_95: 'OOOOOONNNNNNNNNNNOOOOOOO'
        }
      ),
      [tomorrow]: makeDay(
        tomorrow,
        `${today} 15:00:00`,
        '已按《工作簿2.xlsx》同步次日 24 小时排班：太仓阳鸿库柴油 10:00 起卸船停发，杭州梁运库柴油 06:00-12:00 卸船停发。',
        {
          nb_d: 'OOOOONNNNNNNNNNNNNNNNNNN',
          nb_92: 'OOOOONWWWWNNNNNNNNNNNNNN',
          nb_95: 'OOOOONNNNNNNNNNNNNNNNNNN',
          tc_d: 'NNNNNNWWWWSSSSSSSSSSSSSS',
          tc_92: 'NNNNNNNNNNNNNNNNNNNNNNNN',
          tc_95: 'NNNNNNNNNNNNNNNNNNNNNNNN',
          hz_d: 'OOOOOOSSSSSSNNNNNOOOOOOO',
          hz_92: 'OOOOOONNNNNNNNNNNOOOOOOO',
          hz_95: 'OOOOOOSSSNNNNNNNNOOOOOOO'
        }
      )
    }
  };

  fs.mkdirSync(path.join(ROOT, 'vault'), { recursive: true });
  fs.mkdirSync(path.join(ROOT, 'site', 'data'), { recursive: true });

  const clientsVault = await encryptWithPassword(
    {
      updatedAt: `${today} 15:00:00`,
      adminGateway,
      accounts: demoAccounts,
      clients: demoAccounts
    },
    MASTER_KEY
  );
  const sourceVault = await encryptWithPassword(demoSource, MASTER_KEY);
  const publicBundle = await encryptPublishedBundle(demoSource, demoAccounts, adminSecrets);

  fs.writeFileSync(path.join(ROOT, 'vault', 'clients.enc.json'), JSON.stringify(clientsVault, null, 2) + '\n', 'utf8');
  fs.writeFileSync(path.join(ROOT, 'vault', 'published-source.enc.json'), JSON.stringify(sourceVault, null, 2) + '\n', 'utf8');
  fs.writeFileSync(path.join(ROOT, 'site', 'data', 'published.enc.json'), JSON.stringify(publicBundle, null, 2) + '\n', 'utf8');
  fs.writeFileSync(
    path.join(ROOT, 'site', 'data', 'published-enc-fallback.js'),
    `// 本地预览兜底的纯密文包（绝不含任何明文排班或明文账号密码）\nwindow.__FALLBACK_ENC_BUNDLE__ = ${JSON.stringify(publicBundle)};\n`,
    'utf8'
  );

  console.log(`[seed] 24-hour role-encrypted vault & bundle generated for ${today} & ${tomorrow} (${demoAccounts.length} accounts).`);
}

seed().catch((err) => {
  console.error(err);
  process.exit(1);
});
