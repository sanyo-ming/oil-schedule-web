/**
 * 零依赖纯前端文档解析器：支持 .docx (Word) 与 .txt (自动兼容 UTF-8 / GBK 中文编码)
 * 用于管理员上传通知文件后自动提取标题与正文段落
 */
(function (root) {
  const utf8Decoder = new TextDecoder('utf-8');

  async function inflateRaw(compressedBytes) {
    if (typeof DecompressionStream === 'undefined') {
      throw new Error('当前浏览器版本过旧，不支持解压 .docx，请升级浏览器或改用粘贴正文');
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

  async function extractEntryFromZip(arrayBuffer, targetEntryName) {
    const bytes = new Uint8Array(arrayBuffer);
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

    let eocdOffset = -1;
    const minOffset = Math.max(0, bytes.length - 65557);
    for (let i = bytes.length - 22; i >= minOffset; i -= 1) {
      if (view.getUint32(i, true) === 0x06054b50) {
        eocdOffset = i;
        break;
      }
    }
    if (eocdOffset < 0) {
      throw new Error('不是有效的 .docx 文件（如果您上传的是老版本 .doc，请在 Word 中“另存为 .docx”或直接复制正文粘贴）');
    }

    const totalEntries = view.getUint16(eocdOffset + 10, true);
    const cdOffset = view.getUint32(eocdOffset + 16, true);
    let ptr = cdOffset;

    for (let idx = 0; idx < totalEntries; idx += 1) {
      if (view.getUint32(ptr, true) !== 0x02014b50) break;
      const compression = view.getUint16(ptr + 10, true);
      const compSize = view.getUint32(ptr + 20, true);
      const nameLen = view.getUint16(ptr + 28, true);
      const extraLen = view.getUint16(ptr + 30, true);
      const commentLen = view.getUint16(ptr + 32, true);
      const localHeaderOffset = view.getUint32(ptr + 42, true);

      const fileName = utf8Decoder.decode(bytes.subarray(ptr + 46, ptr + 46 + nameLen));
      ptr += 46 + nameLen + extraLen + commentLen;

      if (fileName !== targetEntryName) continue;
      if (view.getUint32(localHeaderOffset, true) !== 0x04034b50) {
        throw new Error('DOCX 内部结构损坏');
      }
      const lhNameLen = view.getUint16(localHeaderOffset + 26, true);
      const lhExtraLen = view.getUint16(localHeaderOffset + 28, true);
      const dataStart = localHeaderOffset + 30 + lhNameLen + lhExtraLen;
      const rawSlice = bytes.subarray(dataStart, dataStart + compSize);

      if (compression === 0) return utf8Decoder.decode(rawSlice);
      if (compression === 8) return utf8Decoder.decode(await inflateRaw(rawSlice));
      throw new Error(`不支持的 ZIP 压缩方式: ${compression}`);
    }

    throw new Error(`DOCX 中未找到 ${targetEntryName}`);
  }

  function decodeXmlEntities(str) {
    return String(str || '')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"')
      .replace(/&apos;/g, "'")
      .replace(/&amp;/g, '&');
  }

  /**
   * 解析 Word document.xml，按段落还原文字与换行
   */
  function extractTextFromWordXml(xml) {
    const paragraphs = [];
    const pRe = /<w:p\b[^>]*>([\s\S]*?)<\/w:p>/g;
    let pm;

    while ((pm = pRe.exec(xml)) !== null) {
      const pInner = pm[1];
      // 提取段落内所有的文字节点 <w:t>、制表符 <w:tab/>、软回车 <w:br/>
      const tokenRe = /<w:t\b[^>]*>([\s\S]*?)<\/w:t>|<w:tab\b[^>]*\/>|<w:br\b[^>]*\/>/g;
      let line = '';
      let tm;
      while ((tm = tokenRe.exec(pInner)) !== null) {
        if (tm[1] !== undefined) {
          line += decodeXmlEntities(tm[1]);
        } else if (tm[0].startsWith('<w:tab')) {
          line += '    ';
        } else if (tm[0].startsWith('<w:br')) {
          line += '\n';
        }
      }
      paragraphs.push(line.replace(/[ \t]+$/g, ''));
    }

    // 合并多余连续空行，保留清晰段落层次
    return paragraphs
      .join('\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
  }

  /**
   * 读取 TXT 字节流，优先 UTF-8（含 BOM），失败则自动回退 GB18030/GBK
   */
  function decodeTxtBuffer(arrayBuffer) {
    const bytes = new Uint8Array(arrayBuffer);
    try {
      const strictUtf8 = new TextDecoder('utf-8', { fatal: true });
      return strictUtf8.decode(bytes).replace(/^\uFEFF/, '');
    } catch (e) {
      try {
        const gbk = new TextDecoder('gb18030');
        return gbk.decode(bytes);
      } catch (e2) {
        return utf8Decoder.decode(bytes).replace(/^\uFEFF/, '');
      }
    }
  }

  function inferTitleFromFileName(fileName) {
    return String(fileName || '')
      .replace(/\.(docx|doc|txt)$/i, '')
      .trim();
  }

  /**
   * 主入口：支持 .docx 和 .txt，返回 { title, content, fileName }
   */
  async function parseNoticeDocument(arrayBuffer, fileName) {
    const lower = String(fileName || '').toLowerCase();
    let content = '';

    if (lower.endsWith('.txt')) {
      content = decodeTxtBuffer(arrayBuffer).replace(/\r\n/g, '\n').replace(/\r/g, '\n').trim();
    } else if (lower.endsWith('.docx')) {
      const docXml = await extractEntryFromZip(arrayBuffer, 'word/document.xml');
      content = extractTextFromWordXml(docXml);
    } else if (lower.endsWith('.doc')) {
      throw new Error('暂不支持旧版二进制 .doc 格式。请在 Word/WPS 中选择「另存为 .docx」或「另存为 .txt」后导入，或直接复制文字粘贴。');
    } else {
      throw new Error('仅支持上传 Word（.docx）或文本文件（.txt）');
    }

    if (!content) {
      throw new Error('文件中未提取到文字内容');
    }

    // 默认用文件名做标题；若正文第一行较短也可供管理员微调
    const title = inferTitleFromFileName(fileName) || '调度通知';
    return { title, content, fileName };
  }

  const api = { parseNoticeDocument };
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  } else {
    root.OilDocReader = api;
  }
})(typeof window !== 'undefined' ? window : globalThis);
