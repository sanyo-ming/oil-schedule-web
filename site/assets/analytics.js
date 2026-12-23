/**
 * 访问量统计模块（前端上报 + 管理员读取）
 * - 支持双模式：
 *   1. 云端模式（配置免费 Cloudflare Worker 地址后）：全网跨设备真实 IP + 服务端 10 分钟会话去重
 *   2. 本机模式（未配置云端接口时自动启用）：本机浏览器 10 分钟同 IP 会话去重，开箱即可验证看板与明细
 */
window.OilAnalytics = (function () {
  const SESSION_WINDOW_MS = 10 * 60 * 1000; // 10 分钟同 IP 去重窗口
  const LOCAL_COUNTS_KEY = 'oil_analytics_local_counts_v1';
  const LOCAL_LOGS_KEY = 'oil_analytics_local_logs_v1';
  const LOCAL_SESS_KEY = 'oil_analytics_local_sessions_v1';
  const LOCAL_IP_CACHE_KEY = 'oil_analytics_cached_ip_v1';

  function getBeijingTimeParts(ts) {
    const d = new Date((ts || Date.now()) + 8 * 3600 * 1000);
    const pad = (n) => String(n).padStart(2, '0');
    const dateStr = `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
    const timeStr = `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())}`;
    return { dateStr, timeStr, fullStr: `${dateStr} ${timeStr}` };
  }

  async function detectBrowserPublicIp() {
    // 缓存 10 分钟避免频繁外呼
    try {
      const cached = JSON.parse(sessionStorage.getItem(LOCAL_IP_CACHE_KEY) || 'null');
      if (cached && cached.ip && Date.now() - cached.ts < SESSION_WINDOW_MS) {
        return cached.ip;
      }
    } catch (e) {
      // ignore
    }

    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 1600);
      const res = await fetch('https://api.ipify.org?format=json', {
        signal: controller.signal,
        cache: 'no-store'
      });
      clearTimeout(timer);
      if (res.ok) {
        const j = await res.json();
        if (j && j.ip) {
          sessionStorage.setItem(LOCAL_IP_CACHE_KEY, JSON.stringify({ ip: j.ip, ts: Date.now() }));
          return j.ip;
        }
      }
    } catch (e) {
      // ignore
    }
    return '本机访问（未连云端统计）';
  }

  function recordLocalVisit(ip, { clientName = '', role = 'guest', page = 'index' }) {
    const nowMs = Date.now();
    const bj = getBeijingTimeParts(nowMs);

    let sessions = {};
    try {
      sessions = JSON.parse(localStorage.getItem(LOCAL_SESS_KEY) || '{}');
    } catch (e) {
      sessions = {};
    }

    const lastTs = Number(sessions[ip] || 0);
    if (lastTs > 0 && nowMs - lastTs < SESSION_WINDOW_MS) {
      // 10 分钟内同 IP 重复访问：仅续期会话不重复计数，若刚完成登录则补充客户名
      sessions[ip] = nowMs;
      localStorage.setItem(LOCAL_SESS_KEY, JSON.stringify(sessions));
      if (clientName) {
        try {
          const logs = JSON.parse(localStorage.getItem(LOCAL_LOGS_KEY) || '[]');
          const recent = logs.find(
            (item) => item.ip === ip && nowMs - Number(item.ts || 0) < SESSION_WINDOW_MS
          );
          if (recent && !recent.clientName) {
            recent.clientName = clientName;
            recent.role = role;
            localStorage.setItem(LOCAL_LOGS_KEY, JSON.stringify(logs));
          }
        } catch (e) {
          // ignore
        }
      }
      return { counted: false };
    }

    // 超过 10 分钟或首次访问 -> 计为新会话
    sessions[ip] = nowMs;
    localStorage.setItem(LOCAL_SESS_KEY, JSON.stringify(sessions));

    let counts = {};
    try {
      counts = JSON.parse(localStorage.getItem(LOCAL_COUNTS_KEY) || '{}');
    } catch (e) {
      counts = {};
    }
    counts[bj.dateStr] = (Number(counts[bj.dateStr]) || 0) + 1;
    localStorage.setItem(LOCAL_COUNTS_KEY, JSON.stringify(counts));

    let logs = [];
    try {
      logs = JSON.parse(localStorage.getItem(LOCAL_LOGS_KEY) || '[]');
    } catch (e) {
      logs = [];
    }
    logs.unshift({
      id: `lv_${nowMs}_${Math.random().toString(36).slice(2, 6)}`,
      ts: nowMs,
      date: bj.dateStr,
      time: bj.fullStr,
      ip,
      clientName,
      role,
      page,
      location: '本机记录'
    });
    if (logs.length > 500) logs.length = 500;
    localStorage.setItem(LOCAL_LOGS_KEY, JSON.stringify(logs));
    return { counted: true };
  }

  /**
   * 上报一次页面访问（非阻塞，不拖慢客户打开速度）
   */
  async function recordPageVisit({ analyticsEndpoint = '', clientName = '', role = 'guest', page = 'index' } = {}) {
    const cleanEndpoint = String(analyticsEndpoint || '').trim().replace(/\/+$/, '');

    // 若配置了云端 Cloudflare Worker，直接上报到云端（由服务端获取真实 IP 并做 10 分钟去重）
    if (cleanEndpoint) {
      try {
        await fetch(`${cleanEndpoint}/api/visit`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ clientName, role, page }),
          keepalive: true
        });
      } catch (e) {
        console.warn('Cloud analytics ping failed:', e);
      }
    }

    // 同时记录一份本机兜底日志（方便无云端时也能在本机看到真实记录）
    try {
      const ip = await detectBrowserPublicIp();
      recordLocalVisit(ip, { clientName, role, page });
    } catch (e) {
      // ignore
    }
  }

  function readLocalStats() {
    const today = getBeijingTimeParts(Date.now()).dateStr;
    let dailyCounts = {};
    let logs = [];
    try {
      dailyCounts = JSON.parse(localStorage.getItem(LOCAL_COUNTS_KEY) || '{}');
      logs = JSON.parse(localStorage.getItem(LOCAL_LOGS_KEY) || '[]');
    } catch (e) {
      // ignore
    }
    return {
      ok: true,
      mode: 'local',
      todayDate: today,
      todayCount: Number(dailyCounts[today]) || 0,
      dailyCounts,
      logs
    };
  }

  /**
   * 管理员拉取统计数据（优先云端，未配置则读本机）
   */
  async function fetchAnalyticsStats({ analyticsUrl = '', analyticsKey = '' } = {}) {
    const cleanUrl = String(analyticsUrl || '').trim().replace(/\/+$/, '');
    const cleanKey = String(analyticsKey || '').trim();

    if (cleanUrl && cleanKey) {
      const res = await fetch(`${cleanUrl}/api/stats`, {
        headers: {
          Authorization: `Bearer ${cleanKey}`
        },
        cache: 'no-store'
      });
      if (!res.ok) {
        const errBody = await res.json().catch(() => ({}));
        throw new Error(errBody.error || `云端统计接口返回 ${res.status}`);
      }
      const data = await res.json();
      return Object.assign({ mode: 'cloud' }, data);
    }

    return readLocalStats();
  }

  /**
   * 生成演示热力图与访问明细（仅用于管理员预览看板样式，不影响真实存储）
   */
  function buildDemoPreviewStats() {
    const nowMs = Date.now();
    const todayParts = getBeijingTimeParts(nowMs);
    const dailyCounts = {};
    const logs = [];
    const sampleIps = [
      { ip: '115.236.92.18', name: '宁波顺达物流', loc: '浙江 / 宁波' },
      { ip: '122.224.165.41', name: '杭州华通油运', loc: '浙江 / 杭州' },
      { ip: '180.109.74.203', name: '太仓盛达石化', loc: '江苏 / 苏州' },
      { ip: '125.118.42.95', name: '台州海运车队', loc: '浙江 / 台州' },
      { ip: '223.104.247.11', name: '总调度管理员', loc: '浙江 / 杭州' }
    ];

    // 生成过去 160 天的演示分布
    for (let offset = 160; offset >= 0; offset -= 1) {
      const ts = nowMs - offset * 86400 * 1000;
      const parts = getBeijingTimeParts(ts);
      const seed = (offset * 37 + 13) % 19;
      let cnt = 0;
      if (offset === 0) cnt = 14;
      else if (seed < 3) cnt = 0;
      else if (seed < 8) cnt = seed;
      else if (seed < 14) cnt = seed + 2;
      else cnt = seed + 6;

      if (cnt > 0) dailyCounts[parts.dateStr] = cnt;

      // 最近 14 天生成对应明细记录（带 10 分钟以上间隔的真实感时间戳）
      if (offset <= 14 && cnt > 0) {
        const cap = Math.min(cnt, 14);
        for (let k = 0; k < cap; k += 1) {
          const item = sampleIps[(k + offset) % sampleIps.length];
          const hour = 7 + Math.floor((k * 11) / Math.max(1, cap));
          const min = (k * 17 + offset * 7) % 60;
          const sec = (k * 23 + offset * 11) % 60;
          const pad = (n) => String(n).padStart(2, '0');
          const timeStr = `${parts.dateStr} ${pad(hour)}:${pad(min)}:${pad(sec)}`;
          logs.push({
            id: `demo_${offset}_${k}`,
            ts: ts - k * 900000,
            date: parts.dateStr,
            time: timeStr,
            ip: item.ip,
            clientName: item.name,
            role: item.name.includes('管理员') ? 'admin' : 'customer',
            page: 'index',
            location: item.loc
          });
        }
      }
    }

    logs.sort((a, b) => String(b.time).localeCompare(String(a.time)));

    return {
      ok: true,
      mode: 'demo',
      todayDate: todayParts.dateStr,
      todayCount: dailyCounts[todayParts.dateStr] || 0,
      dailyCounts,
      logs
    };
  }

  return {
    SESSION_WINDOW_MS,
    recordPageVisit,
    fetchAnalyticsStats,
    buildDemoPreviewStats
  };
})();
