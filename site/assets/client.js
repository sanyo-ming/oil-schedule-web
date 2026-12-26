(function () {
  const {
    SLOT_COUNT,
    DEPOTS,
    FUELS,
    HOUR_STATUS,
    LOCAL_BUNDLE_KEY,
    CLIENT_SESSION_KEY,
    ADMIN_BRIDGE_KEY,
    getBeijingNow,
    formatDateCn,
    formatSlotStart,
    formatSlotRange,
    formatDurationFromSlots,
    getVisibleDepots,
    resolveDepotName,
    normalizeSlots,
    summarizeSlotsByStatus,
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
    selectedDay: 'today', // 'today' | 'tomorrow' | 'dayAfter'
    selectedDepot: 'all',
    viewMode: 'cards', // 'cards' | 'matrix'
    countdownTimer: null,
    expandedByDepot: {}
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

  function getEnabledDepots() {
    return getVisibleDepots(state.data);
  }

  function renderDepotFilterBar() {
    const enabledDepots = getEnabledDepots();
    const dateStr = getTargetDateStr(state.selectedDay);
    const daySchedule = state.data && state.data.schedules && state.data.schedules[dateStr];

    // 若当前选中的油库被管理员隐藏了，自动切回“全部油库”
    if (state.selectedDepot !== 'all' && !enabledDepots.some((d) => d.id === state.selectedDepot)) {
      state.selectedDepot = 'all';
    }

    const subtitleEl = document.getElementById('siteSubtitle');
    if (subtitleEl) {
      const names = enabledDepots.map((d) => {
        const customName = daySchedule && daySchedule.depots && daySchedule.depots[d.id] && daySchedule.depots[d.id].name;
        return resolveDepotName(d.id, customName);
      });
      subtitleEl.textContent = names.length
        ? `${names.join(' · ')} ｜ 每半小时档只读查询`
        : '暂无展示中的油库';
    }

    const row = document.getElementById('depotFilterRow');
    if (!row) return;
    const chips = [
      `<button class="filter-chip ${state.selectedDepot === 'all' ? 'active' : ''}" type="button" data-depot="all">全部油库</button>`
    ];
    enabledDepots.forEach((d) => {
      const customName = daySchedule && daySchedule.depots && daySchedule.depots[d.id] && daySchedule.depots[d.id].name;
      chips.push(
        `<button class="filter-chip ${state.selectedDepot === d.id ? 'active' : ''}" type="button" data-depot="${escapeHtml(d.id)}">${escapeHtml(resolveDepotName(d.id, customName))}</button>`
      );
    });
    row.innerHTML = chips.join('');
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
    renderDepotFilterBar();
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
    if (dayKey === 'tomorrow') return getBeijingNow(1).dateStr;
    if (dayKey === 'dayAfter') return getBeijingNow(2).dateStr;
    return getBeijingNow(0).dateStr;
  }

  function updateTabs() {
    const today = getBeijingNow(0);
    const tomorrow = getBeijingNow(1);
    const dayAfter = getBeijingNow(2);
    const schedules = (state.data && state.data.schedules) || {};
    const hasToday = Boolean(schedules[today.dateStr]);
    const hasTomorrow = Boolean(schedules[tomorrow.dateStr]);
    const hasDayAfter = Boolean(schedules[dayAfter.dateStr]);
    const publishTimeText = (state.data && state.data.publishTimeText) || '15:00';

    document.getElementById('dateToday').textContent = `${today.mdStr} ${today.weekday}`;
    document.getElementById('dateTomorrow').textContent = `${tomorrow.mdStr} ${tomorrow.weekday}`;
    document.getElementById('dateDayAfter').textContent = `${dayAfter.mdStr} ${dayAfter.weekday}`;

    const tagToday = document.getElementById('tagToday');
    tagToday.textContent = hasToday ? '已发布' : '待更新';
    tagToday.className = hasToday ? 'tab-mini-tag' : 'tab-mini-tag wait';

    const tagTomorrow = document.getElementById('tagTomorrow');
    tagTomorrow.textContent = hasTomorrow ? '已发布' : `${publishTimeText}发布`;
    tagTomorrow.className = hasTomorrow ? 'tab-mini-tag' : 'tab-mini-tag wait';

    const tagDayAfter = document.getElementById('tagDayAfter');
    tagDayAfter.textContent = hasDayAfter ? '已发布' : '待发布';
    tagDayAfter.className = hasDayAfter ? 'tab-mini-tag' : 'tab-mini-tag wait';

    document.getElementById('tabToday').classList.toggle('day-tab-active', state.selectedDay === 'today');
    document.getElementById('tabTomorrow').classList.toggle('day-tab-active', state.selectedDay === 'tomorrow');
    document.getElementById('tabDayAfter').classList.toggle('day-tab-active', state.selectedDay === 'dayAfter');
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

  function getOverallBadgeForFuel(slots, isToday, nowSlot) {
    const hasNormal = slots.includes('normal');
    const hasWarning = slots.includes('warning');
    const hasStopped = slots.includes('stopped');

    const statusToCardClass = (k) => {
      if (k === 'stopped') return 'status-paused';
      if (k === 'warning') return 'status-limited';
      if (k === 'normal') return 'status-normal';
      return 'status-off';
    };

    if (isToday) {
      const curKey = slots[nowSlot] || 'off';
      const curMeta = HOUR_STATUS[curKey] || HOUR_STATUS.off;
      // 外边框严格反映当前半小时时间段的实时状态（绿/黄/红/灰）
      const cardStatusClass = statusToCardClass(curKey);

      // 右上角徽章保留全天异常警告（如今天有停发/预警，即便当前是绿色时段也保留红/黄提醒）
      if (hasStopped && !hasNormal && !hasWarning) {
        return { label: '全天卸船停发', badgeClass: 'badge-stopped', cardStatusClass, curLabel: curMeta.label };
      }
      if (hasStopped) {
        return {
          label: curKey === 'stopped' ? '当前卸船停发' : '今日有停发',
          badgeClass: 'badge-stopped',
          cardStatusClass,
          curLabel: curMeta.label
        };
      }
      if (hasWarning) {
        return {
          label: curKey === 'warning' ? '当前库存预警' : '今日有预警',
          badgeClass: 'badge-warning',
          cardStatusClass,
          curLabel: curMeta.label
        };
      }
      if (hasNormal) {
        return {
          label: curKey === 'normal' ? '当前正常发货' : '当前非作业',
          badgeClass: curKey === 'normal' ? 'badge-normal' : 'badge-off',
          cardStatusClass,
          curLabel: curMeta.label
        };
      }
      return { label: '全天非作业', badgeClass: 'badge-off', cardStatusClass: 'status-off', curLabel: curMeta.label };
    }

    if (hasStopped && !hasNormal && !hasWarning) {
      return { label: '全天卸船停发', badgeClass: 'badge-stopped', cardStatusClass: 'status-paused', curLabel: '' };
    }
    if (hasStopped) {
      return { label: '部分时段停发', badgeClass: 'badge-stopped', cardStatusClass: 'status-paused', curLabel: '' };
    }
    if (hasWarning) {
      return { label: '部分时段预警', badgeClass: 'badge-warning', cardStatusClass: 'status-limited', curLabel: '' };
    }
    if (hasNormal) {
      return { label: '正常发货', badgeClass: 'badge-normal', cardStatusClass: 'status-normal', curLabel: '' };
    }
    return { label: '全天非作业', badgeClass: 'badge-off', cardStatusClass: 'status-off', curLabel: '' };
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
        <div class="summary-meta">半小时精度 · 发布于 ${escapeHtml(publishedAt)}</div>
      </section>
    `;
  }

  function renderSingleDepotCard(depot, daySchedule, dateStr, isToday, nowSlot, animateWave) {
    const dInfo = (daySchedule.depots && daySchedule.depots[depot.id]) || { name: depot.name, fuels: {} };
    const depotName = resolveDepotName(depot.id, dInfo.name);
    const expandedFuelId = state.expandedByDepot[depot.id] || '';
    const nowRangeLabel = formatSlotRange(nowSlot, nowSlot + 1);

    const buildDetailRows = (sum) => {
      const rows = [];
      if (sum.ranges.normal.length) {
        rows.push(`<div class="range-row"><span class="range-tag t-normal">正常：</span><span>${escapeHtml(sum.ranges.normal.join('、'))}</span></div>`);
      }
      if (sum.ranges.warning.length) {
        rows.push(`<div class="range-row"><span class="range-tag t-warning">预警：</span><span>${escapeHtml(sum.ranges.warning.join('、'))}</span></div>`);
      }
      if (sum.ranges.stopped.length) {
        rows.push(`<div class="range-row"><span class="range-tag t-stopped">停发：</span><span>${escapeHtml(sum.ranges.stopped.join('、'))}</span></div>`);
      }
      if (sum.ranges.off.length && sum.ranges.off.length < SLOT_COUNT) {
        rows.push(`<div class="range-row"><span class="range-tag t-off">非作业：</span><span>${escapeHtml(sum.ranges.off.join('、'))}</span></div>`);
      }
      return rows.join('');
    };

    // 情况 A：该油库有某油品处于「行内放大」状态 -> 严格保持「柴油 | 92#汽油 | 95#汽油」自然顺序
    if (expandedFuelId && FUELS.some((f) => f.id === expandedFuelId)) {
      const mainFuel = FUELS.find((f) => f.id === expandedFuelId);
      const charMap = { normal: '正', warning: '预', stopped: '停', off: '休' };

      const orderedItemsHtml = FUELS.map((fuel) => {
        const fObj = (dInfo.fuels && dInfo.fuels[fuel.id]) || {};
        const slots = normalizeSlots(fObj);

        if (fuel.id === expandedFuelId) {
          const sum = summarizeSlotsByStatus(slots);
          const badge = getOverallBadgeForFuel(slots, isToday, nowSlot);
          const counts = { normal: 0, warning: 0, stopped: 0, off: 0 };
          slots.forEach((k) => {
            counts[k] = (counts[k] || 0) + 1;
          });

          const boxesHtml = slots
            .map((stKey, s) => {
              const stMeta = HOUR_STATUS[stKey] || HOUR_STATUS.off;
              const isNow = isToday && s === nowSlot;
              const isHalf = s % 2 === 1;
              const tip = `${depotName} ${fuel.name} ${formatSlotRange(s, s + 1)} ${stMeta.label}`;
              return `
                <div class="hour-box-item ${isHalf ? 'is-half' : ''} ${isNow ? 'is-now-item' : ''}" style="--i:${s};" title="${escapeHtml(tip)}" data-tip="${escapeHtml(tip)}">
                  <div class="hour-box-square ${stMeta.cellClass} ${isNow ? 'is-now' : ''}">${charMap[stKey] || ''}</div>
                  <div class="hour-box-time">${formatSlotStart(s)}</div>
                </div>
              `;
            })
            .join('');

          return `
            <div class="fuel-item fuel-expanded-main ${badge.cardStatusClass}" data-flip-key="${escapeHtml(depot.id)}:${escapeHtml(fuel.id)}">
              <div class="fuel-top">
                <span class="fuel-badge ${fuel.badgeClass}">${escapeHtml(fuel.name)}</span>
                <div class="fuel-top-right">
                  <span class="status-badge ${badge.badgeClass}">${escapeHtml(badge.label)}</span>
                  <button
                    type="button"
                    class="btn-expand-fuel is-expanded"
                    data-collapse-depot="${escapeHtml(depot.id)}"
                  >还原 ⤡</button>
                </div>
              </div>

              <div class="pickup-time-box" style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px;">
                <div>
                  <div class="pickup-label">${isToday ? `可发油时段（当前 ${nowRangeLabel} · ${escapeHtml(badge.curLabel)}）` : (state.selectedDay === 'dayAfter' ? '后天可发油时段' : '明天可发油时段')}</div>
                  <div class="pickup-value" style="font-size: 15px;">${escapeHtml(sum.dispatchableText)}</div>
                </div>
                <div class="expanded-counts-strip">
                  <span><span class="swatch swatch-normal" style="width:10px;height:10px;vertical-align:-1px;margin-right:3px;"></span>正常 ${formatDurationFromSlots(counts.normal)}</span>
                  <span><span class="swatch swatch-warning" style="width:10px;height:10px;vertical-align:-1px;margin-right:3px;"></span>预警 ${formatDurationFromSlots(counts.warning)}</span>
                  <span><span class="swatch swatch-stopped" style="width:10px;height:10px;vertical-align:-1px;margin-right:3px;"></span>停发 ${formatDurationFromSlots(counts.stopped)}</span>
                  <span><span class="swatch swatch-off" style="width:10px;height:10px;vertical-align:-1px;margin-right:3px;"></span>非作业 ${formatDurationFromSlots(counts.off)}</span>
                </div>
              </div>

              <div class="expanded-24-grid ${animateWave ? 'animate-wave' : ''}">${boxesHtml}</div>

              <div class="range-list">${buildDetailRows(sum)}</div>
              ${fObj.note ? `<div class="fuel-note">备注：${escapeHtml(fObj.note)}</div>` : ''}
            </div>
          `;
        }

        const curKey = isToday
          ? slots[nowSlot] || 'off'
          : slots.includes('stopped')
            ? 'stopped'
            : slots.includes('warning')
              ? 'warning'
              : slots.includes('normal')
                ? 'normal'
                : 'off';

        return `
          <button
            type="button"
            class="fuel-compressed-tab"
            data-flip-key="${escapeHtml(depot.id)}:${escapeHtml(fuel.id)}"
            data-expand-depot="${escapeHtml(depot.id)}"
            data-expand-fuel="${escapeHtml(fuel.id)}"
            title="点击放大查看 ${escapeHtml(depotName)} ${escapeHtml(fuel.name)}"
          >
            <span class="fuel-compressed-dot swatch-${escapeHtml(curKey)}"></span>
            <span class="fuel-compressed-name">${escapeHtml(fuel.name)}</span>
          </button>
        `;
      }).join('');

      return `
        <section class="depot-card" data-depot-card="${escapeHtml(depot.id)}">
          <div class="depot-header">
            <div class="depot-title-wrap">
              <div class="depot-icon">${escapeHtml(depot.short)}</div>
              <div>
                <div class="depot-name">${escapeHtml(depotName)}</div>
                <div class="depot-tag">${escapeHtml(formatDateCn(dateStr))} · 正在放大查看「${escapeHtml(mainFuel.name)}」每半小时时刻表</div>
              </div>
            </div>
            <button
              type="button"
              class="btn-expand-fuel is-expanded"
              data-collapse-depot="${escapeHtml(depot.id)}"
            >还原三列 ⤡</button>
          </div>
          <div class="fuel-list has-expanded">
            ${orderedItemsHtml}
          </div>
        </section>
      `;
    }

    // 情况 B：默认三列并排预览
    const fuelCardsHtml = FUELS.map((fuel) => {
      const fObj = (dInfo.fuels && dInfo.fuels[fuel.id]) || {};
      const slots = normalizeSlots(fObj);
      const sum = summarizeSlotsByStatus(slots);
      const badge = getOverallBadgeForFuel(slots, isToday, nowSlot);

      const cellsHtml = slots
        .map((stKey, s) => {
          const stMeta = HOUR_STATUS[stKey] || HOUR_STATUS.off;
          const isNow = isToday && s === nowSlot;
          const tip = `${depotName} ${fuel.name} ${formatSlotRange(s, s + 1)} ${stMeta.label}`;
          return `<div class="tl-cell ${stMeta.cellClass} ${isNow ? 'is-now' : ''}" title="${escapeHtml(tip)}" data-tip="${escapeHtml(tip)}"></div>`;
        })
        .join('');

      return `
        <div class="fuel-item ${badge.cardStatusClass}" data-flip-key="${escapeHtml(depot.id)}:${escapeHtml(fuel.id)}">
          <div class="fuel-top">
            <span class="fuel-badge ${fuel.badgeClass}">${escapeHtml(fuel.name)}</span>
            <div class="fuel-top-right">
              <span class="status-badge ${badge.badgeClass}">${escapeHtml(badge.label)}</span>
              <button
                type="button"
                class="btn-expand-fuel"
                data-expand-depot="${escapeHtml(depot.id)}"
                data-expand-fuel="${escapeHtml(fuel.id)}"
              >放大 ⤢</button>
            </div>
          </div>

          <div class="pickup-time-box">
            <div class="pickup-label">${isToday ? `可发油时段（当前 ${nowRangeLabel} · ${escapeHtml(badge.curLabel)}）` : (state.selectedDay === 'dayAfter' ? '后天可发油时段' : '明天可发油时段')}</div>
            <div class="pickup-value" style="font-size: 14.5px;">${escapeHtml(sum.dispatchableText)}</div>
          </div>

          <div class="timeline-24-wrap">
            <div class="timeline-24-bar">${cellsHtml}</div>
            <div class="timeline-24-ticks">
              <span>00时</span><span>06时</span><span>12时</span><span>18时</span><span>24时</span>
            </div>
          </div>

          <div class="range-list">${buildDetailRows(sum)}</div>
          ${fObj.note ? `<div class="fuel-note">备注：${escapeHtml(fObj.note)}</div>` : ''}
        </div>
      `;
    }).join('');

    return `
      <section class="depot-card" data-depot-card="${escapeHtml(depot.id)}">
        <div class="depot-header">
          <div class="depot-title-wrap">
            <div class="depot-icon">${escapeHtml(depot.short)}</div>
            <div>
              <div class="depot-name">${escapeHtml(depotName)}</div>
              <div class="depot-tag">${escapeHtml(formatDateCn(dateStr))} · 点任意油品右上角「放大 ⤢」展开半小时方框刻度</div>
            </div>
          </div>
        </div>
        <div class="fuel-list">${fuelCardsHtml}</div>
      </section>
    `;
  }

  function renderCardsView(daySchedule, dateStr, visibleDepots, isToday, nowSlot) {
    return visibleDepots
      .map((depot) => renderSingleDepotCard(depot, daySchedule, dateStr, isToday, nowSlot, false))
      .join('');
  }

  /**
   * FLIP 平滑过渡动画：仅更新被操作的油库卡片
   */
  function animateDepotChange(depotId, updateStateFn) {
    const oldCard = document.querySelector(`[data-depot-card="${depotId}"]`);
    const dateStr = getTargetDateStr(state.selectedDay);
    const schedules = (state.data && state.data.schedules) || {};
    const daySchedule = schedules[dateStr];
    const depot = DEPOTS.find((d) => d.id === depotId);

    if (!oldCard || !daySchedule || !depot) {
      updateStateFn();
      renderMain();
      return;
    }

    const prefersReduced =
      window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const oldHeight = oldCard.offsetHeight;
    const firstRects = {};
    oldCard.querySelectorAll('[data-flip-key]').forEach((el) => {
      firstRects[el.dataset.flipKey] = el.getBoundingClientRect();
    });

    updateStateFn();
    const isToday = state.selectedDay === 'today';
    const nowSlot = getBeijingNow(0).slot;
    const html = renderSingleDepotCard(depot, daySchedule, dateStr, isToday, nowSlot, !prefersReduced);
    const temp = document.createElement('div');
    temp.innerHTML = html.trim();
    const newCard = temp.firstElementChild;
    oldCard.replaceWith(newCard);

    if (prefersReduced) return;

    const newHeight = newCard.offsetHeight;
    const targets = [];
    newCard.querySelectorAll('[data-flip-key]').forEach((el) => {
      const key = el.dataset.flipKey;
      const first = firstRects[key];
      if (!first) return;
      const last = el.getBoundingClientRect();
      if (last.width === 0 || last.height === 0) return;

      const dx = first.left - last.left;
      const dy = first.top - last.top;
      const sx = first.width / last.width;
      const sy = first.height / last.height;
      if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5 && Math.abs(sx - 1) < 0.01 && Math.abs(sy - 1) < 0.01) {
        return;
      }

      el.style.transformOrigin = 'top left';
      el.style.transition = 'none';
      el.style.willChange = 'transform';
      el.style.transform = `translate3d(${dx}px, ${dy}px, 0) scale(${sx}, ${sy})`;
      targets.push(el);
    });

    if (Math.abs(oldHeight - newHeight) > 1) {
      newCard.style.height = `${oldHeight}px`;
      newCard.classList.add('is-animating');
    }

    void newCard.offsetHeight;

    requestAnimationFrame(() => {
      if (Math.abs(oldHeight - newHeight) > 1) {
        newCard.style.height = `${newHeight}px`;
      }
      targets.forEach((el) => {
        el.style.transition = 'transform 0.38s cubic-bezier(0.22, 1, 0.36, 1)';
        el.style.transform = 'translate3d(0, 0, 0) scale(1, 1)';
      });
    });

    setTimeout(() => {
      newCard.classList.remove('is-animating');
      newCard.style.height = '';
      targets.forEach((el) => {
        el.style.transition = '';
        el.style.transform = '';
        el.style.transformOrigin = '';
        el.style.willChange = '';
      });
    }, 430);
  }

  function renderMatrixView(daySchedule, dateStr, visibleDepots, isToday, nowSlot) {
    const topHeaders = visibleDepots
      .map((d) => {
        const dName = resolveDepotName(d.id, daySchedule.depots && daySchedule.depots[d.id] && daySchedule.depots[d.id].name);
        return `<th class="th-depot" colspan="3">${escapeHtml(dName)}</th>`;
      })
      .join('');

    const subHeaders = visibleDepots
      .map(() => FUELS.map((f) => `<th>${escapeHtml(f.name)}</th>`).join(''))
      .join('');

    const rowsHtml = [];
    for (let s = 0; s < SLOT_COUNT; s += 1) {
      const isNow = isToday && s === nowSlot;
      const cells = visibleDepots
        .map((depot) => {
          const dInfo = (daySchedule.depots && daySchedule.depots[depot.id]) || { fuels: {} };
          return FUELS.map((fuel) => {
            const slots = normalizeSlots(dInfo.fuels && dInfo.fuels[fuel.id]);
            const stKey = slots[s] || 'off';
            const stMeta = HOUR_STATUS[stKey] || HOUR_STATUS.off;
            return `<td class="matrix-cell ${stMeta.cellClass}">${escapeHtml(stMeta.short)}</td>`;
          }).join('');
        })
        .join('');

      rowsHtml.push(`
        <tr class="${isNow ? 'row-now' : ''}">
          <td class="col-hour">${formatSlotRange(s, s + 1)}${isNow ? ' ◀' : ''}</td>
          ${cells}
        </tr>
      `);
    }

    return `
      <section class="card" style="padding: 14px;">
        <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:10px; flex-wrap:wrap; gap:6px;">
          <strong style="font-size:15px;">${escapeHtml(formatDateCn(dateStr))} · 48 档半小时发货总表</strong>
          <span class="summary-meta">左右滑动查看全部已展示油库</span>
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
    const enabledDepots = getEnabledDepots();

    if (enabledDepots.length === 0) {
      container.innerHTML = `
        <div class="card pending-card">
          <div class="pending-icon">库</div>
          <h2 class="pending-title">当前暂无开放展示的油库</h2>
          <p class="pending-desc">管理员暂未开启任何油库的展示权限，请稍后再查看或联系负责人。</p>
        </div>
      `;
      return;
    }

    if (!daySchedule) {
      if (state.selectedDay === 'tomorrow') {
        const namesText = enabledDepots.map((d) => d.name).join('、');
        container.innerHTML = `
          <div class="card pending-card">
            <div class="pending-icon">时</div>
            <h2 class="pending-title">明天（${escapeHtml(formatDateCn(dateStr))}）提货时间暂未发布</h2>
            <p class="pending-desc">
              ${escapeHtml(namesText)}次日排班将于每日北京时间 <strong>${escapeHtml(publishTimeText)}</strong> 准时自动发布。
            </p>
            <div class="countdown-pill" id="countdownPill">${escapeHtml(computeCountdownTo1500())}</div>
          </div>
        `;
        state.countdownTimer = setInterval(() => {
          const pill = document.getElementById('countdownPill');
          if (pill) pill.textContent = computeCountdownTo1500();
        }, 1000);
      } else if (state.selectedDay === 'dayAfter') {
        container.innerHTML = `
          <div class="card pending-card">
            <div class="pending-icon">预</div>
            <h2 class="pending-title">后天（${escapeHtml(formatDateCn(dateStr))}）提货时间暂未发布</h2>
            <p class="pending-desc">管理员发布后天排班计划后，将在此第一时间开放查询。</p>
          </div>
        `;
      } else {
        container.innerHTML = `
          <div class="card pending-card">
            <div class="pending-icon">查</div>
            <h2 class="pending-title">今天（${escapeHtml(formatDateCn(dateStr))}）发货数据暂未录入</h2>
            <p class="pending-desc">请联系调度负责人更新当日排班，或点击右上角刷新重试。</p>
          </div>
        `;
      }
      return;
    }

    const isToday = state.selectedDay === 'today';
    const nowSlot = getBeijingNow(0).slot;
    const visibleDepots =
      state.selectedDepot === 'all'
        ? enabledDepots
        : enabledDepots.filter((d) => d.id === state.selectedDepot);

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
      parts.push(renderMatrixView(daySchedule, dateStr, visibleDepots, isToday, nowSlot));
    } else {
      parts.push(renderCardsView(daySchedule, dateStr, visibleDepots, isToday, nowSlot));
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

      // 非阻塞上报本次访问会话（同 IP 10 分钟内自动去重）
      if (window.OilAnalytics && window.OilAnalytics.recordPageVisit) {
        window.OilAnalytics.recordPageVisit({
          analyticsEndpoint: (state.bundle && state.bundle.analyticsEndpoint) || '',
          clientName: state.clientName,
          role: state.role,
          page: 'index'
        });
      }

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
      renderDepotFilterBar();
      renderMain();
    });

    document.getElementById('tabTomorrow').addEventListener('click', () => {
      state.selectedDay = 'tomorrow';
      updateTabs();
      renderDepotFilterBar();
      renderMain();
    });

    document.getElementById('tabDayAfter').addEventListener('click', () => {
      state.selectedDay = 'dayAfter';
      updateTabs();
      renderDepotFilterBar();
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

    // 行内放大 / 切换两侧压缩油品 / 还原三列（FLIP 平滑过渡动画）
    document.getElementById('mainContent').addEventListener('click', (e) => {
      const expandBtn = e.target.closest('[data-expand-depot]');
      if (expandBtn) {
        const dId = expandBtn.dataset.expandDepot;
        const fId = expandBtn.dataset.expandFuel;
        animateDepotChange(dId, () => {
          state.expandedByDepot[dId] = fId;
        });
        return;
      }

      const collapseBtn = e.target.closest('[data-collapse-depot]');
      if (collapseBtn) {
        const dId = collapseBtn.dataset.collapseDepot;
        animateDepotChange(dId, () => {
          delete state.expandedByDepot[dId];
        });
        return;
      }

      const tipEl = e.target.closest('[data-tip]');
      if (tipEl && tipEl.dataset.tip) {
        showToast(tipEl.dataset.tip);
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

      // 页面打开即记录访问（10分钟内若完成登录会自动补充客户名，不会重复计数）
      if (window.OilAnalytics && window.OilAnalytics.recordPageVisit) {
        window.OilAnalytics.recordPageVisit({
          analyticsEndpoint: (state.bundle && state.bundle.analyticsEndpoint) || '',
          clientName: '',
          role: 'guest',
          page: 'index'
        });
      }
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
