/**
 * 油库 24 小时（每半小时一档，共 48 档）提货排班查询系统 - 公共配置、时段聚合与东八区时间工具
 */
window.OilCommon = (function () {
  const SLOT_COUNT = 48;

  const DEPOTS = [
    { id: 'ningbo', name: '宁波海能库', short: '甬' },
    { id: 'taicang', name: '太仓阳鸿库', short: '太' },
    { id: 'hangzhou', name: '杭州梁运库', short: '杭' },
    { id: 'taizhou', name: '台州远洲库', short: '台' }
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
    const slot = d.getHours() * 2 + (d.getMinutes() >= 30 ? 1 : 0);
    return {
      dateObj: d,
      dateStr: `${y}-${m}-${day}`,
      mdStr: `${Number(m)}月${Number(day)}日`,
      weekday: WEEKDAYS[d.getDay()],
      timeStr: `${hh}:${mm}`,
      fullStr: `${y}-${m}-${day} ${hh}:${mm}:${ss}`,
      hour: d.getHours(),
      minute: d.getMinutes(),
      second: d.getSeconds(),
      slot
    };
  }

  function formatDateCn(dateStr) {
    if (!dateStr) return '';
    const parts = dateStr.split('-').map(Number);
    if (parts.length !== 3) return dateStr;
    const d = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2]));
    return `${parts[1]}月${parts[2]}日 ${WEEKDAYS[d.getUTCDay()]}`;
  }

  function formatSlotStart(slotIdx) {
    const h = Math.floor(slotIdx / 2);
    const m = (slotIdx % 2) * 30;
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
  }

  function formatSlotRange(startSlot, endSlot) {
    return `${formatSlotStart(startSlot)}-${formatSlotStart(endSlot)}`;
  }

  function formatHourRange(start, end) {
    return `${String(start).padStart(2, '0')}:00-${String(end).padStart(2, '0')}:00`;
  }

  function formatDurationFromSlots(slotCount) {
    const halfHours = Number(slotCount) || 0;
    if (halfHours % 2 === 0) return `${halfHours / 2}h`;
    return `${(halfHours / 2).toFixed(1)}h`;
  }

  function getDepotVisibilityMap(dataObj) {
    const raw = (dataObj && dataObj.depotVisibility) || {};
    const result = {};
    DEPOTS.forEach((d) => {
      result[d.id] = raw[d.id] !== false;
    });
    return result;
  }

  function resolveDepotName(depotId, rawName) {
    const clean = String(rawName || '').trim();
    if (depotId === 'taizhou' && (!clean || clean === '台州库')) {
      return '台州远洲库';
    }
    if (clean) return clean;
    const found = DEPOTS.find((d) => d.id === depotId);
    return found ? found.name : depotId;
  }

  function getVisibleDepots(dataObj) {
    const vis = getDepotVisibilityMap(dataObj);
    return DEPOTS.filter((d) => vis[d.id] !== false);
  }

  /**
   * 规范化某油品的 48 个半小时状态数组（自动向后兼容旧版 24 小时数组）
   */
  function normalizeSlots(fuelObj) {
    const raw = fuelObj && (Array.isArray(fuelObj.slots) ? fuelObj.slots : fuelObj.hours);
    if (Array.isArray(raw)) {
      if (raw.length === SLOT_COUNT) {
        return raw.map((s) => (HOUR_STATUS[s] ? s : 'off'));
      }
      if (raw.length === 24) {
        const expanded = [];
        for (let h = 0; h < 24; h += 1) {
          const st = HOUR_STATUS[raw[h]] ? raw[h] : 'off';
          expanded.push(st, st);
        }
        return expanded;
      }
    }
    const fallbackStatus =
      fuelObj && fuelObj.status === 'paused'
        ? 'stopped'
        : fuelObj && fuelObj.status === 'limited'
          ? 'warning'
          : 'normal';
    const arr = new Array(SLOT_COUNT).fill('off');
    for (let s = 12; s < 36; s += 1) arr[s] = fallbackStatus;
    return arr;
  }

  /**
   * 把 48 个半小时状态按连续时段聚合，例如：
   * { normal: ['05:00-06:30', '10:00-24:00'], warning: ['06:30-10:00'], ... }
   */
  function summarizeSlotsByStatus(slots) {
    const arr = normalizeSlots({ slots });
    const ranges = { normal: [], warning: [], stopped: [], off: [] };

    let curStatus = arr[0];
    let segStart = 0;
    for (let i = 1; i <= SLOT_COUNT; i += 1) {
      const nextStatus = i < SLOT_COUNT ? arr[i] : null;
      if (nextStatus !== curStatus) {
        ranges[curStatus].push(formatSlotRange(segStart, i));
        curStatus = nextStatus;
        segStart = i;
      }
    }

    const dispatchable = [];
    let inDisp = false;
    let dispStart = 0;
    for (let i = 0; i <= SLOT_COUNT; i += 1) {
      const ok = i < SLOT_COUNT && (arr[i] === 'normal' || arr[i] === 'warning');
      if (ok && !inDisp) {
        inDisp = true;
        dispStart = i;
      } else if (!ok && inDisp) {
        inDisp = false;
        dispatchable.push(formatSlotRange(dispStart, i));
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

  function createDefaultSlots(depotId) {
    const arr = new Array(SLOT_COUNT).fill('off');
    if (depotId === 'taicang') {
      return new Array(SLOT_COUNT).fill('normal');
    }
    if (depotId === 'ningbo') {
      for (let s = 10; s < SLOT_COUNT; s += 1) arr[s] = 'normal';
      return arr;
    }
    // 杭州梁运库、台州远洲库默认 06:00-17:00
    for (let s = 12; s < 34; s += 1) arr[s] = 'normal';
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
          slots: createDefaultSlots(depot.id),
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

  function buildShareText(dayData, dateStr, titlePrefix, visibilityMap) {
    if (!dayData) return '';
    const vis = visibilityMap || {};
    const depotsToShow = DEPOTS.filter((d) => vis[d.id] !== false);
    const lines = [
      `【${titlePrefix || '油库提货排班通知'} · ${formatDateCn(dateStr)}】`
    ];
    if (dayData.announcement) {
      lines.push(`调度提示：${dayData.announcement}`);
    }
    depotsToShow.forEach((depot) => {
      const dInfo = (dayData.depots && dayData.depots[depot.id]) || { name: depot.name, fuels: {} };
      lines.push(`\n■ ${resolveDepotName(depot.id, dInfo.name)}`);
      FUELS.forEach((fuel) => {
        const fObj = (dInfo.fuels && dInfo.fuels[fuel.id]) || {};
        const slots = normalizeSlots(fObj);
        const sum = summarizeSlotsByStatus(slots);
        const segs = [];
        if (sum.ranges.normal.length) segs.push(`正常 ${sum.ranges.normal.join('、')}`);
        if (sum.ranges.warning.length) segs.push(`库存预警 ${sum.ranges.warning.join('、')}`);
        if (sum.ranges.stopped.length) segs.push(`卸船停发 ${sum.ranges.stopped.join('、')}`);
        if (!segs.length) segs.push('全天非作业');
        const noteSuffix = fObj.note ? `（${fObj.note}）` : '';
        lines.push(`  · ${fuel.name}：${segs.join('；')}${noteSuffix}`);
      });
    });
    lines.push('\n请凭专属账号登录查询页核对每半小时最新发货状态。');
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
    SLOT_COUNT,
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
    formatSlotStart,
    formatSlotRange,
    formatHourRange,
    formatDurationFromSlots,
    getDepotVisibilityMap,
    resolveDepotName,
    getVisibleDepots,
    normalizeSlots,
    normalizeHours: normalizeSlots,
    summarizeSlotsByStatus,
    summarizeHoursByStatus: summarizeSlotsByStatus,
    createEmptyDaySchedule,
    buildShareText,
    showToast,
    escapeHtml,
    fetchEncryptedBundle
  };
})();
