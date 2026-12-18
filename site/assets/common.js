/**
 * 油库 24 小时提货排班查询系统 - 公共配置、时段聚合与东八区时间工具
 */
window.OilCommon = (function () {
  const DEPOTS = [
    { id: 'ningbo', name: '宁波海能库', short: '甬' },
    { id: 'taicang', name: '太仓阳鸿库', short: '太' },
    { id: 'hangzhou', name: '杭州梁运库', short: '杭' }
  ];

  const FUELS = [
    { id: 'diesel', name: '柴油', badgeClass: 'fuel-diesel' },
    { id: 'gas92', name: '92#汽油', badgeClass: 'fuel-92' },
    { id: 'gas95', name: '95#汽油', badgeClass: 'fuel-95' }
  ];

  // 与《工作簿2.xlsx》图例完全一致的 4 种状态
  const HOUR_STATUS = {
    normal: {
      key: 'normal',
      label: '正常发货',
      short: '正常',
      color: '#52c41a',
      excelHex: '#92D050',
      badgeClass: 'badge-normal',
      cellClass: 'slot-normal'
    },
    warning: {
      key: 'warning',
      label: '可发库存预警',
      short: '预警',
      color: '#fadb14',
      excelHex: '#FFFF00',
      badgeClass: 'badge-warning',
      cellClass: 'slot-warning'
    },
    stopped: {
      key: 'stopped',
      label: '卸船停发',
      short: '停发',
      color: '#ef4444',
      excelHex: '#FF0000',
      badgeClass: 'badge-stopped',
      cellClass: 'slot-stopped'
    },
    off: {
      key: 'off',
      label: '非作业时间',
      short: '非作业',
      color: '#cbd5e1',
      excelHex: '#BFBFBF',
      badgeClass: 'badge-off',
      cellClass: 'slot-off'
    }
  };

  const STATUS_ORDER = ['normal', 'warning', 'stopped', 'off'];

  const WEEKDAYS = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
  const LOCAL_BUNDLE_KEY = 'oil_schedule_local_enc_bundle_v3';
  const LOCAL_SOURCE_KEY = 'oil_schedule_local_source_v3';
  const LOCAL_CLIENTS_KEY = 'oil_schedule_local_clients_v3';
  const LOCAL_GATEWAY_KEY = 'oil_schedule_local_gateway_v3';
  const LOCAL_DRAFTS_KEY = 'oil_schedule_local_drafts_v3';
  const CLIENT_SESSION_KEY = 'oil_schedule_client_auth_v3';
  const ADMIN_BRIDGE_KEY = 'oil_schedule_admin_session_v3';

  function getBeijingNow(offsetDays) {
    const now = new Date();
    const utcMs = now.getTime() + now.getTimezoneOffset() * 60000;
    const bjMs = utcMs + 8 * 3600000 + (offsetDays || 0) * 86400000;
    const d = new Date(bjMs);
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    const hh = String(d.getHours()).padStart(2, '0');
    const mm = String(d.getMinutes()).padStart(2, '0');
    const ss = String(d.getSeconds()).padStart(2, '0');
    return {
      dateObj: d,
      dateStr: `${y}-${m}-${day}`,
      mdStr: `${Number(m)}月${Number(day)}日`,
      weekday: WEEKDAYS[d.getDay()],
      timeStr: `${hh}:${mm}`,
      fullStr: `${y}-${m}-${day} ${hh}:${mm}:${ss}`,
      hour: d.getHours(),
      minute: d.getMinutes(),
      second: d.getSeconds()
    };
  }

  function formatDateCn(dateStr) {
    if (!dateStr) return '';
    const parts = dateStr.split('-').map(Number);
    if (parts.length !== 3) return dateStr;
    const d = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2]));
    return `${parts[1]}月${parts[2]}日 ${WEEKDAYS[d.getUTCDay()]}`;
  }

  function formatHourRange(start, end) {
    return `${String(start).padStart(2, '0')}:00-${String(end).padStart(2, '0')}:00`;
  }

  /**
   * 规范化某油品的 24 小时状态数组（同时兼容旧数据结构）
   */
  function normalizeHours(fuelObj) {
    if (fuelObj && Array.isArray(fuelObj.hours) && fuelObj.hours.length === 24) {
      return fuelObj.hours.map((s) => (HOUR_STATUS[s] ? s : 'off'));
    }
    // 兼容旧版简单状态结构
    const fallbackStatus =
      fuelObj && fuelObj.status === 'paused'
        ? 'stopped'
        : fuelObj && fuelObj.status === 'limited'
          ? 'warning'
          : 'normal';
    const arr = new Array(24).fill('off');
    for (let h = 6; h < 18; h += 1) arr[h] = fallbackStatus;
    return arr;
  }

  /**
   * 把 24 小时数组按状态聚合为连续时段，例如：
   * { normal: ['05:00-06:00', '10:00-24:00'], warning: ['06:00-10:00'], stopped: [], off: ['00:00-05:00'] }
   */
  function summarizeHoursByStatus(hours) {
    const arr = normalizeHours({ hours });
    const ranges = { normal: [], warning: [], stopped: [], off: [] };

    let curStatus = arr[0];
    let segStart = 0;
    for (let h = 1; h <= 24; h += 1) {
      const nextStatus = h < 24 ? arr[h] : null;
      if (nextStatus !== curStatus) {
        ranges[curStatus].push(formatHourRange(segStart, h));
        curStatus = nextStatus;
        segStart = h;
      }
    }

    // 合并所有“可发货时段”（正常发货 + 可发库存预警）
    const dispatchable = [];
    let inDisp = false;
    let dispStart = 0;
    for (let h = 0; h <= 24; h += 1) {
      const ok = h < 24 && (arr[h] === 'normal' || arr[h] === 'warning');
      if (ok && !inDisp) {
        inDisp = true;
        dispStart = h;
      } else if (!ok && inDisp) {
        inDisp = false;
        dispatchable.push(formatHourRange(dispStart, h));
      }
    }

    return {
      ranges,
      dispatchableText:
        dispatchable.length === 1 && dispatchable[0] === '00:00-24:00'
          ? '全天 00:00-24:00'
          : dispatchable.length > 0
            ? dispatchable.join('、')
            : '全天不可发油'
    };
  }

  function createDefaultHours(depotId) {
    const arr = new Array(24).fill('off');
    if (depotId === 'taicang') {
      return new Array(24).fill('normal');
    }
    if (depotId === 'ningbo') {
      for (let h = 5; h < 24; h += 1) arr[h] = 'normal';
      return arr;
    }
    for (let h = 6; h < 17; h += 1) arr[h] = 'normal';
    return arr;
  }

  function createEmptyDaySchedule(dateStr) {
    const depots = {};
    DEPOTS.forEach((depot) => {
      depots[depot.id] = {
        name: depot.name,
        fuels: {}
      };
      FUELS.forEach((fuel) => {
        depots[depot.id].fuels[fuel.id] = {
          hours: createDefaultHours(depot.id),
          note: ''
        };
      });
    });

    return {
      date: dateStr,
      publishedAt: '',
      announcement: '',
      depots
    };
  }

  function buildShareText(dayData, dateStr, titlePrefix) {
    if (!dayData) return '';
    const lines = [
      `【${titlePrefix || '油库24小时提货排班'} · ${formatDateCn(dateStr)}】`
    ];
    if (dayData.announcement) {
      lines.push(`调度提示：${dayData.announcement}`);
    }
    DEPOTS.forEach((depot) => {
      const dInfo = (dayData.depots && dayData.depots[depot.id]) || { name: depot.name, fuels: {} };
      lines.push(`\n■ ${dInfo.name || depot.name}`);
      FUELS.forEach((fuel) => {
        const fObj = (dInfo.fuels && dInfo.fuels[fuel.id]) || {};
        const hours = normalizeHours(fObj);
        const sum = summarizeHoursByStatus(hours);
        const segs = [];
        if (sum.ranges.normal.length) segs.push(`正常 ${sum.ranges.normal.join('、')}`);
        if (sum.ranges.warning.length) segs.push(`库存预警 ${sum.ranges.warning.join('、')}`);
        if (sum.ranges.stopped.length) segs.push(`卸船停发 ${sum.ranges.stopped.join('、')}`);
        if (!segs.length) segs.push('全天非作业');
        const noteSuffix = fObj.note ? `（${fObj.note}）` : '';
        lines.push(`  · ${fuel.name}：${segs.join('；')}${noteSuffix}`);
      });
    });
    lines.push('\n请凭专属账号登录查询页核对逐小时最新发货状态。');
    return lines.join('\n');
  }

  function showToast(msg) {
    let el = document.getElementById('globalToast');
    if (!el) {
      el = document.createElement('div');
      el.id = 'globalToast';
      el.className = 'toast';
      document.body.appendChild(el);
    }
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(el._timer);
    el._timer = setTimeout(() => {
      el.classList.remove('show');
    }, 2600);
  }

  function escapeHtml(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  async function fetchEncryptedBundle() {
    try {
      const localRaw = localStorage.getItem(LOCAL_BUNDLE_KEY);
      if (localRaw) {
        const localObj = JSON.parse(localRaw);
        if (localObj && localObj.payload && Array.isArray(localObj.keys)) {
          localObj._isLocalPreview = true;
          return localObj;
        }
      }
    } catch (e) {
      // ignore
    }

    if (window.location.protocol !== 'file:') {
      const res = await fetch(`./data/published.enc.json?t=${Date.now()}`, {
        cache: 'no-store'
      });
      if (res.ok) {
        return res.json();
      }
    }

    if (window.__FALLBACK_ENC_BUNDLE__) {
      return window.__FALLBACK_ENC_BUNDLE__;
    }

    throw new Error('未能加载加密排班数据包（请通过 preview.bat 启动本地服务或部署到 GitHub Pages）');
  }

  return {
    DEPOTS,
    FUELS,
    HOUR_STATUS,
    STATUS_ORDER,
    LOCAL_BUNDLE_KEY,
    LOCAL_SOURCE_KEY,
    LOCAL_CLIENTS_KEY,
    LOCAL_GATEWAY_KEY,
    LOCAL_DRAFTS_KEY,
    CLIENT_SESSION_KEY,
    ADMIN_BRIDGE_KEY,
    getBeijingNow,
    formatDateCn,
    formatHourRange,
    normalizeHours,
    summarizeHoursByStatus,
    createEmptyDaySchedule,
    buildShareText,
    showToast,
    escapeHtml,
    fetchEncryptedBundle
  };
})();
