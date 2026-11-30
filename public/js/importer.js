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


  /* ====== Nhập bằng AI: prompt chuẩn + đọc JSON ====== */
  const AI_PROMPT = [
    'Bạn là trợ lý soạn bài tập tiếng Anh. Tôi sẽ gửi đề bài (chữ dán vào, ảnh chụp hoặc file Word). Hãy chuyển TẤT CẢ câu hỏi thành MỘT khối JSON đúng định dạng bên dưới để nhập vào website bài tập.',
    '',
    'QUY TẮC BẮT BUỘC',
    '1. Chỉ trả về MỘT khối code ```json ... ``` hợp lệ, không viết thêm chữ nào bên ngoài khối đó.',
    '2. Giữ nguyên nội dung câu hỏi và các đáp án gốc, không tự sửa đề, không bỏ sót câu nào, giữ đúng thứ tự.',
    '3. Nếu đề đã có đáp án thì dùng đáp án đó. Nếu chưa có thì tự giải. Nếu không chắc chắn, vẫn chọn đáp án khả dĩ nhất và ghi lý do nghi ngờ vào trường "note" (không nghi ngờ thì để "note" là "").',
    '4. Với MỖI câu viết "explain" bằng tiếng Việt, chi tiết và đúng trọng tâm: nêu quy tắc ngữ pháp/từ vựng, dấu hiệu nhận biết, dịch nghĩa từ khó, và vì sao các đáp án còn lại sai. Có thể dùng **in đậm** cho từ khóa. Viết thêm "explainEn" là bản tiếng Anh ngắn gọn 1–2 câu.',
    '5. "answer" của câu có đáp án A/B/C/D là MỘT CHỮ CÁI (A, B, C, D…) theo thứ tự trong "options". KHÔNG ghi tiền tố "A." vào nội dung options.',
    '6. Dùng __chữ__ để gạch chân (bài phát âm/trọng âm: gạch chân phần cần chú ý, ví dụ "b__oo__k"). Ngoài __gạch chân__ và **in đậm** thì không dùng Markdown khác.',
    '7. MỖI CÂU ĐÁNH SỐ trong đề (1, 2, 3…) là MỘT object riêng trong "questions". TUYỆT ĐỐI không gộp nhiều câu thành một đoạn văn hay một câu hỏi (chỉ cloze, reading, listening, passfix mới chứa nhiều ô con). VD đề "Write one word in each gap" có 6 câu → xuất 6 object type "fill", mỗi object một câu với đúng một chỗ trống {{…}}. Dòng yêu cầu chung của cả nhóm ghi vào "prompt" của câu ĐẦU TIÊN (các câu sau để "prompt": ""); nếu đề có tên phần/mục (A, B, G…) thì ghi vào "section" của câu đầu tiên.',
    '8. Giữ nguyên chữ hoa/thường và dấu câu của đề. Nhớ escape dấu ngoặc kép bên trong chuỗi JSON.',
    '',
    'CHỌN "type" THEO DẠNG ĐỀ',
    '- mcq: trắc nghiệm A/B/C/D thông thường',
    '- pron: chọn từ có phần gạch chân phát âm khác',
    '- stress: chọn từ có trọng âm khác (mode "diff"), hoặc chọn âm tiết mang trọng âm của 1 từ (mode "syllable")',
    '- match: nối từ/cụm với nghĩa hoặc vế tương ứng',
    '- fill: điền từ vào chỗ trống, học sinh tự gõ (đáp án đặt trong {{ }}, nhiều đáp án đúng cách nhau bằng |)',
    '- cloze: đoạn văn có nhiều chỗ trống đánh số, mỗi chỗ chọn A/B/C/D (chỗ trống ghi [1], [2], … trong "passage")',
    '- reading: đoạn văn kèm các câu hỏi trắc nghiệm',
    '- listening: bài nghe (đặt lời bài nghe vào "script" nếu đề có, không có thì để ""), kèm các câu hỏi trắc nghiệm',
    '- order: sắp xếp các từ/cụm thành câu hoàn chỉnh',
    '- rewrite: viết lại câu với từ gợi ý',
    '- errid: tìm lỗi sai trong câu có 4 phần gạch chân A–D (học sinh chọn phần sai). Viết câu vào "sentence", gạch chân đúng 4 phần bằng __chữ__ theo thứ tự A,B,C,D; "answer" là chữ cái của phần sai; trong "explain" nêu cách sửa đúng',
    '- fixword: câu có một từ **in đậm** dùng sai, học sinh gõ từ đúng. Viết câu vào "sentence" với từ sai trong **…**; "answers" là các từ đúng chấp nhận; nếu đề có khung từ cho sẵn thì ghi vào "bank"',
    '- passfix: đoạn văn nhiều phần gạch chân __…__, mỗi phần có thể sai: học sinh gõ lại cho đúng hoặc gõ OK. Các "items" theo đúng thứ tự phần gạch chân; phần đúng sẵn thì "noError": true và "answers": []',
    '- compose: cho sẵn các từ/cụm rời, học sinh viết thành câu hoàn chỉnh (được thêm từ, chia động từ)',
    '',
    'ĐỊNH DẠNG (mỗi dạng một ví dụ, bỏ các trường không cần):',
    '```json',
    '{ "questions": [',
    '  { "type": "mcq", "prompt": "She ___ to school every day.", "options": ["go", "goes", "going", "gone"], "answer": "B", "explain": "...", "explainEn": "...", "note": "" },',
    '  { "type": "pron", "prompt": "Choose the word whose underlined part is pronounced differently.", "options": ["b__oo__k", "f__oo__d", "m__oo__n", "s__oo__n"], "answer": "A", "explain": "...", "explainEn": "...", "note": "" },',
    '  { "type": "stress", "mode": "diff", "prompt": "Choose the word that has a different stress pattern.", "options": ["table", "begin", "happy", "lesson"], "answer": "B", "explain": "...", "explainEn": "...", "note": "" },',
    '  { "type": "stress", "mode": "syllable", "prompt": "Tap the stressed syllable.", "word": "important", "syllables": ["im", "por", "tant"], "stressedSyllable": 2, "explain": "...", "explainEn": "...", "note": "" },',
    '  { "type": "match", "prompt": "Match each word with its meaning.", "pairs": [ { "l": "happy", "r": "vui vẻ" }, { "l": "tired", "r": "mệt mỏi" } ], "explain": "...", "explainEn": "...", "note": "" },',
    '  { "type": "fill", "prompt": "Write one word in each gap.", "section": "G", "text": "You didn\'t cheat {{in|on}} the exam, did you?", "bank": "", "explain": "...", "explainEn": "...", "note": "" },',
    '  { "type": "cloze", "passage": "Last summer, we [1] to Da Nang and [2] seafood.", "blanks": [ { "options": ["go", "went", "goes", "going"], "answer": "B", "explain": "...", "explainEn": "..." }, { "options": ["eat", "ate", "eaten", "eats"], "answer": "B", "explain": "...", "explainEn": "..." } ], "note": "" },',
    '  { "type": "reading", "passage": "Đoạn văn…", "items": [ { "prompt": "Câu hỏi?", "options": ["…", "…", "…", "…"], "answer": "C", "explain": "...", "explainEn": "..." } ], "note": "" },',
    '  { "type": "listening", "script": "Lời bài nghe (hoặc rỗng)", "maxPlays": 2, "items": [ { "prompt": "Câu hỏi?", "options": ["…", "…", "…", "…"], "answer": "A", "explain": "...", "explainEn": "..." } ], "note": "" },',
    '  { "type": "order", "prompt": "Put the words in the correct order.", "parts": ["She", "has lived", "in Hanoi", "since 2015."], "explain": "...", "explainEn": "...", "note": "" },',
    '  { "type": "errid", "sentence": "The new __city__ library __near__ my house __built__ in 2010.", "prompt": "Find the mistake in the underlined parts.", "answer": "C", "explain": "...", "explainEn": "...", "note": "" },',
    '  { "type": "fixword", "prompt": "Each bold word is in the wrong sentence. Write the correct word.", "sentence": "Are you really in **heart** of the new school policy?", "answers": ["favour"], "bank": "heart, general, fact, conclusion, favour, instance", "explain": "...", "explainEn": "...", "note": "" },',
    '  { "type": "passfix", "passage": "Last year I __have gone__ to Hue. The food __was__ great.", "items": [ { "answers": ["went"], "explain": "...", "explainEn": "..." }, { "noError": true, "answers": [], "explain": "...", "explainEn": "..." } ], "note": "" },',
    '  { "type": "compose", "prompt": "Write complete sentences using the words given.", "words": ["she", "go", "school", "every day"], "answers": ["She goes to school every day."], "explain": "...", "explainEn": "...", "note": "" },',
    '  { "type": "rewrite", "prompt": "I haven\'t seen him for two years.", "cue": "last", "starter": "", "answers": ["The last time I saw him was two years ago."], "explain": "...", "explainEn": "...", "note": "" }',
    '] }',
    '```',
    '',
    'Bây giờ hãy chuyển đề sau (hoặc ảnh/file tôi đính kèm) thành JSON:',
    '',
  ].join('\n');

  // Prompt tạo CẢ ĐỀ: thêm tên đề, ghi chú và tiêu đề từng phần
  const AI_PROMPT_EXAM = AI_PROMPT
    .replace('Hãy chuyển TẤT CẢ câu hỏi thành MỘT khối JSON', 'Hãy tạo thành MỘT ĐỀ HOÀN CHỈNH (gồm tên đề, các phần và tất cả câu hỏi) dưới dạng MỘT khối JSON')
    .replace("'7. Giữ nguyên", "'7. Giữ nguyên")
    .replace('ĐỊNH DẠNG (mỗi dạng một ví dụ, bỏ các trường không cần):', [
      'THÔNG TIN CẢ ĐỀ (đặt ở ngoài cùng, cùng cấp với "questions"):',
      '- "title": tên đề bằng tiếng Việt lấy theo đề gốc (VD "Đề kiểm tra Unit 4 – Lớp 9"); "titleEn": tên tiếng Anh (có thể để "").',
      '- "notes": phần lý thuyết/hướng dẫn nên đọc trước khi làm (nếu đề có; không có thì "").',
      '- Mỗi câu ĐẦU TIÊN của một phần có thêm "section": tên phần, VD "Part I – Pronunciation" hoặc "II. Chọn đáp án đúng". Các câu còn lại của phần đó không cần "section".',
      '- Giữ NGUYÊN THỨ TỰ các phần và câu như đề gốc. Phần đọc hiểu/bài nghe/đục lỗ dùng đúng type reading/listening/cloze (các câu nhỏ nằm trong "items" hoặc "blanks").',
      '',
      'ĐỊNH DẠNG (mỗi dạng một ví dụ, bỏ các trường không cần):']
.join('\n'))
    .replace('{ "questions": [', '{ "title": "...", "titleEn": "...", "notes": "...", "questions": [');
  const str = (v) => (v == null ? '' : String(v));
  const cleanOpt = (o) => str(o).replace(/^\s*[A-H][.)]\s+/, '').trim();
  // đáp án: chữ cái A–H (ưu tiên) hoặc số thứ tự bắt đầu từ 1
  function toIdx(v, n) {
    if (v == null || v === '') return null;
    if (typeof v === 'number') return v >= 1 && v <= n ? v - 1 : null;
    const t = String(v).trim(); let m = /^([A-Ha-h])(?![A-Za-z])/.exec(t);
    if (m) { const i = LET.indexOf(m[1].toUpperCase()); return i < n ? i : null; }
    if (/^\d+$/.test(t)) { const k = Number(t); return k >= 1 && k <= n ? k - 1 : null; }
    return null;
  }
  function normMcq(d) {
    d = d || {}; const options = (Array.isArray(d.options) ? d.options : []).map(cleanOpt); const idx = toIdx(d.answer, options.length);
    const o = { prompt: str(d.prompt), options, answer: idx == null ? 0 : idx, explain: str(d.explain), explainEn: str(d.explainEn) };
    if (idx == null) o._missing = true; return o;
  }
  const TYPE_ALIAS = { mcq: 'mcq', multiplechoice: 'mcq', pron: 'pron', pronunciation: 'pron', stress: 'stress', match: 'match', matching: 'match', fill: 'fill', cloze: 'cloze', reading: 'reading', listening: 'listening', order: 'order', rewrite: 'rewrite', errid: 'errid', finderror: 'errid', fixword: 'fixword', passfix: 'passfix', compose: 'compose', buildsentence: 'compose', speak: 'speak' };
  function normOne(raw) {
    if (!raw || typeof raw !== 'object') throw new Error('mục không phải đối tượng');
    const type = TYPE_ALIAS[String(raw.type || '').toLowerCase().replace(/[^a-z]/g, '')];
    if (!type) throw new Error('không nhận ra type "' + raw.type + '"');
    const base = { id: uid(), type, _review: true };
    if (raw.note && String(raw.note).trim()) base._note = String(raw.note).trim();
    if (raw.section && String(raw.section).trim()) base.section = String(raw.section).trim();
    const ex = { explain: str(raw.explain), explainEn: str(raw.explainEn) };
    if (type === 'mcq' || type === 'pron') return Object.assign(base, normMcq(raw), { type });
    if (type === 'stress') {
      if (String(raw.mode || '').toLowerCase() === 'syllable') {
        const syl = (Array.isArray(raw.syllables) ? raw.syllables : []).map(str).filter(Boolean); const idx = toIdx(raw.stressedSyllable != null ? raw.stressedSyllable : raw.answer, syl.length);
        const q = Object.assign(base, ex, { mode: 'syllable', prompt: str(raw.prompt) || 'Tap the syllable that carries the main stress.', word: str(raw.word), syllables: syl, answer: idx == null ? 0 : idx });
        if (idx == null) q._missing = true; return q;
      }
      return Object.assign(base, normMcq(raw), { mode: 'diff', prompt: str(raw.prompt) || 'Choose the word that has a different stress pattern from the others.' });
    }
    if (type === 'match') return Object.assign(base, ex, { prompt: str(raw.prompt) || 'Match each word with its meaning.', pairs: (Array.isArray(raw.pairs) ? raw.pairs : []).map((p) => ({ l: str(p.l != null ? p.l : p.left), r: str(p.r != null ? p.r : p.right) })) });
    if (type === 'fill') {
      let text = str(raw.text || raw.prompt_text);
      if (!/\{\{.*?\}\}/.test(text)) { const a = raw.answers || raw.answer; const ans = Array.isArray(a) ? a.join('|') : str(a); if (ans) text = /_{2,}|…+|\.{4,}/.test(text) ? text.replace(/_{2,}|…+|\.{4,}/, '{{' + ans + '}}') : text + ' {{' + ans + '}}'; }
      const q = Object.assign(base, ex, { prompt: str(raw.prompt), text, bank: Array.isArray(raw.bank) ? raw.bank.join(', ') : str(raw.bank) });
      if (!/\{\{.*?\}\}/.test(text)) q._missing = true; return q;
    }
    if (type === 'cloze') {
      const passage = str(raw.passage); const nums = (passage.match(/\[(\d+)\]/g) || []).map((x) => Number(x.slice(1, -1))); const n = Math.max(nums.length ? Math.max(...nums) : 0, (raw.blanks || []).length);
      const blanks = []; for (let i = 0; i < n; i++) blanks.push(normMcq((raw.blanks || [])[i] || {}));
      const q = Object.assign(base, { passage, blanks }); if (blanks.some((b) => b._missing)) q._missing = true;
      blanks.forEach((b) => delete b._missing); return q;
    }
    if (type === 'reading' || type === 'listening') {
      const items = (Array.isArray(raw.items) ? raw.items : (raw.questions || [])).map(normMcq); const q = Object.assign(base, { items });
      if (items.some((b) => b._missing)) q._missing = true; items.forEach((b) => delete b._missing);
      if (type === 'reading') q.passage = str(raw.passage); else Object.assign(q, { script: str(raw.script || raw.passage), audio: '', drive: '', maxPlays: Number(raw.maxPlays) || 0 });
      return q;
    }
    if (type === 'order') {
      let parts = Array.isArray(raw.parts) ? raw.parts.map(str) : str(raw.sentence || raw.parts).split(/\s*\/\s*/);
      return Object.assign(base, ex, { prompt: str(raw.prompt) || 'Put the words in the correct order.', parts: parts.map((x) => x.trim()).filter(Boolean) });
    }
    if (type === 'errid') {
      const sentence = str(raw.sentence || raw.prompt); const n = (sentence.match(/__.+?__/g) || []).length; const idx = toIdx(raw.answer, Math.max(n, 4));
      const q = Object.assign(base, ex, { prompt: raw.sentence ? str(raw.prompt) : '', sentence, answer: idx == null ? 0 : idx });
      if (!raw.sentence) { q.prompt = 'Identify the underlined part that must be changed to make the sentence correct.'; }
      if (idx == null || n < 2) q._missing = true; return q;
    }
    if (type === 'fixword') {
      const a = raw.answers != null ? raw.answers : raw.answer; const answers = (Array.isArray(a) ? a : (a ? [a] : [])).map(str).filter(Boolean);
      const q = Object.assign(base, ex, { prompt: str(raw.prompt) || 'The word in bold is wrong. Write the correct word.', sentence: str(raw.sentence || raw.text), answers, bank: Array.isArray(raw.bank) ? raw.bank.join(', ') : str(raw.bank) }); if (!answers.length) q._missing = true; return q;
    }
    if (type === 'passfix') {
      const passage = str(raw.passage); const n = (passage.match(/__.+?__/g) || []).length; const src = Array.isArray(raw.items) ? raw.items : [];
      const items = []; for (let i = 0; i < Math.max(n, src.length); i++) { const it = src[i] || {}; const a = it.answers != null ? it.answers : it.answer; const answers = (Array.isArray(a) ? a : (a ? [a] : [])).map(str).filter(Boolean); items.push({ answers, noError: !!it.noError || (!answers.length && it.noError !== false && /^(ok|no error|none)$/i.test(str(a))), explain: str(it.explain), explainEn: str(it.explainEn) }); }
      items.forEach((it) => { if (it.noError) it.answers = []; });
      const q = Object.assign(base, { prompt: str(raw.prompt) || 'Each underlined part may contain a mistake. Correct it, or write OK if there is none.', passage, items });
      if (items.some((it) => !it.noError && !it.answers.length) || !items.length) q._missing = true; return q;
    }
    if (type === 'compose') {
      const a = raw.answers != null ? raw.answers : raw.answer; const answers = (Array.isArray(a) ? a : (a ? [a] : [])).map(str).filter(Boolean);
      const words = (Array.isArray(raw.words) ? raw.words : str(raw.words).split('/')).map((x) => str(x).trim()).filter(Boolean);
      const q = Object.assign(base, ex, { prompt: str(raw.prompt) || 'Write a complete sentence using the words below.', words, answers, starter: str(raw.starter) }); if (!answers.length) q._missing = true; return q;
    }
    if (type === 'rewrite') {
      const a = raw.answers != null ? raw.answers : raw.answer; const answers = (Array.isArray(a) ? a : (a ? [a] : [])).map(str).filter(Boolean);
      const q = Object.assign(base, ex, { prompt: str(raw.prompt), cue: str(raw.cue), starter: str(raw.starter), answers }); if (!answers.length) q._missing = true; return q;
    }
    return Object.assign(base, ex, { prompt: str(raw.prompt) || 'Read the sentence aloud.', target: str(raw.target), ipa: str(raw.ipa), threshold: Number(raw.threshold) || 70 }); // speak
  }
  // AI hay gộp cả nhóm câu "điền từ" vào 1 đoạn văn: tách lại thành từng câu riêng
  function splitFillText(text) {
    const has = (x) => /\{\{.*?\}\}/.test(x);
    if ((String(text).match(/\{\{.*?\}\}/g) || []).length < 2) return null;
    let chunks = String(text).split(/\n+/).map((x) => x.trim()).filter(Boolean);
    if (chunks.length < 2) chunks = String(text).split(/\s+(?=\d{1,2}[.)]\s)/).map((x) => x.trim()).filter(Boolean);
    if (chunks.length < 2) chunks = String(text).split(/(?<=[.!?…])\s+(?=[A-Z“"'‘(])/).map((x) => x.trim()).filter(Boolean);
    const out = []; chunks.forEach((c) => { c = c.replace(/^\(?\d{1,2}(?:[.)]\s*|\s+(?=[A-Z]))/, ''); if (has(c) || !out.length) out.push(c); else out[out.length - 1] += ' ' + c; });
    return out.length >= 2 && out.every(has) ? out : null;
  }
  function normQuestion(raw) {
    const q = normOne(raw);
    if (q.type === 'fill') {
      const parts = splitFillText(q.text);
      if (parts) return parts.map((t, i) => {
        const c = Object.assign({}, q, { id: uid(), text: t });
        if (i > 0) { c.prompt = ''; delete c.section; c.explain = ''; c.explainEn = ''; c._note = 'Tự tách từ 1 câu gộp – hãy viết giải thích riêng cho câu này'; }
        else c._note = 'Đã tự tách thành ' + parts.length + ' câu riêng – hãy viết giải thích cho từng câu';
        return c;
      });
    }
    return q;
  }
  function extractJson(text) {
    let t = String(text || '').replace(/^﻿/, ''); const f = /```(?:json)?\s*([\s\S]*?)```/i.exec(t); if (f) t = f[1];
    const a = t.search(/[\[{]/); if (a < 0) return null; const close = t[a] === '{' ? '}' : ']', b = t.lastIndexOf(close); return b > a ? t.slice(a, b + 1) : null;
  }
  // Trả về { questions, errors }. Ném lỗi nếu không phải JSON.
  function parseJson(text) {
    const js = extractJson(text); if (!js) throw new Error('Không thấy khối JSON. Hãy chép toàn bộ phần AI trả lời.');
    let data;
    try { data = JSON.parse(js); }
    catch (e1) {
      try { data = JSON.parse(js.replace(/[“”]/g, '"').replace(/,\s*([}\]])/g, '$1')); }
      catch (e2) { throw new Error('JSON bị lỗi cú pháp (' + e1.message + '). Hãy nhờ AI "xuất lại JSON hợp lệ".'); }
    }
    const arr = Array.isArray(data) ? data : (data.questions || data.items || []);
    const questions = [], errors = [];
    arr.forEach((r, i) => { try { questions.push(...[].concat(normQuestion(r))); } catch (e) { errors.push('Mục ' + (i + 1) + ': ' + e.message); } });
    const meta = Array.isArray(data) ? {} : { title: str(data.title).trim(), titleEn: str(data.titleEn).trim(), notes: str(data.notes).trim() };
    return { questions, errors, meta };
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

  global.Importer = { AI_PROMPT, AI_PROMPT_EXAM, parseJson, normQuestion, parseText, htmlToMarked, docxToText, imageToText, FORMAT_HELP, parseKeyLine, splitInlineOptions };
  if (typeof module !== 'undefined') module.exports = global.Importer;
})(typeof window !== 'undefined' ? window : globalThis);
