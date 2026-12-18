(function () {
  const {
    DEPOTS,
    FUELS,
    HOUR_STATUS,
    LOCAL_BUNDLE_KEY,
    CLIENT_SESSION_KEY,
    ADMIN_BRIDGE_KEY,
    getBeijingNow,
    formatDateCn,
    formatHourRange,
    normalizeHours,
    summarizeHoursByStatus,
    showToast,
    escapeHtml,
    fetchEncryptedBundle
  } = window.OilCommon;

  const { decryptPublishedBundle } = window.OilCrypto;

  const state = {
    bundle: null,
    data: null,
    role: 'customer',
    clientName: '',
    credentials: null,
    selectedDay: 'today', // 'today' | 'tomorrow'
    selectedDepot: 'all', // 'all' | 'ningbo' | 'taicang' | 'hangzhou'
    viewMode: 'cards', // 'cards' | 'matrix'
    countdownTimer: null
  };

  function showLoginError(msg) {
    const box = document.getElementById('loginErrBox');
    if (!msg) {
      box.style.display = 'none';
      box.textContent = '';
      return;
    }
    box.textContent = msg;
    box.style.display = 'block';
  }

  function showLoginView(errMsg) {
    clearCountdown();
    document.getElementById('loginView').style.display = 'block';
    document.getElementById('dashboardView').style.display = 'none';
    document.getElementById('loggedHeaderActions').style.display = 'none';
    document.getElementById('btnGoAdminTop').style.display = 'none';
    document.getElementById('adminQuickEntryCard').style.display = 'none';
    showLoginError(errMsg || '');
  }

  function showDashboardView() {
    const isAdmin = state.role === 'admin';
    document.getElementById('loginView').style.display = 'none';
    document.getElementById('dashboardView').style.display = 'block';
    document.getElementById('loggedHeaderActions').style.display = 'flex';
    document.getElementById('btnGoAdminTop').style.display = isAdmin ? 'inline-flex' : 'none';
    document.getElementById('adminQuickEntryCard').style.display = isAdmin ? 'block' : 'none';
    document.getElementById('currentClientName').textContent = state.clientName || '授权用户';
    document.getElementById('currentRoleBadge').textContent = isAdmin ? '管理员权限' : '只读查询权限';
    updateTabs();
    renderMain();
    renderNoticesBoard();
  }

  function renderNoticesBoard() {
    const section = document.getElementById('noticesBoardSection');
    if (!section) return;
    const rawList = Array.isArray(state.data && state.data.notices) ? state.data.notices : [];
    const sorted = rawList.slice().sort((a, b) => {
      const pinDiff = (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0);
      if (pinDiff !== 0) return pinDiff;
      return String(b.publishedAt || '').localeCompare(String(a.publishedAt || ''));
    });

    if (sorted.length === 0) {
      section.innerHTML = '';
      return;
    }

    const cardsHtml = sorted
      .map((item) => {
        const bodyText = String(item.content || '');
        const isLong = bodyText.length > 140 || bodyText.split('\n').length > 4;
        return `
          <article class="notice-board-card ${item.pinned ? 'pinned' : ''}">
            <div class="notice-board-top">
              <div class="notice-board-title">
                ${item.pinned ? '<span class="notice-pin-tag">置顶</span>' : ''}${escapeHtml(item.title || '调度通知')}
              </div>
            </div>
            <div class="notice-board-body ${isLong ? 'clamped' : ''}" data-notice-body="${escapeHtml(item.id)}">${escapeHtml(bodyText)}</div>
            <div class="notice-board-foot">
              <span>发布时间：${escapeHtml(item.publishedAt || '--')}${item.sourceFile ? ` · 来源：${escapeHtml(item.sourceFile)}` : ''}</span>
              ${isLong ? `<button class="notice-expand-btn" type="button" data-toggle-notice="${escapeHtml(item.id)}">展开全文</button>` : ''}
            </div>
          </article>
        `;
      })
      .join('');

    section.innerHTML = `
      <div class="notices-section-head">
        <div class="notices-section-title">
          <span class="notices-bar-accent"></span>
          <span>调度通知与公告（${sorted.length}）</span>
        </div>
      </div>
      ${cardsHtml}
    `;
  }

  function getTargetDateStr(dayKey) {
    return getBeijingNow(dayKey === 'tomorrow' ? 1 : 0).dateStr;
  }

  function updateTabs() {
    const today = getBeijingNow(0);
    const tomorrow = getBeijingNow(1);
    const schedules = (state.data && state.data.schedules) || {};
    const hasToday = Boolean(schedules[today.dateStr]);
    const hasTomorrow = Boolean(schedules[tomorrow.dateStr]);
    const publishTimeText = (state.data && state.data.publishTimeText) || '15:00';

    document.getElementById('dateToday').textContent = `${today.mdStr} ${today.weekday}`;
    document.getElementById('dateTomorrow').textContent = `${tomorrow.mdStr} ${tomorrow.weekday}`;

    const tagToday = document.getElementById('tagToday');
    tagToday.textContent = hasToday ? '可查询' : '待更新';
    tagToday.className = hasToday ? 'tab-mini-tag' : 'tab-mini-tag wait';

    const tagTomorrow = document.getElementById('tagTomorrow');
    tagTomorrow.textContent = hasTomorrow ? '已发布' : `${publishTimeText}发布`;
    tagTomorrow.className = hasTomorrow ? 'tab-mini-tag' : 'tab-mini-tag wait';

    document.getElementById('tabToday').classList.toggle('day-tab-active', state.selectedDay === 'today');
    document.getElementById('tabTomorrow').classList.toggle('day-tab-active', state.selectedDay === 'tomorrow');
  }

  function computeCountdownTo1500() {
    const bj = getBeijingNow(0);
    const currentSec = bj.hour * 3600 + bj.minute * 60 + bj.second;
    const targetSec = 15 * 3600;
    const remain = targetSec - currentSec;
    if (remain <= 0) {
      return '已到 15:00，系统正在同步发布，请稍后点击右上角「刷新」';
    }
    const h = String(Math.floor(remain / 3600)).padStart(2, '0');
    const m = String(Math.floor((remain % 3600) / 60)).padStart(2, '0');
    const s = String(remain % 60).padStart(2, '0');
    return `距离今日 15:00 自动发布还有 ${h}:${m}:${s}`;
  }

  function clearCountdown() {
    if (state.countdownTimer) {
      clearInterval(state.countdownTimer);
      state.countdownTimer = null;
    }
  }

  function getOverallBadgeForFuel(hours, isToday, nowHour) {
    if (isToday) {
      const curKey = hours[nowHour] || 'off';
      const meta = HOUR_STATUS[curKey] || HOUR_STATUS.off;
      return {
        label: `当前 ${meta.label}`,
        badgeClass: meta.badgeClass,
        cardStatusClass:
          curKey === 'stopped' ? 'status-paused' : curKey === 'warning' ? 'status-limited' : 'status-normal'
      };
    }

    const hasNormal = hours.includes('normal');
    const hasWarning = hours.includes('warning');
    const hasStopped = hours.includes('stopped');

    if (hasStopped && !hasNormal && !hasWarning) {
      return { label: '全天卸船停发', badgeClass: 'badge-stopped', cardStatusClass: 'status-paused' };
    }
    if (hasStopped) {
      return { label: '部分时段停发', badgeClass: 'badge-stopped', cardStatusClass: 'status-paused' };
    }
    if (hasWarning) {
      return { label: '部分时段预警', badgeClass: 'badge-warning', cardStatusClass: 'status-limited' };
    }
    if (hasNormal) {
      return { label: '正常发货', badgeClass: 'badge-normal', cardStatusClass: 'status-normal' };
    }
    return { label: '全天非作业', badgeClass: 'badge-off', cardStatusClass: '' };
  }

  function renderLegendBar(daySchedule) {
    const publishedAt = daySchedule.publishedAt || (state.data && state.data.updatedAt) || '--';
    return `
      <section class="card legend-bar">
        <div class="legend-items">
          <span class="legend-item"><span class="swatch swatch-normal"></span>正常发货</span>
          <span class="legend-item"><span class="swatch swatch-warning"></span>可发库存预警</span>
          <span class="legend-item"><span class="swatch swatch-stopped"></span>卸船停发</span>
          <span class="legend-item"><span class="swatch swatch-off"></span>非作业时间</span>
        </div>
        <div class="summary-meta">发布于 ${escapeHtml(publishedAt)}</div>
      </section>
    `;
  }

  function renderCardsView(daySchedule, dateStr, visibleDepots, isToday, nowHour) {
    return visibleDepots
      .map((depot) => {
        const dInfo = (daySchedule.depots && daySchedule.depots[depot.id]) || { name: depot.name, fuels: {} };
        const depotName = dInfo.name || depot.name;

        const fuelCardsHtml = FUELS.map((fuel) => {
          const fObj = (dInfo.fuels && dInfo.fuels[fuel.id]) || {};
          const hours = normalizeHours(fObj);
          const sum = summarizeHoursByStatus(hours);
          const badge = getOverallBadgeForFuel(hours, isToday, nowHour);

          const cellsHtml = hours
            .map((stKey, h) => {
              const stMeta = HOUR_STATUS[stKey] || HOUR_STATUS.off;
              const isNow = isToday && h === nowHour;
              const tip = `${formatHourRange(h, h + 1)} ${stMeta.label}`;
              return `<div class="tl-cell ${stMeta.cellClass} ${isNow ? 'is-now' : ''}" title="${escapeHtml(tip)}" data-tip="${escapeHtml(depotName + ' ' + fuel.name + ' ' + tip)}"></div>`;
            })
            .join('');

          const detailRows = [];
          if (sum.ranges.normal.length) {
            detailRows.push(`<div class="range-row"><span class="range-tag t-normal">正常：</span><span>${escapeHtml(sum.ranges.normal.join('、'))}</span></div>`);
          }
          if (sum.ranges.warning.length) {
            detailRows.push(`<div class="range-row"><span class="range-tag t-warning">预警：</span><span>${escapeHtml(sum.ranges.warning.join('、'))}</span></div>`);
          }
          if (sum.ranges.stopped.length) {
            detailRows.push(`<div class="range-row"><span class="range-tag t-stopped">停发：</span><span>${escapeHtml(sum.ranges.stopped.join('、'))}</span></div>`);
          }
          if (sum.ranges.off.length && sum.ranges.off.length < 24) {
            detailRows.push(`<div class="range-row"><span class="range-tag t-off">非作业：</span><span>${escapeHtml(sum.ranges.off.join('、'))}</span></div>`);
          }

          return `
            <div class="fuel-item ${badge.cardStatusClass}">
              <div class="fuel-top">
                <span class="fuel-badge ${fuel.badgeClass}">${escapeHtml(fuel.name)}</span>
                <span class="status-badge ${badge.badgeClass}">${escapeHtml(badge.label)}</span>
              </div>

              <div class="pickup-time-box">
                <div class="pickup-label">${isToday ? `可发油时段（当前 ${String(nowHour).padStart(2, '0')}:00 档）` : '次日可发油时段'}</div>
                <div class="pickup-value" style="font-size: 14.5px;">${escapeHtml(sum.dispatchableText)}</div>
              </div>

              <div class="timeline-24-wrap">
                <div class="timeline-24-bar">${cellsHtml}</div>
                <div class="timeline-24-ticks">
                  <span>00时</span><span>06时</span><span>12时</span><span>18时</span><span>24时</span>
                </div>
              </div>

              <div class="range-list">${detailRows.join('')}</div>
              ${fObj.note ? `<div class="fuel-note">备注：${escapeHtml(fObj.note)}</div>` : ''}
            </div>
          `;
        }).join('');

        return `
          <section class="depot-card">
            <div class="depot-header">
              <div class="depot-title-wrap">
                <div class="depot-icon">${escapeHtml(depot.short)}</div>
                <div>
                  <div class="depot-name">${escapeHtml(depotName)}</div>
                  <div class="depot-tag">${escapeHtml(formatDateCn(dateStr))} · 24小时分时段发货图（点色块看具体时段）</div>
                </div>
              </div>
            </div>
            <div class="fuel-list">${fuelCardsHtml}</div>
          </section>
        `;
      })
      .join('');
  }

  function renderMatrixView(daySchedule, dateStr, visibleDepots, isToday, nowHour) {
    const topHeaders = visibleDepots
      .map((d) => {
        const dName = (daySchedule.depots && daySchedule.depots[d.id] && daySchedule.depots[d.id].name) || d.name;
        return `<th class="th-depot" colspan="3">${escapeHtml(dName)}</th>`;
      })
      .join('');

    const subHeaders = visibleDepots
      .map(() => FUELS.map((f) => `<th>${escapeHtml(f.name)}</th>`).join(''))
      .join('');

    const rowsHtml = [];
    for (let h = 0; h < 24; h += 1) {
      const isNow = isToday && h === nowHour;
      const cells = visibleDepots
        .map((depot) => {
          const dInfo = (daySchedule.depots && daySchedule.depots[depot.id]) || { fuels: {} };
          return FUELS.map((fuel) => {
            const hours = normalizeHours(dInfo.fuels && dInfo.fuels[fuel.id]);
            const stKey = hours[h] || 'off';
            const stMeta = HOUR_STATUS[stKey] || HOUR_STATUS.off;
            return `<td class="matrix-cell ${stMeta.cellClass}">${escapeHtml(stMeta.short)}</td>`;
          }).join('');
        })
        .join('');

      rowsHtml.push(`
        <tr class="${isNow ? 'row-now' : ''}">
          <td class="col-hour">${h}:00-${h + 1}:00${isNow ? ' ◀' : ''}</td>
          ${cells}
        </tr>
      `);
    }

    return `
      <section class="card" style="padding: 14px;">
        <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:10px; flex-wrap:wrap; gap:6px;">
          <strong style="font-size:15px;">${escapeHtml(formatDateCn(dateStr))} · 24小时完整发货总表</strong>
          <span class="summary-meta">左右滑动查看全部油库</span>
        </div>
        <div class="matrix-scroll">
          <table class="matrix-table">
            <thead>
              <tr>
                <th rowspan="2" class="col-hour">${escapeHtml(dateStr.slice(5))}</th>
                ${topHeaders}
              </tr>
              <tr>${subHeaders}</tr>
            </thead>
            <tbody>${rowsHtml.join('')}</tbody>
          </table>
        </div>
      </section>
    `;
  }

  function renderMain() {
    clearCountdown();
    const container = document.getElementById('mainContent');
    const dateStr = getTargetDateStr(state.selectedDay);
    const schedules = (state.data && state.data.schedules) || {};
    const daySchedule = schedules[dateStr];
    const publishTimeText = (state.data && state.data.publishTimeText) || '15:00';

    if (!daySchedule) {
      if (state.selectedDay === 'tomorrow') {
        container.innerHTML = `
          <div class="card pending-card">
            <div class="pending-icon">时</div>
            <h2 class="pending-title">次日（${escapeHtml(formatDateCn(dateStr))}）提货时间暂未发布</h2>
            <p class="pending-desc">
              宁波海能库、太仓阳鸿库、杭州梁运库次日排班将于每日北京时间 <strong>${escapeHtml(publishTimeText)}</strong> 准时自动发布。
            </p>
            <div class="countdown-pill" id="countdownPill">${escapeHtml(computeCountdownTo1500())}</div>
          </div>
        `;
        state.countdownTimer = setInterval(() => {
          const pill = document.getElementById('countdownPill');
          if (pill) pill.textContent = computeCountdownTo1500();
        }, 1000);
      } else {
        container.innerHTML = `
          <div class="card pending-card">
            <div class="pending-icon">查</div>
            <h2 class="pending-title">当日（${escapeHtml(formatDateCn(dateStr))}）发货数据暂未录入</h2>
            <p class="pending-desc">请联系调度负责人更新当日排班，或点击右上角刷新重试。</p>
          </div>
        `;
      }
      return;
    }

    const isToday = state.selectedDay === 'today';
    const nowHour = getBeijingNow(0).hour;
    const visibleDepots =
      state.selectedDepot === 'all'
        ? DEPOTS
        : DEPOTS.filter((d) => d.id === state.selectedDepot);

    const parts = [renderLegendBar(daySchedule)];

    if (daySchedule.announcement) {
      parts.push(`
        <section class="announcement-box">
          <span class="announcement-label">调度提示：</span>
          <span>${escapeHtml(daySchedule.announcement)}</span>
        </section>
      `);
    }

    if (state.viewMode === 'matrix') {
      parts.push(renderMatrixView(daySchedule, dateStr, visibleDepots, isToday, nowHour));
    } else {
      parts.push(renderCardsView(daySchedule, dateStr, visibleDepots, isToday, nowHour));
    }

    container.innerHTML = parts.join('');
  }

  async function tryUnlock(username, password, remember, isAuto) {
    const btn = document.getElementById('btnLoginSubmit');
    btn.disabled = true;
    btn.textContent = '正在核验身份并解密...';
    showLoginError('');

    try {
      state.bundle = await fetchEncryptedBundle();
      if (state.bundle && state.bundle.siteTitle) {
        document.title = state.bundle.siteTitle;
        document.getElementById('siteTitle').textContent = state.bundle.siteTitle;
      }
      document.getElementById('localPreviewBanner').style.display =
        state.bundle && state.bundle._isLocalPreview ? 'block' : 'none';

      const unlocked = await decryptPublishedBundle(state.bundle, username, password);
      state.data = unlocked.data;
      state.role = unlocked.role || 'customer';
      state.clientName = unlocked.displayName;
      state.credentials = { username, password, remember };

      if (state.role === 'admin') {
        sessionStorage.setItem(
          ADMIN_BRIDGE_KEY,
          JSON.stringify({
            username,
            displayName: state.clientName,
            adminSecrets: unlocked.adminSecrets || null,
            loggedAt: Date.now()
          })
        );
      } else {
        sessionStorage.removeItem(ADMIN_BRIDGE_KEY);
      }

      if (remember) {
        localStorage.setItem(CLIENT_SESSION_KEY, JSON.stringify({ username, password }));
      } else {
        localStorage.removeItem(CLIENT_SESSION_KEY);
      }

      showDashboardView();
      if (!isAuto) {
        showToast(
          state.role === 'admin'
            ? `欢迎管理员：${state.clientName}`
            : `欢迎，${state.clientName}`
        );
      }
    } catch (err) {
      sessionStorage.removeItem(ADMIN_BRIDGE_KEY);
      if (isAuto) {
        localStorage.removeItem(CLIENT_SESSION_KEY);
        showLoginView(
          err.code === 'USER_NOT_FOUND'
            ? '您的账号权限已发生变更或已被管理员停用，请重新核验或联系负责人'
            : (err.message || '自动核验失败，请重新登录')
        );
      } else {
        showLoginError(err.message || '账号或密码错误');
      }
    } finally {
      btn.disabled = false;
      btn.textContent = '安全登录';
    }
  }

  function bindEvents() {
    document.getElementById('loginForm').addEventListener('submit', (e) => {
      e.preventDefault();
      const username = document.getElementById('loginUsername').value.trim();
      const password = document.getElementById('loginPassword').value.trim();
      const remember = document.getElementById('chkRemember').checked;
      tryUnlock(username, password, remember, false);
    });

    document.getElementById('btnLogout').addEventListener('click', () => {
      localStorage.removeItem(CLIENT_SESSION_KEY);
      sessionStorage.removeItem(ADMIN_BRIDGE_KEY);
      state.data = null;
      state.role = 'customer';
      state.credentials = null;
      document.getElementById('loginPassword').value = '';
      showLoginView('');
      showToast('已退出登录');
    });

    document.getElementById('btnRefresh').addEventListener('click', async () => {
      if (!state.credentials) return;
      await tryUnlock(
        state.credentials.username,
        state.credentials.password,
        state.credentials.remember,
        true
      );
      if (state.data) {
        showToast('已同步最新加密排班数据');
      }
    });

    document.getElementById('tabToday').addEventListener('click', () => {
      state.selectedDay = 'today';
      updateTabs();
      renderMain();
    });

    document.getElementById('tabTomorrow').addEventListener('click', () => {
      state.selectedDay = 'tomorrow';
      updateTabs();
      renderMain();
    });

    document.getElementById('depotFilterRow').addEventListener('click', (e) => {
      const btn = e.target.closest('.filter-chip');
      if (!btn) return;
      state.selectedDepot = btn.dataset.depot;
      document.querySelectorAll('#depotFilterRow .filter-chip').forEach((el) => {
        el.classList.toggle('active', el === btn);
      });
      renderMain();
    });

    document.getElementById('viewModeGroup').addEventListener('click', (e) => {
      const btn = e.target.closest('.view-mode-btn');
      if (!btn) return;
      state.viewMode = btn.dataset.view;
      document.querySelectorAll('#viewModeGroup .view-mode-btn').forEach((el) => {
        el.classList.toggle('active', el === btn);
      });
      renderMain();
    });

    // 手机端点击 24 小时色条任意一格弹出该小时状态提示
    document.getElementById('mainContent').addEventListener('click', (e) => {
      const cell = e.target.closest('.tl-cell');
      if (cell && cell.dataset.tip) {
        showToast(cell.dataset.tip);
      }
    });

    // 底部调度通知展开 / 收起全文
    document.getElementById('noticesBoardSection').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-toggle-notice]');
      if (!btn) return;
      const id = btn.dataset.toggleNotice;
      const bodyEl = document.querySelector(`[data-notice-body="${id}"]`);
      if (!bodyEl) return;
      const expanded = !bodyEl.classList.contains('clamped');
      bodyEl.classList.toggle('clamped', expanded);
      btn.textContent = expanded ? '展开全文' : '收起正文';
    });

    document.getElementById('btnClearLocalPreview').addEventListener('click', () => {
      localStorage.removeItem(LOCAL_BUNDLE_KEY);
      showToast('已清除本机演练包');
      if (state.credentials) {
        tryUnlock(
          state.credentials.username,
          state.credentials.password,
          state.credentials.remember,
          true
        );
      } else {
        window.location.reload();
      }
    });
  }

  async function init() {
    bindEvents();

    try {
      state.bundle = await fetchEncryptedBundle();
      if (state.bundle && state.bundle.siteTitle) {
        document.title = state.bundle.siteTitle;
        document.getElementById('siteTitle').textContent = state.bundle.siteTitle;
      }
      document.getElementById('localPreviewBanner').style.display =
        state.bundle && state.bundle._isLocalPreview ? 'block' : 'none';
    } catch (err) {
      showLoginError(err.message);
      return;
    }

    try {
      const savedRaw = localStorage.getItem(CLIENT_SESSION_KEY);
      if (savedRaw) {
        const saved = JSON.parse(savedRaw);
        if (saved && saved.username && saved.password) {
          document.getElementById('loginUsername').value = saved.username;
          await tryUnlock(saved.username, saved.password, true, true);
          return;
        }
      }
    } catch (e) {
      localStorage.removeItem(CLIENT_SESSION_KEY);
    }

    showLoginView('');
  }

  init();
})();
