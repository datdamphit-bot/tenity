/* Nhập câu hỏi từ văn bản / file Word (.docx) / ảnh (OCR) → danh sách câu hỏi để soạn lại */
(function (global) {
  'use strict';
  const uid = () => 'q' + Math.random().toString(36).slice(2, 8);
  const LET = 'ABCDEFGH';

  // Chuyển HTML từ Word thành văn bản có đánh dấu: <u>x</u> → __x__, <b>x</b> → **x**
  function htmlToMarked(html) {
    return String(html)
      .replace(/<\/(p|div|li|h\d|tr)>/gi, '\n').replace(/<br\s*\/?>/gi, '\n')
      .replace(/<u>([\s\S]*?)<\/u>/gi, '__$1__').replace(/<(strong|b)>([\s\S]*?)<\/(strong|b)>/gi, '**$2**')
      .replace(/<[^>]+>/g, '')
      .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'")
      .replace(/\*\*\s*\*\*/g, '').replace(/__\s*__/g, '').replace(/\n{3,}/g, '\n\n');
  }

  function splitInlineOptions(line) {
    // "A. go B. goes C. going D. gone" trên cùng một dòng
    const re = /(?:^|\s)([A-H])[.)]\s+/g; const marks = []; let m;
    while ((m = re.exec(line))) marks.push({ i: m.index + (m[0].length - m[0].trimStart().length), key: m[1], end: re.lastIndex });
    if (marks.length < 2 || marks[0].key !== 'A') return null;
    return marks.map((mk, k) => line.slice(mk.end, k + 1 < marks.length ? marks[k + 1].i : undefined).trim());
  }

  function parseKeyLine(text) {
    const map = {}; const re = /(\d{1,3})\s*[.\-:)]?\s*([A-H])\b/g; let m;
    while ((m = re.exec(text))) map[Number(m[1])] = LET.indexOf(m[2]);
    return map;
  }

  function parseText(raw) {
    const text = String(raw || '').replace(/\r/g, '').replace(/ /g, ' ');
    const lines = text.split('\n');
    // tách phần "Đáp án" cuối bài (bảng đáp án 1.A 2.B …)
    let keyMap = {}; let bodyLines = lines;
    const ki = lines.findIndex((l) => /^\s*(answer\s*key|answers?|đáp\s*án|key)\s*[:：]?\s*$/i.test(l));
    if (ki >= 0) { keyMap = parseKeyLine(lines.slice(ki + 1).join(' ')); bodyLines = lines.slice(0, ki); }

    const blocks = []; let cur = null;
    bodyLines.forEach((ln) => {
      const m = /^\s*(?:câu|question|q)?\s*(\d{1,3})\s*[.):]\s+(.*)$/i.exec(ln);
      if (m) { cur = { no: Number(m[1]), lines: [m[2]] }; blocks.push(cur); }
      else if (cur && ln.trim()) cur.lines.push(ln.trim());
    });

    const out = [];
    blocks.forEach((b) => {
      let prompt = [], options = [], answerLetter = null, answerText = null, explain = [], inExplain = false;
      b.lines.forEach((ln) => {
        let mm;
        if ((mm = /^(?:answer|đáp\s*án|đ\/?a|key)\s*[:：\-]\s*(.+)$/i.exec(ln))) {
          const v = mm[1].trim(); const l = /^([A-H])\b/.exec(v);
          if (l) answerLetter = LET.indexOf(l[1]); else answerText = v; inExplain = false; return;
        }
        if ((mm = /^(?:explain|explanation|giải\s*thích|gt)\s*[:：\-]\s*(.*)$/i.exec(ln))) { explain.push(mm[1]); inExplain = true; return; }
        if (inExplain) { explain.push(ln); return; }
        const inline = splitInlineOptions(ln);
        if (inline) { options.push(...inline); return; }
        if ((mm = /^([A-H])\s*[.)]\s+(.*)$/.exec(ln))) { options.push(mm[2].trim()); return; }
        if (options.length) options[options.length - 1] += ' ' + ln; else prompt.push(ln);
      });
      let promptText = prompt.join(' ').trim();
      // đáp án bằng chữ đậm (**…**) trong Word
      if (answerLetter === null && options.length) {
        const bold = options.map((o, i) => (/\*\*.+\*\*/.test(o) ? i : -1)).filter((i) => i >= 0);
        if (bold.length === 1) answerLetter = bold[0];
      }
      options = options.map((o) => o.replace(/\*\*/g, ''));
      if (answerLetter === null && keyMap[b.no] !== undefined) answerLetter = keyMap[b.no];
      const q = { id: uid(), _review: true, explain: explain.join(' ').trim() };
      if (options.length >= 2) {
        const isPron = /pronounced differently|underlined part|phát âm|stress|trọng âm/i.test(promptText);
        Object.assign(q, { type: isPron ? 'pron' : 'mcq', prompt: promptText, options, answer: answerLetter == null ? 0 : answerLetter });
        if (answerLetter == null) q._missing = true;
      } else {
        // không có lựa chọn → điền từ
        let tx = promptText; const ans = answerText || (keyMap[b.no] !== undefined ? '' : '');
        const hasGap = /_{2,}|…{1,}|\.{4,}/.test(tx);
        if (hasGap && ans) { let used = false; tx = tx.replace(/_{2,}|…+|\.{4,}/, () => { used = true; return '{{' + ans.replace(/\s*[;/]\s*/g, '|') + '}}'; }); if (!used) tx += ' {{' + ans + '}}'; }
        else if (ans) tx = tx + ' {{' + ans.replace(/\s*[;/]\s*/g, '|') + '}}';
        else tx = tx.replace(/_{2,}|…+|\.{4,}/g, '{{???}}');
        Object.assign(q, { type: 'fill', prompt: '', text: tx, bank: '' });
        if (!ans) q._missing = true;
      }
      out.push(q);
    });
    return out;
  }

  /* ---- Đọc file ---- */
  function loadScript(src) {
    return new Promise((res, rej) => {
      if (document.querySelector('script[data-lib="' + src + '"]')) return res();
      const s = document.createElement('script'); s.src = src; s.dataset.lib = src; s.onload = res; s.onerror = () => rej(new Error('Không tải được thư viện: ' + src)); document.head.appendChild(s);
    });
  }
  async function docxToText(file) {
    await loadScript('https://cdnjs.cloudflare.com/ajax/libs/mammoth/1.6.0/mammoth.browser.min.js');
    const buf = await file.arrayBuffer();
    const r = await global.mammoth.convertToHtml({ arrayBuffer: buf });
    return htmlToMarked(r.value);
  }
  async function imageToText(file, onProgress) {
    await loadScript('https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js');
    const r = await global.Tesseract.recognize(file, 'eng', { logger: (m) => { if (onProgress && m.status === 'recognizing text') onProgress(Math.round(m.progress * 100)); } });
    return r.data.text;
  }

  const FORMAT_HELP = [
    '1. She ___ to school every day.',
    'A. go   B. goes   C. going   D. gone',
    'Answer: B',
    'Explain: Chủ ngữ she là ngôi thứ ba số ít nên động từ thêm -es.',
    '',
    '2. My brother ___ football on Sundays.',
    'Answer: plays',
    '',
    '(hoặc để bảng đáp án ở cuối)',
    'Đáp án:',
    '1.B 2.A 3.C',
  ].join('\n');

  global.Importer = { parseText, htmlToMarked, docxToText, imageToText, FORMAT_HELP, parseKeyLine, splitInlineOptions };
  if (typeof module !== 'undefined') module.exports = global.Importer;
})(typeof window !== 'undefined' ? window : globalThis);
