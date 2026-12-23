/**
 * 油库提货查询系统 - 免费访问量统计后端（Cloudflare Workers + KV，¥0 永久免费额度）
 *
 * 功能：
 * 1. POST /api/visit : 服务端自动获取真实访客 IP（CF-Connecting-IP），按「同 IP 10 分钟内只算 1 次」去重记入会话
 * 2. GET  /api/stats : 需携带管理员密钥（Authorization: Bearer <ADMIN_STATS_KEY>），返回每日访问量热力图数据与详细 IP/时间记录
 *
 * 部署所需绑定（Cloudflare Dashboard -> Workers & Pages）：
 * - KV Namespace 绑定名：ANALYTICS_KV
 * - 环境变量 Secret：ADMIN_STATS_KEY（与管理员后台「访问统计管理密钥」保持一致）
 */

const SESSION_WINDOW_MS = 10 * 60 * 1000; // 10 分钟同 IP 会话去重窗口
const MAX_LOGS_RETAINED = 1500;
const MAX_DAYS_RETAINED = 370;

function corsHeaders(origin) {
  return {
    'Access-Control-Allow-Origin': origin || '*',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    'Access-Control-Max-Age': '86400'
  };
}

function jsonResponse(data, status, origin) {
  return new Response(JSON.stringify(data), {
    status: status || 200,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      ...corsHeaders(origin)
    }
  });
}

function getBeijingTimeParts(nowMs) {
  const d = new Date(nowMs + 8 * 3600 * 1000);
  const pad = (n) => String(n).padStart(2, '0');
  const dateStr = `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
  const timeStr = `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())}`;
  return {
    dateStr,
    timeStr,
    fullStr: `${dateStr} ${timeStr}`
  };
}

function extractClientIp(request) {
  const cfIp = request.headers.get('CF-Connecting-IP');
  if (cfIp) return cfIp.trim();
  const xff = request.headers.get('X-Forwarded-For');
  if (xff) return xff.split(',')[0].trim();
  return 'unknown';
}

async function handleVisit(request, env, origin) {
  const nowMs = Date.now();
  const ip = extractClientIp(request);
  const bj = getBeijingTimeParts(nowMs);

  let body = {};
  try {
    body = await request.json();
  } catch (e) {
    // empty body allowed
  }

  const clientName = String(body.clientName || '').trim().slice(0, 40);
  const role = body.role === 'admin' ? 'admin' : body.role === 'customer' ? 'customer' : 'guest';
  const page = String(body.page || 'index').trim().slice(0, 30);

  // 1. 检查该 IP 上一次活跃时间（10 分钟去重）
  const sessionKey = `sess:${ip}`;
  const lastRaw = await env.ANALYTICS_KV.get(sessionKey);
  const lastTs = lastRaw ? Number(lastRaw) : 0;

  if (lastTs > 0 && nowMs - lastTs < SESSION_WINDOW_MS) {
    // 10 分钟内重复访问：仅刷新会话活跃时间（可选：若刚从未登录变为已登录，补记客户名到最近一条）
    await env.ANALYTICS_KV.put(sessionKey, String(nowMs), { expirationTtl: 1800 });

    if (clientName) {
      try {
        const logsRaw = await env.ANALYTICS_KV.get('visit_logs');
        if (logsRaw) {
          const logs = JSON.parse(logsRaw);
          const recent = logs.find(
            (item) => item.ip === ip && nowMs - Number(item.ts || 0) < SESSION_WINDOW_MS
          );
          if (recent && !recent.clientName) {
            recent.clientName = clientName;
            recent.role = role;
            await env.ANALYTICS_KV.put('visit_logs', JSON.stringify(logs));
          }
        }
      } catch (e) {
        // non-fatal
      }
    }

    return jsonResponse({ ok: true, counted: false, reason: 'within_10min_session' }, 200, origin);
  }

  // 2. 超过 10 分钟或首次访问 -> 计为新一次会话访问
  await env.ANALYTICS_KV.put(sessionKey, String(nowMs), { expirationTtl: 1800 });

  // 更新每日汇总（daily_counts）
  const countsRaw = await env.ANALYTICS_KV.get('daily_counts');
  const dailyCounts = countsRaw ? JSON.parse(countsRaw) : {};
  dailyCounts[bj.dateStr] = (Number(dailyCounts[bj.dateStr]) || 0) + 1;

  // 仅保留最近 370 天
  const allDays = Object.keys(dailyCounts).sort();
  if (allDays.length > MAX_DAYS_RETAINED) {
    for (const oldDay of allDays.slice(0, allDays.length - MAX_DAYS_RETAINED)) {
      delete dailyCounts[oldDay];
    }
  }
  await env.ANALYTICS_KV.put('daily_counts', JSON.stringify(dailyCounts));

  // 更新详细访问日志（visit_logs）
  const logsRaw = await env.ANALYTICS_KV.get('visit_logs');
  const logs = logsRaw ? JSON.parse(logsRaw) : [];
  const cf = request.cf || {};
  const location = [cf.country, cf.region, cf.city].filter(Boolean).join(' / ');

  logs.unshift({
    id: `v_${nowMs}_${Math.random().toString(36).slice(2, 6)}`,
    ts: nowMs,
    date: bj.dateStr,
    time: bj.fullStr,
    ip,
    clientName,
    role,
    page,
    location
  });

  if (logs.length > MAX_LOGS_RETAINED) {
    logs.length = MAX_LOGS_RETAINED;
  }
  await env.ANALYTICS_KV.put('visit_logs', JSON.stringify(logs));

  return jsonResponse({ ok: true, counted: true, date: bj.dateStr }, 200, origin);
}

async function handleStats(request, env, origin) {
  const expectedKey = String(env.ADMIN_STATS_KEY || '').trim();
  const authHeader = request.headers.get('Authorization') || '';
  const providedKey = authHeader.replace(/^Bearer\s+/i, '').trim();

  if (!expectedKey || providedKey !== expectedKey) {
    return jsonResponse({ ok: false, error: 'Unauthorized: 统计管理密钥无效' }, 401, origin);
  }

  const [countsRaw, logsRaw] = await Promise.all([
    env.ANALYTICS_KV.get('daily_counts'),
    env.ANALYTICS_KV.get('visit_logs')
  ]);

  const dailyCounts = countsRaw ? JSON.parse(countsRaw) : {};
  const logs = logsRaw ? JSON.parse(logsRaw) : [];
  const today = getBeijingTimeParts(Date.now()).dateStr;

  return jsonResponse(
    {
      ok: true,
      mode: 'cloud',
      todayDate: today,
      todayCount: Number(dailyCounts[today]) || 0,
      dailyCounts,
      logs
    },
    200,
    origin
  );
}

export default {
  async fetch(request, env) {
    const origin = request.headers.get('Origin') || '*';
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: corsHeaders(origin) });
    }

    const url = new URL(request.url);
    if (!env.ANALYTICS_KV) {
      return jsonResponse({ ok: false, error: 'Missing KV binding: ANALYTICS_KV' }, 500, origin);
    }

    if (url.pathname === '/api/visit' && request.method === 'POST') {
      return handleVisit(request, env, origin);
    }
    if (url.pathname === '/api/stats' && request.method === 'GET') {
      return handleStats(request, env, origin);
    }
    if (url.pathname === '/' || url.pathname === '/health') {
      return jsonResponse({ ok: true, service: 'oil-schedule-analytics', sessionWindowMinutes: 10 }, 200, origin);
    }

    return jsonResponse({ ok: false, error: 'Not Found' }, 404, origin);
  }
};
