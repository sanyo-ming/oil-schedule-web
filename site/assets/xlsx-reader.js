/**
 * 零依赖纯前端 .xlsx 解析器（支持解析单元格背景填充色、图例自动映射、日期序列号、24小时分时段矩阵）
 * 适配《工作簿2.xlsx》结构：
 * - A1: 日期（Excel 序列号如 46375 或文本日期）
 * - 第 1 行: 油库名称（宁波海能库 / 太仓阳鸿库 / 杭州梁运库）
 * - 第 2 行: 油品（柴油 / 92#汽油 / 95#汽油）
 * - 第 3~26 行: 0:00-1:00 至 23:00-24:00（通过单元格底色表示状态）
 * - 第 27~30 行: 颜色图例（正常发货 / 可发库存预警 / 卸船停发 / 非作业时间）
 */
(function (root) {
  const decoder = new TextDecoder('utf-8');

  async function inflateRaw(compressedBytes) {
    if (typeof DecompressionStream === 'undefined') {
      throw new Error('当前浏览器版本过旧，不支持原生解压 .xlsx（请使用 Chrome/Edge/Safari 最新版）');
    }
    const ds = new DecompressionStream('deflate-raw');
    const writer = ds.writable.getWriter();
    writer.write(compressedBytes);
    writer.close();

    const chunks = [];
    const reader = ds.readable.getReader();
    let total = 0;
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      chunks.push(value);
      total += value.byteLength;
    }
    const out = new Uint8Array(total);
    let offset = 0;
    for (const c of chunks) {
      out.set(c, offset);
      offset += c.byteLength;
    }
    return out;
  }

  /**
   * 轻量 ZIP 解压：从 End of Central Directory (EOCD) 解析所有条目，兼容带 Data Descriptor 的 Excel 文件
   */
  async function unzipXlsx(arrayBuffer) {
    const bytes = new Uint8Array(arrayBuffer);
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

    // 从末尾查找 EOCD 签名 0x06054b50
    let eocdOffset = -1;
    const minOffset = Math.max(0, bytes.length - 65557);
    for (let i = bytes.length - 22; i >= minOffset; i -= 1) {
      if (view.getUint32(i, true) === 0x06054b50) {
        eocdOffset = i;
        break;
      }
    }
    if (eocdOffset < 0) {
      throw new Error('不是有效的 .xlsx 文件（未找到 ZIP 目录尾）');
    }

    const totalEntries = view.getUint16(eocdOffset + 10, true);
    const cdOffset = view.getUint32(eocdOffset + 16, true);

    const files = {};
    let ptr = cdOffset;

    for (let idx = 0; idx < totalEntries; idx += 1) {
      if (view.getUint32(ptr, true) !== 0x02014b50) break;
      const compression = view.getUint16(ptr + 10, true);
      const compSize = view.getUint32(ptr + 20, true);
      const nameLen = view.getUint16(ptr + 28, true);
      const extraLen = view.getUint16(ptr + 30, true);
      const commentLen = view.getUint16(ptr + 32, true);
      const localHeaderOffset = view.getUint32(ptr + 42, true);

      const fileName = decoder.decode(bytes.subarray(ptr + 46, ptr + 46 + nameLen));
      ptr += 46 + nameLen + extraLen + commentLen;

      // 只解压我们需要的 XML 文件
      if (
        !fileName.endsWith('.xml') &&
        !fileName.endsWith('.rels')
      ) {
        continue;
      }

      if (view.getUint32(localHeaderOffset, true) !== 0x04034b50) continue;
      const lhNameLen = view.getUint16(localHeaderOffset + 26, true);
      const lhExtraLen = view.getUint16(localHeaderOffset + 28, true);
      const dataStart = localHeaderOffset + 30 + lhNameLen + lhExtraLen;
      const rawSlice = bytes.subarray(dataStart, dataStart + compSize);

      let outBytes;
      if (compression === 0) {
        outBytes = rawSlice;
      } else if (compression === 8) {
        outBytes = await inflateRaw(rawSlice);
      } else {
        continue;
      }
      files[fileName] = decoder.decode(outBytes);
    }

    return files;
  }

  function decodeXmlEntities(str) {
    return String(str || '')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"')
      .replace(/&apos;/g, "'")
      .replace(/&amp;/g, '&');
  }

  function parseAttrs(attrStr) {
    const attrs = {};
    const re = /([a-zA-Z0-9_:-]+)\s*=\s*"([^"]*)"/g;
    let m;
    while ((m = re.exec(attrStr || '')) !== null) {
      attrs[m[1]] = decodeXmlEntities(m[2]);
    }
    return attrs;
  }

  function colLettersToIndex(letters) {
    let num = 0;
    const up = String(letters || '').toUpperCase();
    for (let i = 0; i < up.length; i += 1) {
      num = num * 26 + (up.charCodeAt(i) - 64);
    }
    return num; // 1-based (A=1, B=2...)
  }

  function parseSharedStrings(xml) {
    if (!xml) return [];
    const list = [];
    const siRe = /<si\b[^>]*>([\s\S]*?)<\/si>/g;
    let m;
    while ((m = siRe.exec(xml)) !== null) {
      const tRe = /<t\b[^>]*>([\s\S]*?)<\/t>/g;
      let text = '';
      let tm;
      while ((tm = tRe.exec(m[1])) !== null) {
        text += decodeXmlEntities(tm[1]);
      }
      list.push(text);
    }
    return list;
  }

  function normalizeRgb(rgb) {
    const clean = String(rgb || '').trim().toUpperCase();
    if (clean.length === 8) return clean.slice(2); // 去掉前2位 Alpha FF
    if (clean.length === 6) return clean;
    return clean;
  }

  function parseStyles(xml) {
    const fills = [];
    const xfFillIds = [];
    if (!xml) return { fills, xfFillIds };

    const fillsMatch = xml.match(/<fills\b[^>]*>([\s\S]*?)<\/fills>/);
    if (fillsMatch) {
      const fillRe = /<fill\b[^>]*>([\s\S]*?)<\/fill>/g;
      let m;
      while ((m = fillRe.exec(fillsMatch[1])) !== null) {
        const inner = m[1];
        const pfMatch = inner.match(/<patternFill\b([^>]*)>/);
        const pfAttrs = pfMatch ? parseAttrs(pfMatch[1]) : {};
        const patternType = pfAttrs.patternType || 'none';
        const fgMatch = inner.match(/<fgColor\b([^>]*)\/?>/);
        const fgAttrs = fgMatch ? parseAttrs(fgMatch[1]) : {};

        let sig = 'none';
        if (patternType !== 'none' && patternType !== 'gray125') {
          if (fgAttrs.rgb) {
            sig = `rgb:${normalizeRgb(fgAttrs.rgb)}`;
          } else if (fgAttrs.theme !== undefined) {
            const tint = fgAttrs.tint ? Number(fgAttrs.tint).toFixed(2) : '0.00';
            sig = `theme:${fgAttrs.theme}:${tint}`;
          } else if (fgAttrs.indexed !== undefined) {
            sig = `idx:${fgAttrs.indexed}`;
          }
        }
        fills.push({ patternType, fgAttrs, sig });
      }
    }

    const xfsMatch = xml.match(/<cellXfs\b[^>]*>([\s\S]*?)<\/cellXfs>/);
    if (xfsMatch) {
      const xfRe = /<xf\b([^>]*?)(?:\/>|>[\s\S]*?<\/xf>)/g;
      let m;
      while ((m = xfRe.exec(xfsMatch[1])) !== null) {
        const attrs = parseAttrs(m[1]);
        xfFillIds.push(Number(attrs.fillId || 0));
      }
    }

    return { fills, xfFillIds };
  }

  function parseWorksheetCells(xml, sharedStrings, styles) {
    const grid = {}; // grid[row][col] = { value, fillSig }
    const cellRe = /<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g;
    let m;

    while ((m = cellRe.exec(xml)) !== null) {
      const attrs = parseAttrs(m[1]);
      const inner = m[2] || '';
      const ref = attrs.r || '';
      const refMatch = ref.match(/^([A-Z]+)(\d+)$/i);
      if (!refMatch) continue;

      const col = colLettersToIndex(refMatch[1]);
      const row = Number(refMatch[2]);
      const type = attrs.t || '';
      const styleIdx = attrs.s !== undefined ? Number(attrs.s) : 0;

      let value = '';
      if (type === 's') {
        const vMatch = inner.match(/<v>([\s\S]*?)<\/v>/);
        if (vMatch) {
          value = sharedStrings[Number(vMatch[1])] ?? '';
        }
      } else if (type === 'inlineStr') {
        const tRe = /<t\b[^>]*>([\s\S]*?)<\/t>/g;
        let tm;
        while ((tm = tRe.exec(inner)) !== null) {
          value += decodeXmlEntities(tm[1]);
        }
      } else {
        const vMatch = inner.match(/<v>([\s\S]*?)<\/v>/);
        if (vMatch) {
          value = decodeXmlEntities(vMatch[1]);
        }
      }

      const fillId = styles.xfFillIds[styleIdx] || 0;
      const fillObj = styles.fills[fillId] || { sig: 'none' };

      if (!grid[row]) grid[row] = {};
      grid[row][col] = {
        value: String(value || '').trim(),
        fillSig: fillObj.sig
      };
    }

    return grid;
  }

  function parseExcelDate(rawVal) {
    const s = String(rawVal || '').trim();
    if (!s) return '';

    // 1. Excel 序列号（例如 46375 -> 2026-12-19）
    if (/^\d{5}(\.\d+)?$/.test(s)) {
      const serial = Math.floor(Number(s));
      const baseUtc = Date.UTC(1899, 11, 30);
      const d = new Date(baseUtc + serial * 86400000);
      const y = d.getUTCFullYear();
      const m = String(d.getUTCMonth() + 1).padStart(2, '0');
      const day = String(d.getUTCDate()).padStart(2, '0');
      return `${y}-${m}-${day}`;
    }

    // 2. YYYY-MM-DD 或 YYYY/MM/DD
    const ymd = s.match(/(\d{4})[-/.年](\d{1,2})[-/.月](\d{1,2})/);
    if (ymd) {
      return `${ymd[1]}-${String(Number(ymd[2])).padStart(2, '0')}-${String(Number(ymd[3])).padStart(2, '0')}`;
    }

    return '';
  }

  function classifyLegendText(text) {
    const s = String(text || '').trim();
    if (!s) return '';
    if (s.includes('正常')) return 'normal';
    if (s.includes('预警') || s.includes('限量') || s.includes('紧张')) return 'warning';
    if (s.includes('停发') || s.includes('卸船') || s.includes('暂停') || s.includes('缺货')) return 'stopped';
    if (s.includes('非作业') || s.includes('休息') || s.includes('闭库')) return 'off';
    return '';
  }

  function classifyFillFallback(sig) {
    if (!sig || sig === 'none') return 'off';
    if (sig.startsWith('theme:0:')) return 'off';
    if (sig.startsWith('rgb:')) {
      const hex = sig.slice(4);
      if (hex.length === 6) {
        const r = parseInt(hex.slice(0, 2), 16);
        const g = parseInt(hex.slice(2, 4), 16);
        const b = parseInt(hex.slice(4, 6), 16);
        // 灰色系（R/G/B 相近）
        const max = Math.max(r, g, b);
        const min = Math.min(r, g, b);
        if (max - min < 35) return 'off';
        // 红色系
        if (r > 180 && g < 110 && b < 110) return 'stopped';
        // 黄色/橙色系
        if (r > 180 && g > 150 && b < 120) return 'warning';
        // 绿色系
        if (g >= r && g > 120) return 'normal';
      }
    }
    return 'off';
  }

  function matchDepotId(headerText, fallbackIndex) {
    const s = String(headerText || '');
    if (s.includes('宁波')) return 'ningbo';
    if (s.includes('太仓')) return 'taicang';
    if (s.includes('杭州')) return 'hangzhou';
    if (s.includes('台州')) return 'taizhou';
    return ['ningbo', 'taicang', 'hangzhou', 'taizhou'][fallbackIndex] || `depot_${fallbackIndex}`;
  }

  function matchFuelId(fuelText, fallbackIndex) {
    const s = String(fuelText || '');
    if (s.includes('柴')) return 'diesel';
    if (s.includes('92')) return 'gas92';
    if (s.includes('95')) return 'gas95';
    return ['diesel', 'gas92', 'gas95'][fallbackIndex] || `fuel_${fallbackIndex}`;
  }

  /**
   * 主入口：输入 ArrayBuffer，返回标准化的单日 24 小时排班对象
   */
  async function parseExcelArrayBuffer(arrayBuffer) {
    const files = await unzipXlsx(arrayBuffer);
    const sharedStrings = parseSharedStrings(files['xl/sharedStrings.xml']);
    const styles = parseStyles(files['xl/styles.xml']);

    // 查找第一个 worksheet
    const sheetKey =
      files['xl/worksheets/sheet1.xml']
        ? 'xl/worksheets/sheet1.xml'
        : Object.keys(files)
            .filter((k) => /^xl\/worksheets\/sheet\d+\.xml$/i.test(k))
            .sort()[0];

    if (!sheetKey) {
      throw new Error('Excel 文件中未找到工作表');
    }

    const grid = parseWorksheetCells(files[sheetKey], sharedStrings, styles);
    const allRowNums = Object.keys(grid).map(Number).sort((a, b) => a - b);

    // 1. 解析日期（A1 或 A2）
    const dateStr =
      parseExcelDate(grid[1] && grid[1][1] && grid[1][1].value) ||
      parseExcelDate(grid[2] && grid[2][1] && grid[2][1].value) ||
      '';

    // 2. 自动读取图例（查找包含“正常发货 / 可发库存预警 / 卸船停发 / 非作业时间”的行）
    const fillToStatus = {};
    for (const r of allRowNums) {
      const colA = grid[r][1];
      const colB = grid[r][2];
      const statusFromB = colB ? classifyLegendText(colB.value) : '';
      if (statusFromB && colA && colA.fillSig && colA.fillSig !== 'none') {
        fillToStatus[colA.fillSig] = statusFromB;
      }
      const statusFromA = colA ? classifyLegendText(colA.value) : '';
      if (statusFromA && colA.fillSig && colA.fillSig !== 'none') {
        fillToStatus[colA.fillSig] = statusFromA;
      }
    }

    // 3. 解析列映射（第 1 行合并的油库名 + 第 2 行的油品名）
    const colMappings = [];
    let currentDepotText = '';
    let depotGroupIdx = -1;
    const depotNames = {
      ningbo: '宁波海能库',
      taicang: '太仓阳鸿库',
      hangzhou: '杭州梁运库',
      taizhou: '台州远洲库'
    };

    for (let c = 2; c <= 20; c += 1) {
      const topVal = grid[1] && grid[1][c] ? grid[1][c].value : '';
      const fuelVal = grid[2] && grid[2][c] ? grid[2][c].value : '';
      if (topVal) {
        currentDepotText = topVal;
        depotGroupIdx += 1;
      }
      if (!fuelVal) continue;
      const depotId = matchDepotId(currentDepotText, Math.max(0, depotGroupIdx));
      if (currentDepotText) depotNames[depotId] = currentDepotText;
      const fuelId = matchFuelId(fuelVal, (c - 2) % 3);
      colMappings.push({ col: c, depotId, fuelId, depotName: depotNames[depotId] });
    }

    if (colMappings.length === 0) {
      throw new Error('未识别到油库和油品表头（请确保第1行为油库名、第2行为柴油/92#汽油/95#汽油）');
    }

    // 4. 初始化 4 库 × 3 油品的 48 个半小时数组
    const makeEmptyFuels = () => ({
      diesel: { slots: new Array(48).fill('off'), note: '' },
      gas92: { slots: new Array(48).fill('off'), note: '' },
      gas95: { slots: new Array(48).fill('off'), note: '' }
    });
    const depots = {
      ningbo: { name: depotNames.ningbo, fuels: makeEmptyFuels() },
      taicang: { name: depotNames.taicang, fuels: makeEmptyFuels() },
      hangzhou: { name: depotNames.hangzhou, fuels: makeEmptyFuels() },
      taizhou: { name: depotNames.taizhou, fuels: makeEmptyFuels() }
    };

    // 5. 解析时段行：同时兼容 48 行半小时表（0:00-0:30 ~ 23:30-24:00）和 24 行整小时表（0:00-1:00 ~ 23:00-24:00）
    let parsedSlotRows = 0;
    const matchedDepotIds = Array.from(new Set(colMappings.map((m) => m.depotId)));

    for (const r of allRowNums) {
      const label = grid[r][1] ? grid[r][1].value : '';
      const tm = label.match(/^(\d{1,2})\s*[:：]\s*(\d{2})\s*[-~—至]\s*(\d{1,2})\s*[:：]\s*(\d{2})/);
      if (!tm) continue;

      const startMins = Number(tm[1]) * 60 + Number(tm[2]);
      const endMins = Number(tm[3]) * 60 + Number(tm[4]);
      if (startMins < 0 || startMins >= 1440 || endMins <= startMins) continue;

      const startSlot = Math.floor(startMins / 30);
      const endSlot = Math.min(48, Math.max(startSlot + 1, Math.ceil(endMins / 30)));
      parsedSlotRows += 1;

      for (const mapping of colMappings) {
        const cell = grid[r][mapping.col];
        const sig = cell ? cell.fillSig : 'none';
        const status = fillToStatus[sig] || classifyFillFallback(sig);
        const targetFuel =
          depots[mapping.depotId] && depots[mapping.depotId].fuels[mapping.fuelId];
        if (targetFuel) {
          for (let s = startSlot; s < endSlot; s += 1) {
            targetFuel.slots[s] = status;
          }
        }
      }
    }

    if (parsedSlotRows === 0) {
      throw new Error('未识别到时间段行（支持 0:00-0:30 半小时表 或 0:00-1:00 整小时表）');
    }

    return {
      date: dateStr,
      publishedAt: '',
      announcement: '',
      depots,
      _meta: {
        parsedHourRows: parsedSlotRows,
        columnsMatched: colMappings.length,
        legendMatched: Object.keys(fillToStatus).length,
        matchedDepotIds
      }
    };
  }

  const api = { parseExcelArrayBuffer };
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  } else {
    root.OilXlsxReader = api;
  }
})(typeof window !== 'undefined' ? window : globalThis);
