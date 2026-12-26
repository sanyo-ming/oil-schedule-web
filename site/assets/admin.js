(function () {
  const {
    SLOT_COUNT,
    DEPOTS,
    FUELS,
    HOUR_STATUS,
    LOCAL_BUNDLE_KEY,
    LOCAL_SOURCE_KEY,
    LOCAL_CLIENTS_KEY,
    LOCAL_GATEWAY_KEY,
    LOCAL_DRAFTS_KEY,
    ADMIN_BRIDGE_KEY,
    getBeijingNow,
    formatDateCn,
    formatSlotRange,
    getDepotVisibilityMap,
    resolveDepotName,
    normalizeSlots,
    createEmptyDaySchedule,
    buildShareText,
    showToast,
    escapeHtml
  } = window.OilCommon;

  const {
    encryptWithPassword,
    decryptWithPassword,
    encryptPublishedBundle
  } = window.OilCrypto;

  const { parseExcelArrayBuffer } = window.OilXlsxReader;
  const { parseNoticeDocument } = window.OilDocReader;
  const { fetchAnalyticsStats, buildDemoPreviewStats } = window.OilAnalytics;

  const CONN_STORAGE_KEY = 'oil_schedule_gh_conn_v3';

  const DEFAULT_DEMO_CLIENTS = [
    {
      id: 'a_super_1',
      displayName: '总调度管理员',
      username: 'admin',
      password: 'Admin@2026',
      role: 'admin',
      remark: '默认管理员账号（登录后自动进入管理后台，无需 GitHub）',
      enabled: true
    },
    {
      id: 'c_demo_1',
      displayName: '宁波顺达物流',
      username: 'kehu1',
      password: '123456',
      role: 'customer',
      remark: '只读客户1（可在管理台修改密码或停用）',
      enabled: true
    },
    {
      id: 'c_demo_2',
      displayName: '杭州华通油运',
      username: 'kehu2',
      password: '123456',
      role: 'customer',
      remark: '只读客户2（可用来测试单独踢出）',
      enabled: true
    }
  ];

  // 与真实《工作簿2.xlsx》完全一致的示例数据
  function buildDefaultDemoSource() {
    const today = getBeijingNow(0).dateStr;
    const tomorrow = getBeijingNow(1).dateStr;
    const makeDayFromPattern = (dateStr, publishedAt, announcement, patterns) => {
      const decode24To48 = (str) => {
        const out = [];
        str.split('').forEach((ch) => {
          const st = { N: 'normal', W: 'warning', S: 'stopped', O: 'off' }[ch] || 'off';
          out.push(st, st);
        });
        return out;
      };
      return {
        date: dateStr,
        publishedAt,
        announcement,
        depots: {
          ningbo: {
            name: '宁波海能库',
            fuels: {
              diesel: { slots: decode24To48(patterns.nb_d), note: '' },
              gas92: { slots: decode24To48(patterns.nb_92), note: '' },
              gas95: { slots: decode24To48(patterns.nb_95), note: '' }
            }
          },
          taicang: {
            name: '太仓阳鸿库',
            fuels: {
              diesel: { slots: decode24To48(patterns.tc_d), note: '' },
              gas92: { slots: decode24To48(patterns.tc_92), note: '' },
              gas95: { slots: decode24To48(patterns.tc_95), note: '' }
            }
          },
          hangzhou: {
            name: '杭州梁运库',
            fuels: {
              diesel: { slots: decode24To48(patterns.hz_d), note: '' },
              gas92: { slots: decode24To48(patterns.hz_92), note: '' },
              gas95: { slots: decode24To48(patterns.hz_95), note: '' }
            }
          },
          taizhou: {
            name: '台州远洲库',
            fuels: {
              diesel: { slots: decode24To48(patterns.tz_d || 'OOOOOONNNNNNNNNNNOOOOOOO'), note: '' },
              gas92: { slots: decode24To48(patterns.tz_92 || 'OOOOOONNNNNNNNNNNOOOOOOO'), note: '' },
              gas95: { slots: decode24To48(patterns.tz_95 || 'OOOOOONNNNNNNNNNNOOOOOOO'), note: '' }
            }
          }
        }
      };
    };

    return {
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
            '各位合作客户：\n1. 请所有提货车辆提前30分钟完成进库预约报备，凭有效提货单按作业时段有序入场。\n2. 如遇当日油库临时卸船停发或库存预警，本页面将第一时间更新当日时段并在下方发布最新调度通知。',
          sourceFile: '',
          pinned: true,
          publishedAt: `${today} 08:30:00`
        }
      ],
      schedules: {
        [today]: makeDayFromPattern(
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
        [tomorrow]: makeDayFromPattern(
          tomorrow,
          `${today} 15:00:00`,
          '已按《工作簿2.xlsx》导入次日 24 小时发货计划，太仓阳鸿库柴油 10:00 起卸船停发。',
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
  }

  const state = {
    sourceData: null,
    clients: [],
    currentDate: getBeijingNow(1).dateStr,
    editingSchedule: null,
    activeBrush: 'normal',
    isPainting: false,
    editingNoticeId: '',
    noticeSourceFile: '',
    analyticsData: null,
    analyticsDemoMode: false,
    analyticsSelectedDate: '', // '' = 全部日期，否则为 'YYYY-MM-DD'
    analyticsSearch: ''
  };

  // ==================== UTF-8 Base64 工具 ====================
  function utf8ToBase64(str) {
    const bytes = new TextEncoder().encode(str);
    let binary = '';
    bytes.forEach((b) => {
      binary += String.fromCharCode(b);
    });
    return btoa(binary);
  }

  function base64ToUtf8(b64) {
    const clean = String(b64 || '').replace(/\s/g, '');
    const binary = atob(clean);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }
    return new TextDecoder().decode(bytes);
  }

  // ==================== 连接配置 ====================
  function getConn() {
    return {
      repo: document.getElementById('ghRepo').value.trim(),
      branch: document.getElementById('ghBranch').value.trim() || 'main',
      token: document.getElementById('ghToken').value.trim(),
      masterKey: document.getElementById('masterKey').value.trim(),
      analyticsUrl: (document.getElementById('analyticsUrl') && document.getElementById('analyticsUrl').value.trim()) || '',
      analyticsKey: (document.getElementById('analyticsKey') && document.getElementById('analyticsKey').value.trim()) || ''
    };
  }

  function hasGitHubConn() {
    const c = getConn();
    return Boolean(c.repo && c.repo.includes('/') && c.token);
  }

  function loadConnFromStorage() {
    // 1. 优先从统一登录页解密出的管理员会话中自动加载（同事免填 Token）
    let fromBridge = false;
    try {
      const bridgeRaw = sessionStorage.getItem(ADMIN_BRIDGE_KEY);
      if (bridgeRaw) {
        const bridge = JSON.parse(bridgeRaw);
        document.getElementById('adminOperatorName').textContent = bridge.displayName || bridge.username || '管理员';
        if (bridge.adminSecrets) {
          const s = bridge.adminSecrets;
          if (s.repo) document.getElementById('ghRepo').value = s.repo;
          if (s.branch) document.getElementById('ghBranch').value = s.branch;
          if (s.token) document.getElementById('ghToken').value = s.token;
          if (s.masterKey) document.getElementById('masterKey').value = s.masterKey;
          if (s.analyticsUrl && document.getElementById('analyticsUrl')) document.getElementById('analyticsUrl').value = s.analyticsUrl;
          if (s.analyticsKey && document.getElementById('analyticsKey')) document.getElementById('analyticsKey').value = s.analyticsKey;
          fromBridge = Boolean(s.repo && s.token);
        }
      }
    } catch (e) {
      // ignore
    }

    // 2. 若会话里没有云端配置（如首次初始化阶段），回退读取本机缓存
    if (!fromBridge) {
      try {
        const raw = localStorage.getItem(CONN_STORAGE_KEY);
        if (raw) {
          const c = JSON.parse(raw);
          if (c.repo && !document.getElementById('ghRepo').value) document.getElementById('ghRepo').value = c.repo;
          if (c.branch) document.getElementById('ghBranch').value = c.branch;
          if (c.token && !document.getElementById('ghToken').value) document.getElementById('ghToken').value = c.token;
          if (c.masterKey) document.getElementById('masterKey').value = c.masterKey;
          if (c.analyticsUrl && document.getElementById('analyticsUrl') && !document.getElementById('analyticsUrl').value) {
            document.getElementById('analyticsUrl').value = c.analyticsUrl;
          }
          if (c.analyticsKey && document.getElementById('analyticsKey') && !document.getElementById('analyticsKey').value) {
            document.getElementById('analyticsKey').value = c.analyticsKey;
          }
        }
      } catch (e) {
        // ignore
      }
    }
    updateConnBadge();
  }

  function updateConnBadge() {
    const badge = document.getElementById('connBadge');
    if (hasGitHubConn()) {
      badge.textContent = '已自动连接云端发布通道';
      badge.className = 'status-badge badge-normal';
    } else {
      badge.textContent = '本地演练模式（尚未绑定云端仓库）';
      badge.className = 'status-badge badge-limited';
    }
  }

  // ==================== GitHub Contents API ====================
  async function ghGetFile(path) {
    const { repo, branch, token } = getConn();
    const url = `https://api.github.com/repos/${repo}/contents/${path}?ref=${encodeURIComponent(branch)}&_t=${Date.now()}`;
    const res = await fetch(url, {
      cache: 'no-store',
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'application/vnd.github+json'
      }
    });
    if (res.status === 404) return null;
    if (!res.ok) {
      const errBody = await res.json().catch(() => ({}));
      throw new Error(errBody.message || `读取失败 (${res.status})`);
    }
    const json = await res.json();
    return {
      sha: json.sha,
      content: base64ToUtf8(json.content)
    };
  }

  async function ghPutFile(path, contentStr, commitMessage, maxRetries = 2) {
    const { repo, branch, token } = getConn();
    const url = `https://api.github.com/repos/${repo}/contents/${path}`;

    for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
      const existing = await ghGetFile(path);
      const body = {
        message: commitMessage,
        content: utf8ToBase64(contentStr),
        branch
      };
      if (existing && existing.sha) {
        body.sha = existing.sha;
      }

      const res = await fetch(url, {
        method: 'PUT',
        cache: 'no-store',
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: 'application/vnd.github+json',
          'Content-Type': 'application/json'
        },
        body: JSON.stringify(body)
      });

      if (res.ok) {
        return res.json();
      }

      const errBody = await res.json().catch(() => ({}));
      if (res.status === 409 && attempt < maxRetries) {
        await new Promise((r) => setTimeout(r, 400 * (attempt + 1)));
        continue;
      }
      throw new Error(errBody.message || `写入失败 (${res.status})`);
    }
  }

  function setBusy(isBusy) {
    ['btnSaveDraft', 'btnPublishNow', 'btnLoadCloud', 'btnSyncClients', 'btnPublishNotice', 'btnSaveDepotVis'].forEach((id) => {
      const el = document.getElementById(id);
      if (el) el.disabled = isBusy;
    });
  }

  function renderDepotVisibilityGrid() {
    const grid = document.getElementById('depotVisibilityGrid');
    if (!grid) return;
    const vis = getDepotVisibilityMap(state.sourceData);
    grid.innerHTML = DEPOTS.map((d) => {
      const isOn = vis[d.id] !== false;
      const customName = resolveDepotName(
        d.id,
        state.editingSchedule &&
          state.editingSchedule.depots &&
          state.editingSchedule.depots[d.id] &&
          state.editingSchedule.depots[d.id].name
      );
      return `
        <button
          type="button"
          class="depot-vis-card ${isOn ? 'is-on' : 'is-off'}"
          data-toggle-depot-vis="${escapeHtml(d.id)}"
        >
          <div class="depot-vis-left">
            <span class="depot-icon" style="width:26px;height:26px;font-size:12px;border-radius:8px;${isOn ? '' : 'background:#94a3b8;'}">${escapeHtml(d.short)}</span>
            <span class="depot-vis-name">${escapeHtml(customName)}</span>
          </div>
          <span class="depot-vis-state">${isOn ? '展示中' : '已隐藏'}</span>
        </button>
      `;
    }).join('');
  }

  // ==================== 本地 / 云端数据加载 ====================
  function loadLocalDemoState() {
    try {
      const srcRaw = localStorage.getItem(LOCAL_SOURCE_KEY);
      state.sourceData = srcRaw ? JSON.parse(srcRaw) : buildDefaultDemoSource();
    } catch (e) {
      state.sourceData = buildDefaultDemoSource();
    }

    try {
      const cliRaw = localStorage.getItem(LOCAL_CLIENTS_KEY);
      state.clients = cliRaw ? JSON.parse(cliRaw) : JSON.parse(JSON.stringify(DEFAULT_DEMO_CLIENTS));
    } catch (e) {
      state.clients = JSON.parse(JSON.stringify(DEFAULT_DEMO_CLIENTS));
    }

    renderClientList();
    renderAdminNotices();
    renderDepotVisibilityGrid();
  }

  async function loadCloudState() {
    const { masterKey } = getConn();
    if (!hasGitHubConn()) {
      showToast('请先填写 GitHub 仓库与 Token，再点同步云端');
      return;
    }
    if (!masterKey) {
      showToast('请填写系统主加密密钥');
      return;
    }

    setBusy(true);
    try {
      const [srcFile, cliFile] = await Promise.all([
        ghGetFile('vault/published-source.enc.json'),
        ghGetFile('vault/clients.enc.json')
      ]);

      if (srcFile) {
        state.sourceData = await decryptWithPassword(JSON.parse(srcFile.content), masterKey);
      } else {
        state.sourceData = buildDefaultDemoSource();
      }

      if (cliFile) {
        const parsedClients = await decryptWithPassword(JSON.parse(cliFile.content), masterKey);
        const list = Array.isArray(parsedClients.accounts)
          ? parsedClients.accounts
          : Array.isArray(parsedClients.clients)
            ? parsedClients.clients
            : [];
        state.clients = list.map((c) => Object.assign({ role: 'customer' }, c));
        if (parsedClients.adminGateway) {
          const gw = parsedClients.adminGateway;
          if (gw.analyticsUrl && document.getElementById('analyticsUrl') && !document.getElementById('analyticsUrl').value) {
            document.getElementById('analyticsUrl').value = gw.analyticsUrl;
          }
          if (gw.analyticsKey && document.getElementById('analyticsKey') && !document.getElementById('analyticsKey').value) {
            document.getElementById('analyticsKey').value = gw.analyticsKey;
          }
        }
      } else {
        state.clients = JSON.parse(JSON.stringify(DEFAULT_DEMO_CLIENTS));
      }

      renderClientList();
      renderAdminNotices();
      renderDepotVisibilityGrid();
      await loadScheduleForDate(state.currentDate);
      showToast(`已成功解密同步云端数据（当前 ${state.clients.length} 个客户账号）`);
    } catch (err) {
      alert(`同步云端失败：${err.message}\n\n请检查仓库名、Token 权限，以及主加密密钥是否正确。`);
    } finally {
      setBusy(false);
    }
  }

  // ==================== 48 档半小时交互涂色表渲染 ====================
  function normalizeScheduleObj(raw, dateStr) {
    const base = createEmptyDaySchedule(dateStr);
    if (!raw) return base;
    base.publishedAt = raw.publishedAt || '';
    base.announcement = raw.announcement || '';
    DEPOTS.forEach((d) => {
      const srcDepot = raw.depots && raw.depots[d.id];
      if (!srcDepot) return;
      base.depots[d.id].name = resolveDepotName(d.id, srcDepot.name);
      FUELS.forEach((f) => {
        const srcFuel = srcDepot.fuels && srcDepot.fuels[f.id];
        base.depots[d.id].fuels[f.id] = {
          slots: normalizeSlots(srcFuel),
          note: (srcFuel && srcFuel.note) || ''
        };
      });
    });
    return base;
  }

  function renderEditor(schedule) {
    state.editingSchedule = normalizeScheduleObj(schedule, state.currentDate);
    document.getElementById('editAnnouncement').value = state.editingSchedule.announcement || '';
    const vis = getDepotVisibilityMap(state.sourceData);

    const topHeaders = DEPOTS.map((d) => {
      const name = state.editingSchedule.depots[d.id].name || d.name;
      const hidden = vis[d.id] === false;
      return `<th class="th-depot ${hidden ? 'th-depot-hidden' : ''}" colspan="3">${escapeHtml(name)}${hidden ? '（已隐藏）' : ''}</th>`;
    }).join('');

    const subHeaders = DEPOTS.map((d) =>
      FUELS.map(
        (f) =>
          `<th title="点击整列填充当前画笔（48档）" class="col-fill-header" data-depot="${d.id}" data-fuel="${f.id}" style="cursor:pointer;">${escapeHtml(f.name)}</th>`
      ).join('')
    ).join('');

    const rowsHtml = [];
    for (let s = 0; s < SLOT_COUNT; s += 1) {
      const cells = DEPOTS.map((d) =>
        FUELS.map((f) => {
          const stKey = state.editingSchedule.depots[d.id].fuels[f.id].slots[s] || 'off';
          const stMeta = HOUR_STATUS[stKey] || HOUR_STATUS.off;
          return `<td class="matrix-cell editable ${stMeta.cellClass}" data-depot="${d.id}" data-fuel="${f.id}" data-slot="${s}">${escapeHtml(stMeta.short)}</td>`;
        }).join('')
      ).join('');
      rowsHtml.push(`
        <tr>
          <td class="col-hour">${formatSlotRange(s, s + 1)}</td>
          ${cells}
        </tr>
      `);
    }

    document.getElementById('editorContainer').innerHTML = `
      <div style="font-size: 12px; color: #64748b; margin-bottom: 8px;">
        提示：每行为半小时（共 48 档），选好画笔后<strong>点击或按住拖动</strong>即可涂改；点击列头（柴油/92#/95#）可一键整列填充。
      </div>
      <div class="matrix-scroll">
        <table class="matrix-table" id="paintMatrixTable" style="min-width: 860px;">
          <thead>
            <tr>
              <th rowspan="2" class="col-hour">${escapeHtml(state.currentDate.slice(5))}</th>
              ${topHeaders}
            </tr>
            <tr>${subHeaders}</tr>
          </thead>
          <tbody>${rowsHtml.join('')}</tbody>
        </table>
      </div>
    `;
    renderDepotVisibilityGrid();
  }

  function paintCell(td) {
    if (!td || !td.classList.contains('editable')) return;
    const depotId = td.dataset.depot;
    const fuelId = td.dataset.fuel;
    const slot = Number(td.dataset.slot);
    const brush = state.activeBrush;
    const stMeta = HOUR_STATUS[brush] || HOUR_STATUS.off;

    state.editingSchedule.depots[depotId].fuels[fuelId].slots[slot] = brush;
    td.className = `matrix-cell editable ${stMeta.cellClass}`;
    td.textContent = stMeta.short;
  }

  function collectScheduleFromForm() {
    const cloned = JSON.parse(JSON.stringify(state.editingSchedule || createEmptyDaySchedule(state.currentDate)));
    cloned.date = state.currentDate;
    cloned.announcement = document.getElementById('editAnnouncement').value.trim();
    return cloned;
  }

  function getRelativeDayLabel(dateStr) {
    const todayStr = getBeijingNow(0).dateStr;
    const tomorrowStr = getBeijingNow(1).dateStr;
    const dayAfterStr = getBeijingNow(2).dateStr;
    if (dateStr === todayStr) return '今天';
    if (dateStr === tomorrowStr) return '明天';
    if (dateStr === dayAfterStr) return '后天';
    return dateStr < todayStr ? '历史日期' : '未来日期';
  }

  function updateDateSelectionUI(mode, extraNote) {
    const today = getBeijingNow(0);
    const tomorrow = getBeijingNow(1);
    const dayAfter = getBeijingNow(2);
    const schedules = (state.sourceData && state.sourceData.schedules) || {};
    const curDate = state.currentDate;
    const relLabel = getRelativeDayLabel(curDate);
    const shortCn = formatDateCn(curDate);

    // 1. 更新今天 / 明天 / 后天快捷卡片的高亮与状态徽章
    document.getElementById('adminTodayDateText').textContent = `${today.dateStr} (${today.weekday})`;
    document.getElementById('adminTomorrowDateText').textContent = `${tomorrow.dateStr} (${tomorrow.weekday})`;
    document.getElementById('adminDayAfterDateText').textContent = `${dayAfter.dateStr} (${dayAfter.weekday})`;

    const todayPublished = Boolean(schedules[today.dateStr]);
    const tomorrowPublished = Boolean(schedules[tomorrow.dateStr]);
    const dayAfterPublished = Boolean(schedules[dayAfter.dateStr]);

    const todayBadge = document.getElementById('adminTodayBadge');
    todayBadge.textContent = todayPublished ? '已发布' : '未发布';
    todayBadge.className = `status-badge ${todayPublished ? 'badge-normal' : 'badge-off'}`;

    const tomorrowBadge = document.getElementById('adminTomorrowBadge');
    if (tomorrowPublished) {
      tomorrowBadge.textContent = '已发布';
      tomorrowBadge.className = 'status-badge badge-normal';
    } else if (curDate === tomorrow.dateStr && mode === 'draft') {
      tomorrowBadge.textContent = '草稿待15:00';
      tomorrowBadge.className = 'status-badge badge-warning';
    } else {
      tomorrowBadge.textContent = '未发布·新建';
      tomorrowBadge.className = 'status-badge badge-off';
    }

    const dayAfterBadge = document.getElementById('adminDayAfterBadge');
    if (dayAfterPublished) {
      dayAfterBadge.textContent = '已发布';
      dayAfterBadge.className = 'status-badge badge-normal';
    } else if (curDate === dayAfter.dateStr && mode === 'draft') {
      dayAfterBadge.textContent = '草稿待15:00';
      dayAfterBadge.className = 'status-badge badge-warning';
    } else {
      dayAfterBadge.textContent = '未发布·新建';
      dayAfterBadge.className = 'status-badge badge-off';
    }

    document.getElementById('btnPickToday').classList.toggle('active', curDate === today.dateStr);
    document.getElementById('btnPickTomorrow').classList.toggle('active', curDate === tomorrow.dateStr);
    document.getElementById('btnPickDayAfter').classList.toggle('active', curDate === dayAfter.dateStr);

    // 2. 渲染已发布日期快捷切换胶囊（方便一键切到任意已发布日期实时修改）
    const pubDates = Object.keys(schedules).sort().reverse();
    const chipsEl = document.getElementById('publishedDateChips');
    if (pubDates.length > 0) {
      chipsEl.innerHTML =
        `<span style="font-size:12px; color:#64748b; font-weight:600;">已发布排班（点选读取修改）：</span>` +
        pubDates
          .map((d) => {
            const tag =
              d === today.dateStr ? '今天' : d === tomorrow.dateStr ? '明天' : d === dayAfter.dateStr ? '后天' : '';
            return `<button type="button" class="pub-date-chip ${d === curDate ? 'active' : ''}" data-pick-date="${escapeHtml(d)}">${escapeHtml(d)}${tag ? '·' + tag : ''}</button>`;
          })
          .join('');
    } else {
      chipsEl.innerHTML = '';
    }

    // 3. 更新醒目状态横幅 + 表格正上方目标日期标题
    const banner = document.getElementById('activeDateBanner');
    const titleSpan = document.getElementById('editorTargetDateTitle');
    const modeTagMap = {
      published: '已发布·实时修改',
      draft: '草稿·待15:00发',
      new: '未发布·新建排班'
    };
    titleSpan.textContent = `${curDate} ${relLabel}（${modeTagMap[mode] || ''}）`;

    if (mode === 'published') {
      const pubAt = (schedules[curDate] && schedules[curDate].publishedAt) || '--';
      banner.className = 'admin-date-banner mode-published';
      banner.innerHTML = `<strong>当前操作：修改【已发布】的 ${escapeHtml(curDate)}（${escapeHtml(relLabel)} · ${escapeHtml(shortCn)}）</strong><br/>已自动读取线上原排班（原发布于 ${escapeHtml(pubAt)}），直接涂改或重新导入 Excel 后点下方绿色按钮即可实时更新生效。${extraNote ? '<br/>' + escapeHtml(extraNote) : ''}`;
    } else if (mode === 'draft') {
      banner.className = 'admin-date-banner mode-draft';
      banner.innerHTML = `<strong>当前操作：编辑【待发布草稿】${escapeHtml(curDate)}（${escapeHtml(relLabel)} · ${escapeHtml(shortCn)}）</strong><br/>客户目前看不到此草稿，将于每日 15:00 自动定时发布；也可直接点下方绿色按钮立即提前发布。${extraNote ? '<br/>' + escapeHtml(extraNote) : ''}`;
    } else {
      banner.className = 'admin-date-banner mode-new';
      banner.innerHTML = `<strong>当前操作：【新建排班表】${escapeHtml(curDate)}（${escapeHtml(relLabel)} · ${escapeHtml(shortCn)}）</strong><br/>该日期尚未发布，已为您建立全新状态表（未混入其他天旧数据）。请拖入 Excel 或用下方画笔编制。${extraNote ? '<br/>' + escapeHtml(extraNote) : ''}`;
    }

    // 4. 在两个发布按钮上直接标注具体日期，彻底避免误发
    const shortMd = curDate.slice(5);
    const btnDraft = document.getElementById('btnSaveDraft');
    const btnNow = document.getElementById('btnPublishNow');
    btnDraft.textContent = `加密存为 ${shortMd}（${relLabel}）草稿（等15:00自动发）`;
    btnNow.textContent =
      mode === 'published'
        ? `立即加密更新 ${shortMd}（${relLabel}）线上排班（实时生效）`
        : `立即加密发布 ${shortMd}（${relLabel}）新排班（马上生效）`;
  }

  async function loadScheduleForDate(dateStr) {
    state.currentDate = dateStr;
    document.getElementById('editDate').value = dateStr;
    const banner = document.getElementById('activeDateBanner');
    banner.className = 'admin-date-banner mode-new';
    banner.textContent = `正在加载 ${dateStr} 排班状态...`;

    const { masterKey } = getConn();

    // 1. 优先检查是否已有该日期的待发布草稿
    if (hasGitHubConn() && masterKey) {
      try {
        const draftFile = await ghGetFile(`drafts/${dateStr}.enc.json`);
        if (draftFile) {
          const draftObj = await decryptWithPassword(JSON.parse(draftFile.content), masterKey);
          renderEditor(draftObj);
          updateDateSelectionUI('draft', `来源：云端加密草稿 drafts/${dateStr}.enc.json`);
          return;
        }
      } catch (e) {
        console.warn('读取云端加密草稿失败:', e);
      }
    } else {
      try {
        const localDrafts = JSON.parse(localStorage.getItem(LOCAL_DRAFTS_KEY) || '{}');
        if (localDrafts[dateStr]) {
          renderEditor(localDrafts[dateStr]);
          updateDateSelectionUI('draft', '来源：本机演练草稿');
          return;
        }
      } catch (e) {
        // ignore
      }
    }

    // 2. 若该日期已发布，读取之前已经发布的状态表用于实时修改
    const schedules = (state.sourceData && state.sourceData.schedules) || {};
    if (schedules[dateStr]) {
      renderEditor(JSON.parse(JSON.stringify(schedules[dateStr])));
      updateDateSelectionUI('published');
      return;
    }

    // 3. 若该日期尚未发布（如新建明天排班），建立全新状态表
    renderEditor(createEmptyDaySchedule(dateStr));
    updateDateSelectionUI('new');
  }

  // ==================== Excel 文件导入处理 ====================
  async function handleExcelFile(file) {
    if (!file) return;
    if (!file.name.toLowerCase().endsWith('.xlsx')) {
      showToast('请上传 .xlsx 格式的 Excel 表格');
      return;
    }
    try {
      const ab = await file.arrayBuffer();
      const parsed = await parseExcelArrayBuffer(ab);
      if (parsed.date) {
        state.currentDate = parsed.date;
        document.getElementById('editDate').value = parsed.date;
      }
      // 若导入的 Excel 仅含部分油库（如旧 3 库表未含台州远洲库），保留当前编辑表里未在 Excel 中出现的油库数据
      const matchedSet = new Set((parsed._meta && parsed._meta.matchedDepotIds) || []);
      if (state.editingSchedule && matchedSet.size > 0) {
        DEPOTS.forEach((d) => {
          if (!matchedSet.has(d.id) && state.editingSchedule.depots && state.editingSchedule.depots[d.id]) {
            parsed.depots[d.id] = JSON.parse(JSON.stringify(state.editingSchedule.depots[d.id]));
          }
        });
      }
      renderEditor(parsed);
      const schedules = (state.sourceData && state.sourceData.schedules) || {};
      const nextMode = schedules[state.currentDate] ? 'published' : 'new';
      const dateTip = parsed.date ? `已同步 A1 日期 ${parsed.date}` : '未在 A1 检测到日期，请核对上方所选日期';
      updateDateSelectionUI(
        nextMode,
        `已导入《${file.name}》（${dateTip}，解析 ${parsed._meta.parsedHourRows} 行时段 × ${parsed._meta.columnsMatched} 列，已转为 48 档半小时精度）。核对无误后请点下方按钮保存或发布。`
      );
      showToast(`导入成功！已解析 ${parsed._meta.parsedHourRows} 行时段`);
    } catch (err) {
      alert(`解析 Excel 失败：${err.message}`);
    }
  }

  // ==================== 调度通知（直接输入 / Word / TXT 导入） ====================
  function renderAdminNotices() {
    const list = Array.isArray(state.sourceData && state.sourceData.notices)
      ? state.sourceData.notices
      : [];
    const countEl = document.getElementById('publishedNoticeCount');
    if (countEl) countEl.textContent = String(list.length);

    const container = document.getElementById('adminNoticeList');
    if (!container) return;
    if (list.length === 0) {
      container.innerHTML = `<div style="text-align:center; padding: 18px; color:#94a3b8; font-size:13px;">暂无已发布的调度通知</div>`;
      return;
    }

    container.innerHTML = list
      .map(
        (n) => `
        <div class="admin-notice-row" data-notice-id="${escapeHtml(n.id)}">
          <div class="admin-notice-head">
            <div>
              ${n.pinned ? '<span class="notice-pin-tag">置顶</span>' : ''}
              <strong style="font-size: 14.5px;">${escapeHtml(n.title || '调度通知')}</strong>
              <div style="font-size: 11.5px; color: #64748b; margin-top: 2px;">
                发布于 ${escapeHtml(n.publishedAt || '--')}${n.sourceFile ? ` · 来源：${escapeHtml(n.sourceFile)}` : ''}
              </div>
            </div>
            <div style="display:flex; gap:6px; flex-shrink:0;">
              <button class="btn btn-ghost btn-edit-notice" type="button" style="padding:5px 10px; font-size:12px;">编辑</button>
              <button class="btn btn-ghost btn-pin-notice" type="button" style="padding:5px 10px; font-size:12px;">${n.pinned ? '取消置顶' : '置顶'}</button>
              <button class="btn btn-danger-soft btn-del-notice" type="button" style="padding:5px 10px; font-size:12px;">删除</button>
            </div>
          </div>
          <div class="admin-notice-preview">${escapeHtml(n.content || '')}</div>
        </div>
      `
      )
      .join('');
  }

  function resetNoticeForm() {
    state.editingNoticeId = '';
    state.noticeSourceFile = '';
    document.getElementById('noticeTitleInput').value = '';
    document.getElementById('noticeContentInput').value = '';
    document.getElementById('noticePinnedChk').checked = true;
    document.getElementById('btnPublishNotice').textContent = '立即加密发布此通知';
  }

  async function handleNoticeDocFile(file) {
    if (!file) return;
    try {
      const ab = await file.arrayBuffer();
      const parsed = await parseNoticeDocument(ab, file.name);
      document.getElementById('noticeTitleInput').value = parsed.title;
      document.getElementById('noticeContentInput').value = parsed.content;
      state.noticeSourceFile = parsed.fileName;
      showToast(`已导入《${file.name}》，核对后点「立即加密发布此通知」`);
    } catch (err) {
      alert(`文档导入失败：${err.message}`);
    }
  }

  async function handlePublishNotice() {
    const title = document.getElementById('noticeTitleInput').value.trim();
    const content = document.getElementById('noticeContentInput').value.trim();
    const pinned = document.getElementById('noticePinnedChk').checked;

    if (!title) {
      showToast('请填写通知标题');
      return;
    }
    if (!content) {
      showToast('请填写通知正文或上传 Word/TXT 文件');
      return;
    }

    state.sourceData.notices = Array.isArray(state.sourceData.notices) ? state.sourceData.notices : [];
    const nowStr = getBeijingNow(0).fullStr;

    if (state.editingNoticeId) {
      const existing = state.sourceData.notices.find((n) => n.id === state.editingNoticeId);
      if (existing) {
        existing.title = title;
        existing.content = content;
        existing.pinned = pinned;
        existing.publishedAt = nowStr;
        if (state.noticeSourceFile) existing.sourceFile = state.noticeSourceFile;
      }
    } else {
      state.sourceData.notices.unshift({
        id: `n_${Date.now()}`,
        title,
        content,
        sourceFile: state.noticeSourceFile || '',
        pinned,
        publishedAt: nowStr
      });
      // 最多保留最近 20 条通知
      if (state.sourceData.notices.length > 20) {
        state.sourceData.notices = state.sourceData.notices.slice(0, 20);
      }
    }

    const ok = await publishBundleAndVault({ commitReason: `notice: ${title.slice(0, 20)}` });
    if (ok) {
      renderAdminNotices();
      resetNoticeForm();
    }
  }

  // ==================== 账号与权限列表渲染（管理员 + 只读客户） ====================
  function renderClientList() {
    const activeCount = state.clients.filter((c) => c.enabled !== false).length;
    document.getElementById('activeClientCountBadge').textContent = String(activeCount);

    const container = document.getElementById('clientListContainer');
    if (state.clients.length === 0) {
      container.innerHTML = `<div style="text-align:center; padding: 28px; color:#94a3b8;">暂无账号，请在上方添加</div>`;
      return;
    }

    // 管理员置顶，其次按启用状态排序
    const sorted = state.clients.slice().sort((a, b) => {
      const rDiff = (b.role === 'admin' ? 1 : 0) - (a.role === 'admin' ? 1 : 0);
      if (rDiff !== 0) return rDiff;
      return (b.enabled !== false ? 1 : 0) - (a.enabled !== false ? 1 : 0);
    });

    container.innerHTML = sorted
      .map((c) => {
        const isEnabled = c.enabled !== false;
        const isAdmin = c.role === 'admin';
        return `
          <div class="client-item ${isEnabled ? '' : 'disabled'}" data-id="${escapeHtml(c.id)}">
            <div>
              <div class="client-info-main">
                <strong style="font-size: 15px;">${escapeHtml(c.displayName)}</strong>
                <span class="status-badge ${isAdmin ? 'badge-warning' : 'badge-off'}" style="${isAdmin ? 'background:#0c233b; color:#fff; border-color:#0c233b;' : ''}">
                  ${isAdmin ? '管理员' : '只读客户'}
                </span>
                <span class="status-badge ${isEnabled ? 'badge-normal' : 'badge-stopped'}">
                  ${isEnabled ? '已启用' : '已停用（不可登录）'}
                </span>
              </div>
              <div class="client-meta-line">
                账号：<code>${escapeHtml(c.username)}</code> ｜ 密码：<code>${escapeHtml(c.password)}</code>
                ${c.remark ? ` ｜ ${escapeHtml(c.remark)}` : ''}
              </div>
            </div>
            <div style="display:flex; flex-wrap:wrap; gap:6px;">
              <button class="btn btn-secondary btn-copy-cred" type="button" style="padding:6px 10px; font-size:12.5px;">复制登录凭据</button>
              <button class="btn btn-ghost btn-edit-pass" type="button" style="padding:6px 10px; font-size:12.5px;">改密码</button>
              <button class="btn btn-ghost btn-switch-role" type="button" style="padding:6px 10px; font-size:12.5px;">${isAdmin ? '降为客户' : '设为管理员'}</button>
              <button class="btn ${isEnabled ? 'btn-danger-soft' : 'btn-success'} btn-toggle-client" type="button" style="padding:6px 10px; font-size:12.5px;">
                ${isEnabled ? '停用踢出' : '重新启用'}
              </button>
              <button class="btn btn-danger-soft btn-del-client" type="button" style="padding:6px 10px; font-size:12.5px;">删除</button>
            </div>
          </div>
        `;
      })
      .join('');
  }

  function generateRandomPassword() {
    const chars = '23456789abcdefghjkmnpqrstuvwxyz';
    const arr = new Uint8Array(8);
    window.crypto.getRandomValues(arr);
    return Array.from(arr)
      .map((n) => chars[n % chars.length])
      .join('');
  }

  // ==================== 统一加密发布核心（角色信封加密） ====================
  async function publishBundleAndVault({ commitReason }) {
    const activeAdmins = state.clients.filter((c) => c.enabled !== false && c.role === 'admin');
    if (activeAdmins.length === 0) {
      alert('必须至少保留 1 个启用状态的「管理员」账号，否则将无法再次进入管理后台！');
      return false;
    }

    const nowStr = getBeijingNow(0).fullStr;
    state.sourceData.updatedAt = nowStr;

    const keys = Object.keys(state.sourceData.schedules || {}).sort();
    if (keys.length > 10) {
      keys.slice(0, keys.length - 10).forEach((oldKey) => {
        delete state.sourceData.schedules[oldKey];
      });
    }

    const conn = getConn();
    const adminSecrets = {
      repo: conn.repo,
      branch: conn.branch,
      token: conn.token,
      masterKey: conn.masterKey,
      analyticsUrl: conn.analyticsUrl,
      analyticsKey: conn.analyticsKey
    };

    const encBundle = await encryptPublishedBundle(state.sourceData, state.clients, adminSecrets);

    if (!hasGitHubConn()) {
      localStorage.setItem(LOCAL_SOURCE_KEY, JSON.stringify(state.sourceData));
      localStorage.setItem(LOCAL_CLIENTS_KEY, JSON.stringify(state.clients));
      localStorage.setItem(LOCAL_GATEWAY_KEY, JSON.stringify(adminSecrets));
      localStorage.setItem(LOCAL_BUNDLE_KEY, JSON.stringify(encBundle));
      showToast(`本机演练已重新加密（共 ${encBundle.activeCount} 个有效账号），可去登录页实测！`);
      return true;
    }

    if (!conn.masterKey) {
      alert('请先展开「云端连接配置」填写系统主加密密钥再发布到 GitHub！');
      return false;
    }

    setBusy(true);
    try {
      const encClientsVault = await encryptWithPassword(
        {
          updatedAt: nowStr,
          adminGateway: {
            repo: conn.repo,
            branch: conn.branch,
            token: conn.token,
            analyticsUrl: conn.analyticsUrl,
            analyticsKey: conn.analyticsKey
          },
          accounts: state.clients,
          clients: state.clients
        },
        conn.masterKey
      );
      const encSourceVault = await encryptWithPassword(state.sourceData, conn.masterKey);

      await ghPutFile(
        'vault/clients.enc.json',
        JSON.stringify(encClientsVault, null, 2) + '\n',
        `vault: update encrypted accounts (${commitReason})`
      );
      await ghPutFile(
        'vault/published-source.enc.json',
        JSON.stringify(encSourceVault, null, 2) + '\n',
        `vault: update encrypted schedule source (${commitReason})`
      );
      await ghPutFile(
        'site/data/published.enc.json',
        JSON.stringify(encBundle, null, 2) + '\n',
        `publish: role-encrypted bundle (${commitReason}, ${encBundle.activeCount} active accounts)`
      );

      showToast(`加密发布成功！共 ${encBundle.activeCount} 个有效账号（含 ${activeAdmins.length} 名管理员），约 20 秒内生效`);
      return true;
    } catch (err) {
      alert(`发布失败：${err.message}`);
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function handleSaveDraft() {
    const schedule = collectScheduleFromForm();
    schedule.savedAt = getBeijingNow(0).fullStr;

    if (!hasGitHubConn()) {
      const drafts = JSON.parse(localStorage.getItem(LOCAL_DRAFTS_KEY) || '{}');
      drafts[state.currentDate] = schedule;
      localStorage.setItem(LOCAL_DRAFTS_KEY, JSON.stringify(drafts));
      showToast(`已存为本机演练草稿（${state.currentDate}）`);
      return;
    }

    const { masterKey } = getConn();
    if (!masterKey) {
      alert('请填写「系统主加密密钥」后再保存加密草稿！');
      return;
    }

    setBusy(true);
    try {
      const encDraft = await encryptWithPassword(schedule, masterKey);
      const path = `drafts/${state.currentDate}.enc.json`;
      await ghPutFile(
        path,
        JSON.stringify(encDraft, null, 2) + '\n',
        `draft: encrypted schedule for ${state.currentDate}`
      );
      showToast(`加密草稿已存至 GitHub，将在每日 15:00 自动发布！`);
      updateDateSelectionUI('draft', `已加密保存至 ${path}（客户目前看不到，每日 15:00 自动发布）`);
    } catch (err) {
      alert(`保存草稿失败：${err.message}`);
    } finally {
      setBusy(false);
    }
  }

  async function handlePublishNow() {
    const schedule = collectScheduleFromForm();
    schedule.publishedAt = getBeijingNow(0).fullStr;
    state.sourceData.schedules = state.sourceData.schedules || {};
    state.sourceData.schedules[state.currentDate] = schedule;
    const ok = await publishBundleAndVault({ commitReason: `schedule ${state.currentDate}` });
    if (ok) {
      updateDateSelectionUI('published', `刚刚于 ${schedule.publishedAt} 完成加密发布`);
    }
  }

    // ==================== 访问量热力图看板 ====================
  function getHeatmapLevel(count, maxCount) {
    if (!count || count <= 0) return 0;
    const peak = Math.max(maxCount || 0, 8);
    const ratio = count / peak;
    if (ratio <= 0.25) return 1;
    if (ratio <= 0.5) return 2;
    if (ratio <= 0.75) return 3;
    return 4;
  }

  function renderVisitLogsTable() {
    const tbody = document.getElementById('visitLogTbody');
    const filterLabel = document.getElementById('logFilterLabel');
    if (!tbody || !state.analyticsData) return;

    const allLogs = Array.isArray(state.analyticsData.logs) ? state.analyticsData.logs : [];
    const selDate = state.analyticsSelectedDate;
    const kw = (state.analyticsSearch || '').trim().toLowerCase();

    const filtered = allLogs.filter((item) => {
      if (selDate && item.date !== selDate) return false;
      if (kw) {
        const hay = `${item.ip || ''} ${item.clientName || ''} ${item.location || ''} ${item.time || ''}`.toLowerCase();
        if (!hay.includes(kw)) return false;
      }
      return true;
    });

    if (filterLabel) {
      filterLabel.textContent = selDate
        ? `当前筛选：${selDate}（共 ${filtered.length} 条）`
        : `全部近期记录（共 ${filtered.length} 条）`;
    }

    if (filtered.length === 0) {
      tbody.innerHTML = `<tr><td colspan="5" style="text-align:center; color:#94a3b8; padding:24px;">该筛选条件下暂无访问记录</td></tr>`;
      return;
    }

    tbody.innerHTML = filtered
      .slice(0, 200)
      .map((item) => {
        const roleLabel =
          item.role === 'admin' ? '管理员' : item.role === 'customer' ? '授权客户' : '访客(未登录)';
        const roleBadge =
          item.role === 'admin' ? 'badge-warning' : item.role === 'customer' ? 'badge-normal' : 'badge-off';
        return `
          <tr>
            <td style="white-space:nowrap; font-variant-numeric:tabular-nums;">${escapeHtml(item.time || '--')}</td>
            <td><span class="visit-ip-code">${escapeHtml(item.ip || '未知')}</span></td>
            <td>${escapeHtml(item.clientName || '未登录访客')}</td>
            <td><span class="status-badge ${roleBadge}">${escapeHtml(roleLabel)}</span></td>
            <td style="color:#64748b;">${escapeHtml(item.location || '--')}</td>
          </tr>
        `;
      })
      .join('');
  }

  function renderAnalyticsDashboard() {
    const data = state.analyticsData;
    if (!data) return;

    const todayStr = data.todayDate || getBeijingNow(0).dateStr;
    const dailyCounts = data.dailyCounts || {};
    const logs = Array.isArray(data.logs) ? data.logs : [];

    // 1. 更新模式徽章与提示条
    const modeBadge = document.getElementById('analyticsModeBadge');
    const cloudTip = document.getElementById('analyticsCloudTip');
    const demoBtn = document.getElementById('btnToggleAnalyticsDemo');

    if (state.analyticsDemoMode) {
      modeBadge.textContent = '示例预览数据';
      modeBadge.className = 'status-badge badge-warning';
      cloudTip.style.display = 'none';
      demoBtn.textContent = '切回真实统计';
    } else if (data.mode === 'cloud') {
      modeBadge.textContent = '全网云端实时统计';
      modeBadge.className = 'status-badge badge-normal';
      cloudTip.style.display = 'none';
      demoBtn.textContent = '预览热力图示例';
    } else {
      modeBadge.textContent = '本机统计模式';
      modeBadge.className = 'status-badge badge-limited';
      cloudTip.style.display = 'block';
      demoBtn.textContent = '预览热力图示例';
    }

    // 2. 计算顶部 KPI（今日访问量、今日独立 IP、近 7 天、近 30 天）
    const todayVisits = Number(dailyCounts[todayStr]) || 0;
    const todayIps = new Set(logs.filter((l) => l.date === todayStr).map((l) => l.ip)).size;

    let weekVisits = 0;
    let monthVisits = 0;
    for (let i = 0; i < 30; i += 1) {
      const ds = getBeijingNow(-i).dateStr;
      const c = Number(dailyCounts[ds]) || 0;
      if (i < 7) weekVisits += c;
      monthVisits += c;
    }

    document.getElementById('kpiTodayDate').textContent = todayStr;
    document.getElementById('kpiTodayVisits').textContent = String(todayVisits);
    document.getElementById('kpiTodayUniqueIp').textContent = String(todayIps);
    document.getElementById('kpiWeekVisits').textContent = String(weekVisits);
    document.getElementById('kpiMonthVisits').textContent = String(monthVisits);

    // 3. 构造最近 26 周（约 182 天，按周日~周六对齐列）的日历热力图
    const todayParts = todayStr.split('-').map(Number);
    const endUtc = new Date(Date.UTC(todayParts[0], todayParts[1] - 1, todayParts[2]));
    const totalWeeks = 26;
    const endDow = endUtc.getUTCDay(); // 0=周日 .. 6=周六
    const startUtc = new Date(endUtc.getTime() - ((totalWeeks - 1) * 7 + endDow) * 86400000);

    const daysList = [];
    let maxInRange = 0;
    const cursor = new Date(startUtc.getTime());
    const pad = (n) => String(n).padStart(2, '0');
    const weekdays = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];

    for (let idx = 0; idx < totalWeeks * 7; idx += 1) {
      const ds = `${cursor.getUTCFullYear()}-${pad(cursor.getUTCMonth() + 1)}-${pad(cursor.getUTCDate())}`;
      const isFuture = cursor.getTime() > endUtc.getTime();
      const cnt = isFuture ? 0 : Number(dailyCounts[ds]) || 0;
      if (!isFuture && cnt > maxInRange) maxInRange = cnt;
      daysList.push({
        dateStr: ds,
        month: cursor.getUTCMonth() + 1,
        dayOfMonth: cursor.getUTCDate(),
        weekday: weekdays[cursor.getUTCDay()],
        isFuture,
        count: cnt
      });
      cursor.setUTCDate(cursor.getUTCDate() + 1);
    }

    // 渲染顶部月份标签（每列对应 1 周）
    const monthLabels = [];
    let prevMonth = -1;
    for (let w = 0; w < totalWeeks; w += 1) {
      const firstDayOfWeek = daysList[w * 7];
      const showLabel = firstDayOfWeek && firstDayOfWeek.month !== prevMonth;
      if (firstDayOfWeek) prevMonth = firstDayOfWeek.month;
      monthLabels.push(
        `<div class="heatmap-month-col">${showLabel ? `${firstDayOfWeek.month}月` : ''}</div>`
      );
    }
    document.getElementById('heatmapMonths').innerHTML = monthLabels.join('');

    // 渲染 26×7 小格子
    document.getElementById('heatmapGrid').innerHTML = daysList
      .map((cell) => {
        if (cell.isFuture) {
          return `<div class="hm-cell hm-empty"></div>`;
        }
        const lv = getHeatmapLevel(cell.count, maxInRange);
        const isToday = cell.dateStr === todayStr;
        const isSelected = cell.dateStr === state.analyticsSelectedDate;
        return `<div class="hm-cell hm-lv${lv} ${isToday ? 'hm-today' : ''} ${isSelected ? 'hm-selected' : ''}" data-hm-date="${cell.dateStr}" data-hm-weekday="${cell.weekday}" data-hm-count="${cell.count}"></div>`;
      })
      .join('');

    // 4. 渲染详细 IP/时间表
    renderVisitLogsTable();
  }

  async function loadAnalytics(showSuccessToast) {
    if (state.analyticsDemoMode) {
      state.analyticsData = buildDemoPreviewStats();
      renderAnalyticsDashboard();
      return;
    }
    const conn = getConn();
    try {
      state.analyticsData = await fetchAnalyticsStats({
        analyticsUrl: conn.analyticsUrl,
        analyticsKey: conn.analyticsKey
      });
      renderAnalyticsDashboard();
      if (showSuccessToast) {
        showToast(
          state.analyticsData.mode === 'cloud'
            ? '已刷新全网云端访问量统计'
            : '已刷新本机访问量统计'
        );
      }
    } catch (err) {
      showToast(`拉取云端统计失败：${err.message}`);
      state.analyticsData = await fetchAnalyticsStats({});
      renderAnalyticsDashboard();
    }
  }

  function bindEvents() {
    // Tab 切换（排班与通知 / 访问量看板 / 账号权限）
    document.querySelectorAll('.admin-tab-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const tab = btn.dataset.tab;
        document.querySelectorAll('.admin-tab-btn').forEach((el) => {
          el.classList.toggle('active', el === btn);
        });
        document.getElementById('panelSchedule').style.display = tab === 'schedule' ? 'block' : 'none';
        document.getElementById('panelAnalytics').style.display = tab === 'analytics' ? 'block' : 'none';
        document.getElementById('panelClients').style.display = tab === 'clients' ? 'block' : 'none';
        if (tab === 'analytics') {
          loadAnalytics(false);
        }
      });
    });

    // 访问量热力图：鼠标悬停显示具体日期与访问量 + 点击筛选当日 IP 明细
    const heatmapGrid = document.getElementById('heatmapGrid');
    const hmTooltip = document.getElementById('heatmapTooltip');
    const showHmTip = (cell) => {
      if (!cell || !cell.dataset.hmDate || !hmTooltip) return;
      const d = cell.dataset.hmDate;
      const w = cell.dataset.hmWeekday || '';
      const c = Number(cell.dataset.hmCount || 0);
      const rect = cell.getBoundingClientRect();
      hmTooltip.innerHTML = `<strong>${escapeHtml(d)}（${escapeHtml(w)}）</strong><br/>访问量：<strong>${c}</strong> 次（10分钟会话）`;
      hmTooltip.style.left = `${rect.left + rect.width / 2}px`;
      hmTooltip.style.top = `${rect.top}px`;
      hmTooltip.classList.add('visible');
    };
    const hideHmTip = () => {
      if (hmTooltip) hmTooltip.classList.remove('visible');
    };

    heatmapGrid.addEventListener('mouseover', (e) => {
      const cell = e.target.closest('.hm-cell[data-hm-date]');
      if (cell) showHmTip(cell);
      else hideHmTip();
    });
    heatmapGrid.addEventListener('mouseleave', hideHmTip);
    heatmapGrid.addEventListener('click', (e) => {
      const cell = e.target.closest('.hm-cell[data-hm-date]');
      if (!cell) return;
      const clickedDate = cell.dataset.hmDate;
      state.analyticsSelectedDate = state.analyticsSelectedDate === clickedDate ? '' : clickedDate;
      renderAnalyticsDashboard();
      showHmTip(cell);
    });

    document.getElementById('btnRefreshAnalytics').addEventListener('click', () => {
      loadAnalytics(true);
    });
    document.getElementById('btnToggleAnalyticsDemo').addEventListener('click', () => {
      state.analyticsDemoMode = !state.analyticsDemoMode;
      state.analyticsSelectedDate = '';
      loadAnalytics(false);
      showToast(state.analyticsDemoMode ? '已切换为热力图演示预览' : '已切回真实访问统计');
    });
    document.getElementById('logSearchInput').addEventListener('input', (e) => {
      state.analyticsSearch = e.target.value || '';
      renderVisitLogsTable();
    });
    document.getElementById('btnLogFilterToday').addEventListener('click', () => {
      state.analyticsSelectedDate = (state.analyticsData && state.analyticsData.todayDate) || getBeijingNow(0).dateStr;
      renderAnalyticsDashboard();
    });
    document.getElementById('btnLogFilterAll').addEventListener('click', () => {
      state.analyticsSelectedDate = '';
      state.analyticsSearch = '';
      document.getElementById('logSearchInput').value = '';
      renderAnalyticsDashboard();
    });

    // Excel 拖拽与点击上传
    const dropzone = document.getElementById('excelDropzone');
    const fileInput = document.getElementById('excelFileInput');
    dropzone.addEventListener('click', () => fileInput.click());
    fileInput.addEventListener('change', (e) => {
      const f = e.target.files && e.target.files[0];
      if (f) handleExcelFile(f);
      fileInput.value = '';
    });
    dropzone.addEventListener('dragover', (e) => {
      e.preventDefault();
      dropzone.classList.add('dragover');
    });
    dropzone.addEventListener('dragleave', () => {
      dropzone.classList.remove('dragover');
    });
    dropzone.addEventListener('drop', (e) => {
      e.preventDefault();
      dropzone.classList.remove('dragover');
      const f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
      if (f) handleExcelFile(f);
    });

    // 画笔选择
    document.getElementById('brushBar').addEventListener('click', (e) => {
      const btn = e.target.closest('.brush-btn');
      if (!btn) return;
      state.activeBrush = btn.dataset.brush;
      document.querySelectorAll('#brushBar .brush-btn').forEach((el) => {
        el.classList.toggle('active', el === btn);
      });
    });

    // 24小时涂色表：点击 / 拖动涂色 / 点击列头整列填充
    const editorContainer = document.getElementById('editorContainer');
    editorContainer.addEventListener('mousedown', (e) => {
      const cell = e.target.closest('.matrix-cell.editable');
      if (cell) {
        state.isPainting = true;
        paintCell(cell);
        return;
      }
      const colHead = e.target.closest('.col-fill-header');
      if (colHead) {
        const dId = colHead.dataset.depot;
        const fId = colHead.dataset.fuel;
        const brush = state.activeBrush;
        const stMeta = HOUR_STATUS[brush] || HOUR_STATUS.off;
        state.editingSchedule.depots[dId].fuels[fId].slots = new Array(SLOT_COUNT).fill(brush);
        editorContainer
          .querySelectorAll(`.matrix-cell[data-depot="${dId}"][data-fuel="${fId}"]`)
          .forEach((td) => {
            td.className = `matrix-cell editable ${stMeta.cellClass}`;
            td.textContent = stMeta.short;
          });
        showToast(`已将该列 48 档全部设为「${stMeta.label}」`);
      }
    });
    editorContainer.addEventListener('mouseover', (e) => {
      if (!state.isPainting) return;
      const cell = e.target.closest('.matrix-cell.editable');
      if (cell) paintCell(cell);
    });
    window.addEventListener('mouseup', () => {
      state.isPainting = false;
    });

    // 折叠/展开云端连接配置
    document.getElementById('btnToggleConnBox').addEventListener('click', () => {
      const box = document.getElementById('connConfigBox');
      const btn = document.getElementById('btnToggleConnBox');
      const open = box.style.display === 'none';
      box.style.display = open ? 'block' : 'none';
      btn.textContent = open ? '收起云端连接配置 ▴' : '展开云端连接配置 ▾';
    });

    // 连接配置
    document.getElementById('btnSaveConn').addEventListener('click', () => {
      localStorage.setItem(CONN_STORAGE_KEY, JSON.stringify(getConn()));
      updateConnBadge();
      showToast('配置已保存到本机浏览器');
    });
    document.getElementById('btnClearConn').addEventListener('click', () => {
      localStorage.removeItem(CONN_STORAGE_KEY);
      document.getElementById('ghToken').value = '';
      updateConnBadge();
      showToast('已清除本机 Token');
    });
    document.getElementById('btnLoadCloud').addEventListener('click', loadCloudState);

    // 油库展示开关切换与保存
    document.getElementById('depotVisibilityGrid').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-toggle-depot-vis]');
      if (!btn) return;
      const dId = btn.dataset.toggleDepotVis;
      const currentVis = getDepotVisibilityMap(state.sourceData);
      currentVis[dId] = !currentVis[dId];
      state.sourceData.depotVisibility = currentVis;
      renderDepotVisibilityGrid();
      if (state.editingSchedule) {
        renderEditor(state.editingSchedule);
      }
      const depotObj = DEPOTS.find((d) => d.id === dId);
      showToast(
        `${(depotObj && depotObj.name) || dId} 已切换为「${currentVis[dId] ? '展示中' : '已隐藏'}」，点「保存展示设置并立即生效」同步线上`
      );
    });

    document.getElementById('btnSaveDepotVis').addEventListener('click', async () => {
      state.sourceData.depotVisibility = getDepotVisibilityMap(state.sourceData);
      await publishBundleAndVault({ commitReason: 'update depot visibility' });
    });

    // 日期与模板
    document.getElementById('editDate').addEventListener('change', (e) => {
      if (e.target.value) loadScheduleForDate(e.target.value);
    });
    document.getElementById('btnPickDayAfter').addEventListener('click', () => {
      loadScheduleForDate(getBeijingNow(2).dateStr);
    });
    document.getElementById('btnPickTomorrow').addEventListener('click', () => {
      loadScheduleForDate(getBeijingNow(1).dateStr);
    });
    document.getElementById('btnPickToday').addEventListener('click', () => {
      loadScheduleForDate(getBeijingNow(0).dateStr);
    });
    document.getElementById('publishedDateChips').addEventListener('click', (e) => {
      const chip = e.target.closest('[data-pick-date]');
      if (chip) loadScheduleForDate(chip.dataset.pickDate);
    });
    document.getElementById('btnCopyToday').addEventListener('click', () => {
      const todayStr = getBeijingNow(0).dateStr;
      const todayData = state.sourceData && state.sourceData.schedules && state.sourceData.schedules[todayStr];
      if (!todayData) {
        renderEditor(createEmptyDaySchedule(state.currentDate));
        showToast('未找到当日排班，已加载默认新表');
        return;
      }
      const cloned = JSON.parse(JSON.stringify(todayData));
      cloned.date = state.currentDate;
      cloned.publishedAt = '';
      renderEditor(cloned);
      showToast('已套用当日排班到当前编辑表');
    });
    document.getElementById('btnNewFreshTable').addEventListener('click', () => {
      renderEditor(createEmptyDaySchedule(state.currentDate));
      showToast('已重置为全新常规排班表');
    });
    document.getElementById('btnClearAllOff').addEventListener('click', () => {
      const blank = createEmptyDaySchedule(state.currentDate);
      DEPOTS.forEach((d) => {
        FUELS.forEach((f) => {
          blank.depots[d.id].fuels[f.id].slots = new Array(SLOT_COUNT).fill('off');
        });
      });
      renderEditor(blank);
      showToast('已全部清空为「非作业时间」，请用画笔重新涂色');
    });

    // 排班发布
    document.getElementById('btnSaveDraft').addEventListener('click', handleSaveDraft);
    document.getElementById('btnPublishNow').addEventListener('click', handlePublishNow);
    document.getElementById('btnCopyWechatText').addEventListener('click', async () => {
      const schedule = collectScheduleFromForm();
      const vis = getDepotVisibilityMap(state.sourceData);
      const text = buildShareText(schedule, state.currentDate, '油库提货排班通知', vis);
      const box = document.getElementById('wechatCopyBox');
      box.textContent = text;
      box.style.display = 'block';
      try {
        await navigator.clipboard.writeText(text);
        showToast('已复制公告文案');
      } catch (e) {
        showToast('已生成文案，请手动复制');
      }
    });

    // 调度通知：Word / TXT 拖拽与点击导入 + 发布 / 编辑 / 置顶 / 删除
    const docDrop = document.getElementById('noticeDocDropzone');
    const docInput = document.getElementById('noticeDocInput');
    docDrop.addEventListener('click', () => docInput.click());
    docInput.addEventListener('change', (e) => {
      const f = e.target.files && e.target.files[0];
      if (f) handleNoticeDocFile(f);
      docInput.value = '';
    });
    docDrop.addEventListener('dragover', (e) => {
      e.preventDefault();
      docDrop.classList.add('dragover');
    });
    docDrop.addEventListener('dragleave', () => {
      docDrop.classList.remove('dragover');
    });
    docDrop.addEventListener('drop', (e) => {
      e.preventDefault();
      docDrop.classList.remove('dragover');
      const f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
      if (f) handleNoticeDocFile(f);
    });

    document.getElementById('btnPublishNotice').addEventListener('click', handlePublishNotice);
    document.getElementById('btnResetNoticeForm').addEventListener('click', resetNoticeForm);

    document.getElementById('adminNoticeList').addEventListener('click', async (e) => {
      const row = e.target.closest('.admin-notice-row');
      if (!row) return;
      const id = row.dataset.noticeId;
      const list = Array.isArray(state.sourceData && state.sourceData.notices)
        ? state.sourceData.notices
        : [];
      const target = list.find((n) => n.id === id);
      if (!target) return;

      if (e.target.classList.contains('btn-edit-notice')) {
        state.editingNoticeId = target.id;
        state.noticeSourceFile = target.sourceFile || '';
        document.getElementById('noticeTitleInput').value = target.title || '';
        document.getElementById('noticeContentInput').value = target.content || '';
        document.getElementById('noticePinnedChk').checked = Boolean(target.pinned);
        document.getElementById('btnPublishNotice').textContent = '保存修改并立即重新发布';
        document.getElementById('noticePublisherSection').scrollIntoView({ behavior: 'smooth' });
        showToast('已载入编辑框，修改后点绿色按钮发布');
        return;
      }

      if (e.target.classList.contains('btn-pin-notice')) {
        target.pinned = !target.pinned;
        const ok = await publishBundleAndVault({ commitReason: 'toggle notice pin' });
        if (ok) renderAdminNotices();
        return;
      }

      if (e.target.classList.contains('btn-del-notice')) {
        if (!confirm(`确定删除通知「${target.title}」吗？`)) return;
        state.sourceData.notices = list.filter((n) => n.id !== id);
        const ok = await publishBundleAndVault({ commitReason: 'delete notice' });
        if (ok) {
          if (state.editingNoticeId === id) resetNoticeForm();
          renderAdminNotices();
        }
      }
    });

    // 客户白名单增删改
    document.getElementById('btnGenPass').addEventListener('click', () => {
      document.getElementById('newClientPass').value = generateRandomPassword();
    });

    document.getElementById('btnAddClient').addEventListener('click', () => {
      const displayName = document.getElementById('newClientName').value.trim();
      const role = document.getElementById('newClientRole').value === 'admin' ? 'admin' : 'customer';
      const username = document.getElementById('newClientUser').value.trim();
      const password = document.getElementById('newClientPass').value.trim();
      const remark = document.getElementById('newClientRemark').value.trim();

      if (!displayName || !username || !password) {
        showToast('请填全名称、账号和密码');
        return;
      }
      if (role === 'admin' && password.length < 8) {
        showToast('为保障安全，管理员密码请至少设置 8 位');
        return;
      }
      if (state.clients.some((c) => c.username.toLowerCase() === username.toLowerCase())) {
        showToast('该登录账号已存在，请换一个账号名');
        return;
      }

      state.clients.unshift({
        id: `${role === 'admin' ? 'a' : 'c'}_${Date.now()}`,
        displayName,
        username,
        password,
        role,
        remark,
        enabled: true
      });

      document.getElementById('newClientName').value = '';
      document.getElementById('newClientUser').value = '';
      document.getElementById('newClientPass').value = '';
      document.getElementById('newClientRemark').value = '';

      renderClientList();
      showToast('已加入列表，请点绿色按钮「保存名册并立即重新加密生效」');
    });

    document.getElementById('clientListContainer').addEventListener('click', async (e) => {
      const card = e.target.closest('.client-item');
      if (!card) return;
      const id = card.dataset.id;
      const client = state.clients.find((c) => c.id === id);
      if (!client) return;

      if (e.target.classList.contains('btn-copy-cred')) {
        const queryUrl = window.location.href.replace(/admin\.html.*$/, 'index.html');
        const isAdmin = client.role === 'admin';
        const msg = [
          `【油库提货时间系统 · ${isAdmin ? '管理员' : '客户'}专属登录凭据】`,
          `称呼：${client.displayName}`,
          `登录网址：${queryUrl}`,
          `专属账号：${client.username}`,
          `登录密码：${client.password}`,
          isAdmin
            ? `（登录后顶部会自动出现「管理后台」入口，可直接导入Excel、改当日时段、发通知，无需GitHub账号）`
            : `（每日 15:00 自动发布次日 24 小时提货排班，请妥善保管请勿外传）`
        ].join('\n');
        try {
          await navigator.clipboard.writeText(msg);
          showToast('已复制登录凭据');
        } catch (err) {
          prompt('请复制下方登录凭据发送：', msg);
        }
        return;
      }

      if (e.target.classList.contains('btn-edit-pass')) {
        const nextPass = prompt(`请输入「${client.displayName}」的新密码：`, client.password);
        if (nextPass && nextPass.trim()) {
          client.password = nextPass.trim();
          renderClientList();
          showToast('密码已更新，请点绿色按钮重新加密生效');
        }
        return;
      }

      if (e.target.classList.contains('btn-switch-role')) {
        const nextRole = client.role === 'admin' ? 'customer' : 'admin';
        if (nextRole === 'customer') {
          const otherAdmins = state.clients.filter(
            (c) => c.id !== client.id && c.enabled !== false && c.role === 'admin'
          );
          if (otherAdmins.length === 0) {
            showToast('至少需要保留 1 名启用中的管理员，不能降级最后一位管理员');
            return;
          }
        }
        client.role = nextRole;
        renderClientList();
        showToast(`已切换为「${nextRole === 'admin' ? '管理员' : '只读客户'}」，请点绿色按钮生效`);
        return;
      }

      if (e.target.classList.contains('btn-toggle-client')) {
        const nextEnabled = client.enabled === false;
        if (!nextEnabled && client.role === 'admin') {
          const otherAdmins = state.clients.filter(
            (c) => c.id !== client.id && c.enabled !== false && c.role === 'admin'
          );
          if (otherAdmins.length === 0) {
            showToast('不能停用最后一位启用中的管理员');
            return;
          }
        }
        client.enabled = nextEnabled;
        renderClientList();
        showToast(
          client.enabled
            ? '已恢复启用，请点绿色按钮重新加密生效'
            : '已标记停用，请点绿色按钮重新加密以立即踢出'
        );
        return;
      }

      if (e.target.classList.contains('btn-del-client')) {
        if (client.role === 'admin') {
          const otherAdmins = state.clients.filter(
            (c) => c.id !== client.id && c.enabled !== false && c.role === 'admin'
          );
          if (otherAdmins.length === 0) {
            showToast('不能删除最后一位启用中的管理员');
            return;
          }
        }
        if (!confirm(`确定删除账号「${client.displayName}（${client.username}）」吗？`)) return;
        state.clients = state.clients.filter((c) => c.id !== id);
        renderClientList();
        showToast('已删除，请点绿色按钮重新加密生效');
      }
    });

    document.getElementById('btnSyncClients').addEventListener('click', async () => {
      await publishBundleAndVault({ commitReason: 'sync client access roster' });
    });
  }

  async function init() {
    // 检查是否已从统一登录页通过管理员账号解密进入
    const bridgeRaw = sessionStorage.getItem(ADMIN_BRIDGE_KEY);
    if (!bridgeRaw) {
      document.getElementById('adminAuthGate').style.display = 'block';
      document.getElementById('adminMainWrap').style.display = 'none';
      return;
    }

    document.getElementById('adminAuthGate').style.display = 'none';
    document.getElementById('adminMainWrap').style.display = 'block';

    loadConnFromStorage();
    bindEvents();
    loadLocalDemoState();
    if (hasGitHubConn() && getConn().masterKey) {
      await loadCloudState();
    } else {
      await loadScheduleForDate(getBeijingNow(1).dateStr);
    }
  }

  init();
})();
