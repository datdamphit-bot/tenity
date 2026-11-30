/* Trang quản trị: soạn bài, nhập từ Word/ảnh, xem điểm & lỗi sai, đổi giao diện */
(function () {
  'use strict';
  const C = window.Common, E = window.Engine, I = window.Importer;
  const { h, esc, plain } = C;
  const root = document.getElementById('root');
  const LET = 'ABCDEFGH';
  const TYPES = [
    ['mcq', 'Trắc nghiệm', '🔘'], ['pron', 'Phát âm', '🔊'], ['match', 'Nối nghĩa', '🔗'], ['fill', 'Điền từ', '✏️'],
    ['cloze', 'Đục lỗ', '🕳️'], ['reading', 'Đọc hiểu', '📖'], ['order', 'Sắp xếp câu', '🧩'], ['rewrite', 'Viết lại câu', '🔁'], ['compose', 'Viết câu từ từ gợi ý', '✍️'], ['errid', 'Tìm lỗi sai (A–D)', '🔍'], ['fixword', 'Sửa từ sai', '🩹'], ['passfix', 'Sửa lỗi đoạn văn', '📝'], ['stress', 'Trọng âm', '🎯'], ['listening', 'Bài nghe', '🎧'], ['speak', 'Đọc & chấm phát âm', '🎤'],
  ];
  const typeName = (t) => (TYPES.find((x) => x[0] === t) || [0, t])[1];
  let site = C.mergeSite(null), cur = null, dirty = false, tab = 'list', asgList = [], rte = null;

  const slug = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'd').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'bai';
  const rid = () => Math.random().toString(36).slice(2, 6);
  const fmtDate = (s) => { try { return new Date(s).toLocaleString('vi-VN', { hour12: false }); } catch (e) { return s || ''; } };
  const touch = () => { if (!dirty) { dirty = true; const b = document.getElementById('dirty'); if (b) b.hidden = false; } };
  window.addEventListener('beforeunload', (e) => { if (dirty) { e.preventDefault(); e.returnValue = ''; } });
  const errMsg = (e) => (e && e.message) || String(e);
  const guard = (fn) => async (...a) => { try { await fn(...a); } catch (e) { if (e.status === 401) { showLogin('Phiên đăng nhập đã hết hạn.'); } else C.toast('⚠ ' + errMsg(e), 4000); } };

  /* ---------- Form helpers ---------- */
  function input(obj, key, o) {
    o = o || {};
    const el = o.rows ? h('textarea', { rows: o.rows, placeholder: o.ph || '' }) : h('input', { type: o.type || 'text', placeholder: o.ph || '' });
    el.value = obj[key] == null ? '' : obj[key];
    el.addEventListener('input', () => { obj[key] = o.type === 'number' ? Number(el.value) : el.value; touch(); o.on && o.on(el); });
    return el;
  }
  const F = (label, el, hint) => h('div', {}, h('label', { class: 'f', text: label }), el, hint ? h('div', { class: 'hint', text: hint }) : null);

  async function resizeImage(file, max) {
    const bmp = await createImageBitmap(file); const s = Math.min(1, (max || 1280) / Math.max(bmp.width, bmp.height));
    const cv = document.createElement('canvas'); cv.width = Math.round(bmp.width * s); cv.height = Math.round(bmp.height * s);
    const cx = cv.getContext('2d'); cx.fillStyle = '#fff'; cx.fillRect(0, 0, cv.width, cv.height); cx.drawImage(bmp, 0, 0, cv.width, cv.height);
    return new Promise((r) => cv.toBlob(r, 'image/jpeg', 0.82));
  }
  async function uploadImage(file) {
    const blob = await resizeImage(file);
    const r = await C.api('/admin/upload', { method: 'POST', admin: true, raw: true, body: blob, headers: { 'content-type': 'image/jpeg' } });
    return r.url;
  }
  async function uploadAudio(file) {
    const OK = /^audio\/(mpeg|mp3|mp4|x-m4a|m4a|aac|ogg|wav|x-wav|webm)$/;
    const ext = (file.name.split('.').pop() || '').toLowerCase();
    const map = { mp3: 'audio/mpeg', m4a: 'audio/mp4', wav: 'audio/wav', ogg: 'audio/ogg', aac: 'audio/aac', webm: 'audio/webm' };
    const type = OK.test(file.type) ? file.type : (map[ext] || 'audio/mpeg');
    const r = await C.api('/admin/upload', { method: 'POST', admin: true, raw: true, body: file, headers: { 'content-type': type } });
    return r.url;
  }
  // Lấy giọng người thật (US) từ từ điển miễn phí cho 1 từ; trả về link mp3 hoặc ''
  async function dictAudio(word) {
    const w = String(word || '').trim().toLowerCase(); if (!/^[a-z'-]+$/.test(w)) return '';
    try {
      const r = await fetch('https://api.dictionaryapi.dev/api/v2/entries/en/' + encodeURIComponent(w)); if (!r.ok) return '';
      const list = []; (await r.json()).forEach((e) => (e.phonetics || []).forEach((p) => { if (p.audio) list.push(p.audio); }));
      return list.find((u) => /-us\b|us\.mp3/i.test(u)) || list[0] || '';
    } catch (e) { return ''; }
  }
  function speakAudioField(q) {
    const player = h('audio', { controls: true, style: { width: '100%', display: q.audio ? 'block' : 'none', marginTop: '6px' }, src: q.audio || '' });
    const url = input(q, 'audio', { type: 'url', ph: 'Link mp3 giọng người thật (tuỳ chọn)', on: (el) => { player.src = el.value; player.style.display = el.value ? 'block' : 'none'; } });
    const file = h('input', { type: 'file', accept: 'audio/*', hidden: true });
    const set = (u) => { q.audio = u; url.value = u; player.src = u; player.style.display = u ? 'block' : 'none'; touch(); };
    file.addEventListener('change', guard(async () => { const f = file.files[0]; if (!f) return; C.toast('Đang tải…', 6000); set(await uploadAudio(f)); C.toast('Đã tải ✓'); file.value = ''; }));
    const dict = h('button', { type: 'button', class: 'btn sm alt', onclick: guard(async () => { const u = await dictAudio(q.target); if (u) { set(u); C.toast('Đã lấy giọng người thật ✓'); } else C.toast('Không tìm thấy trong từ điển (chỉ dùng cho từ đơn). Hãy tải file thu âm của bạn.', 4000); }) }, '📖 Lấy giọng người thật từ từ điển');
    return F('🔊 Giọng đọc mẫu (tuỳ chọn)', h('div', {}, h('div', { class: 'row' }, h('div', { class: 'grow' }, url), dict, h('button', { type: 'button', class: 'btn sm', onclick: () => file.click() }, '⬆ Tải file thu âm'), file), player),
      'Nút 🔊 của học sinh sẽ phát file này thay cho giọng máy (giọng máy hay nuốt âm cuối như /t/ trong “thought”). Bạn có thể tự thu âm bằng điện thoại rồi tải lên (mp3/m4a, tối đa 5MB).');
  }
  function audioFields(q) {
    const player = h('audio', { controls: true, style: { width: '100%', display: q.audio ? 'block' : 'none', marginTop: '6px' }, src: q.audio || '' });
    const url = input(q, 'audio', { type: 'url', ph: 'Dán link file mp3, hoặc bấm “Tải file nghe lên”', on: (el) => { player.src = el.value; player.style.display = el.value ? 'block' : 'none'; } });
    const file = h('input', { type: 'file', accept: 'audio/*', hidden: true });
    file.addEventListener('change', guard(async () => {
      const f = file.files[0]; if (!f) return;
      if (f.size > 5 * 1024 * 1024) { alert('File lớn hơn 5MB (' + (f.size / 1048576).toFixed(1) + 'MB). Hãy nén mp3 nhỏ hơn, hoặc dùng link Google Drive / chỉ gõ script để máy đọc.'); file.value = ''; return; }
      C.toast('Đang tải file nghe…', 6000); const u = await uploadAudio(f);
      q.audio = u; url.value = u; player.src = u; player.style.display = 'block'; touch(); C.toast('Đã tải file nghe ✓'); file.value = '';
    }));
    return h('div', {},
      F('🎧 Cách 1 – File nghe (mp3, m4a, wav…, tối đa 5MB)', h('div', {}, h('div', { class: 'row' }, h('div', { class: 'grow' }, url), h('button', { type: 'button', class: 'btn sm', onclick: () => file.click() }, '⬆ Tải file nghe lên'), file), player)),
      F('📎 Cách 2 – Link Google Drive (chia sẻ “Bất kỳ ai có đường liên kết”)', input(q, 'drive', { type: 'url', ph: 'https://drive.google.com/file/d/…' }), 'Nhúng trình phát của Drive. Dùng cho file nghe dài hơn 5MB; không giới hạn được số lượt nghe.'),
      F('📝 Cách 3 – Lời bài nghe (script)', input(q, 'script', { rows: 5, ph: 'Gõ nội dung bài nghe…' }), 'Nếu không có file/link, trình duyệt sẽ đọc script bằng giọng tiếng Anh của máy. Script luôn hiện làm transcript sau khi học sinh nộp bài.'),
      F('Số lượt nghe tối đa (0 = không giới hạn)', input(q, 'maxPlays', { type: 'number', ph: '0' })), imageField(q));
  }
  function imageField(obj, key, label) {
    key = key || 'image';
    const prev = h('img', { style: { maxHeight: '70px', borderRadius: '8px', display: obj[key] ? 'block' : 'none' }, src: obj[key] || '' });
    const url = input(obj, key, { type: 'url', ph: 'Dán link ảnh, hoặc bấm “Tải ảnh lên”', on: (el) => { prev.src = el.value; prev.style.display = el.value ? 'block' : 'none'; } });
    const file = h('input', { type: 'file', accept: 'image/*', hidden: true });
    const put = guard(async (f) => {
      C.toast('Đang tải ảnh…');
      const u = await uploadImage(f); obj[key] = u; url.value = u; prev.src = u; prev.style.display = 'block'; touch(); C.toast('Đã tải ảnh ✓');
    });
    file.addEventListener('change', () => { if (file.files[0]) put(file.files[0]).then(() => { file.value = ''; }); });
    const wrap = h('div', { class: 'imgfield' }, h('div', { class: 'row' }, h('div', { class: 'grow' }, url), h('button', { type: 'button', class: 'btn sm', onclick: () => file.click() }, '⬆ Tải ảnh lên'), file), prev,
      h('div', { class: 'hint', text: '💡 Copy ảnh rồi bấm Cmd+V (Ctrl+V trên Windows) ngay trong khung câu hỏi này – ảnh tự động tải lên.' }));
    wrap._put = put;
    return F(label || '🖼️ Hình ảnh (tuỳ chọn)', wrap);
  }
  function explainFields(d) {
    return h('div', { class: 'two' }, F('💡 Giải thích (tiếng Việt)', input(d, 'explain', { rows: 3, ph: 'Vì sao đáp án này đúng? Nêu quy tắc, mẹo nhận biết…' })), F('💡 Explanation (English, optional)', input(d, 'explainEn', { rows: 3 })));
  }
  function optionsEditor(d, o) {
    o = o || {}; const g = 'ans' + rid(); const box = h('div', {});
    if (!Array.isArray(d.options)) d.options = ['', '', '', '']; if (typeof d.answer !== 'number') d.answer = 0;
    function draw() {
      box.innerHTML = '';
      d.options.forEach((op, i) => {
        const inp = h('input', { type: 'text', placeholder: 'Đáp án ' + LET[i] }); inp.value = op;
        inp.addEventListener('input', () => { d.options[i] = inp.value; touch(); });
        box.append(h('div', { class: 'opt-row' },
          h('input', { type: 'radio', name: g, title: 'Đáp án đúng', checked: d.answer === i, onchange: () => { d.answer = i; touch(); } }), h('b', { text: LET[i] }), inp,
          h('button', { type: 'button', class: 'btn sm danger', title: 'Xóa', onclick: () => { if (d.options.length <= 2) return; d.options.splice(i, 1); if (d.answer >= d.options.length) d.answer = 0; else if (d.answer > i) d.answer--; touch(); draw(); } }, '✕')));
      });
      if (d.options.length < 8) box.append(h('button', { type: 'button', class: 'btn sm', onclick: () => { d.options.push(''); touch(); draw(); } }, '+ Thêm đáp án'));
      box.append(h('div', { class: 'hint', text: '◉ Chọn nút tròn ở đáp án ĐÚNG.' + (o.pron ? ' Gạch chân phần phát âm bằng __…__ , ví dụ: b__oo__k' : '') }));
    }
    draw(); return box;
  }

  /* ---------- Trình soạn ghi chú (chữ, ảnh, link Drive) ---------- */
  function makeRte(html) {
    const area = h('div', { class: 'rte-area', contenteditable: 'true' }); area.innerHTML = C.sanitize(html || '');
    const src = h('textarea', { class: 'ctl', rows: 10, hidden: true, style: { fontFamily: 'monospace' } });
    let saved = null;
    const keep = () => { const s = getSelection(); if (s.rangeCount && area.contains(s.anchorNode)) saved = s.getRangeAt(0).cloneRange(); };
    ['keyup', 'mouseup', 'blur'].forEach((ev) => area.addEventListener(ev, keep));
    area.addEventListener('input', () => { keep(); touch(); });
    const restore = () => { area.focus(); const s = getSelection(); const r = saved || (() => { const x = document.createRange(); x.selectNodeContents(area); x.collapse(false); return x; })(); s.removeAllRanges(); s.addRange(r); };
    const cmd = (c, v) => { restore(); document.execCommand(c, false, v); keep(); touch(); };
    const ins = (htmlStr) => { restore(); document.execCommand('insertHTML', false, htmlStr); keep(); touch(); };
    const btn = (label, title, fn) => h('button', { type: 'button', title, onmousedown: (e) => e.preventDefault(), onclick: guard(fn) }, label);
    const file = h('input', { type: 'file', accept: 'image/*', hidden: true });
    file.addEventListener('change', guard(async () => { if (!file.files[0]) return; C.toast('Đang tải ảnh…'); const u = await uploadImage(file.files[0]); ins('<img src="' + esc(u) + '" alt=""><p></p>'); file.value = ''; }));
    area.addEventListener('paste', guard(async (e) => {
      const f = Array.from((e.clipboardData && e.clipboardData.files) || []).find((x) => /^image\//.test(x.type));
      if (f) { e.preventDefault(); C.toast('Đang tải ảnh…'); const u = await uploadImage(f); ins('<img src="' + esc(u) + '" alt=""><p></p>'); }
    }));
    const color = h('input', { type: 'color', value: '#d6336c', title: 'Màu chữ', onchange: (e) => cmd('foreColor', e.target.value) });
    const bar = h('div', { class: 'rte-bar' },
      btn('B', 'Đậm', () => cmd('bold')), btn('I', 'Nghiêng', () => cmd('italic')), btn('U', 'Gạch chân', () => cmd('underline')),
      btn('🖍', 'Tô sáng vàng', () => cmd('hiliteColor', '#ffe066')), color,
      btn('H', 'Tiêu đề', () => cmd('formatBlock', 'H3')), btn('¶', 'Đoạn văn', () => cmd('formatBlock', 'P')),
      btn('• Ds', 'Danh sách chấm', () => cmd('insertUnorderedList')), btn('1. Ds', 'Danh sách số', () => cmd('insertOrderedList')),
      btn('🔗 Link', 'Chèn liên kết', () => { const u = prompt('Địa chỉ liên kết (https://…):'); if (u) cmd('createLink', u); }),
      btn('🖼 Ảnh', 'Tải ảnh từ máy (hoặc dán ảnh trực tiếp vào khung)', () => file.click()),
      btn('🌐 Ảnh URL', 'Chèn ảnh bằng link', () => { const u = prompt('Link ảnh:'); if (u) ins('<img src="' + esc(u) + '" alt=""><p></p>'); }),
      btn('📎 Link Drive', 'Chèn nút mở tài liệu Google Drive', () => { const u = prompt('Dán link Google Drive / Docs:'); if (!u) return; const n = prompt('Tên hiển thị:', 'Tài liệu ngữ pháp') || 'Tài liệu'; ins('<a class="drive-link" href="' + esc(u) + '" target="_blank" rel="noopener">📎 ' + esc(n) + '</a>&nbsp;'); }),
      btn('📄 Nhúng Drive', 'Nhúng xem trực tiếp file Drive (cần chia sẻ “Bất kỳ ai có liên kết”)', () => { const u = prompt('Dán link Google Drive / Docs / Slides:'); if (!u) return; const e = C.driveEmbedUrl(u); if (!e) { alert('Link này chưa nhúng được. Hãy dùng nút “Link Drive”.'); return; } ins('<iframe src="' + esc(e) + '" allowfullscreen></iframe><p></p>'); }),
      btn('✖', 'Xóa định dạng', () => cmd('removeFormat')),
      btn('</>', 'Xem/sửa mã HTML', () => { if (src.hidden) { src.value = area.innerHTML; src.hidden = false; area.hidden = true; } else { area.innerHTML = C.sanitize(src.value); src.hidden = true; area.hidden = false; } }), file);
    src.addEventListener('input', touch);
    return { el: h('div', { class: 'rte' }, bar, area, src), getHtml: () => C.sanitize(src.hidden ? area.innerHTML : src.value) };
  }

  /* ---------- Soạn từng loại câu hỏi ---------- */
  const newQ = {
    mcq: () => ({ type: 'mcq', prompt: '', options: ['', '', '', ''], answer: 0, explain: '', explainEn: '' }),
    pron: () => ({ type: 'pron', prompt: 'Choose the word whose underlined part is pronounced differently from the others.', options: ['', '', '', ''], answer: 0, explain: '', explainEn: '' }),
    match: () => ({ type: 'match', prompt: 'Match each word with its meaning.', pairs: [{ l: '', r: '' }, { l: '', r: '' }, { l: '', r: '' }, { l: '', r: '' }], explain: '', explainEn: '' }),
    fill: () => ({ type: 'fill', prompt: '', text: '', bank: '', explain: '', explainEn: '' }),
    cloze: () => ({ type: 'cloze', passage: '', blanks: [] }),
    reading: () => ({ type: 'reading', passage: '', items: [{ prompt: '', options: ['', '', '', ''], answer: 0, explain: '', explainEn: '' }] }),
    order: () => ({ type: 'order', prompt: 'Put the words in the correct order.', parts: [], explain: '', explainEn: '' }),
    stress: () => ({ type: 'stress', mode: 'diff', prompt: 'Choose the word that has a different stress pattern from the others.', options: ['', '', '', ''], answer: 0, word: '', syllables: [], explain: '', explainEn: '' }),
    listening: () => ({ type: 'listening', audio: '', drive: '', script: '', maxPlays: 0, items: [{ prompt: '', options: ['', '', '', ''], answer: 0, explain: '', explainEn: '' }] }),
    speak: () => ({ type: 'speak', prompt: 'Read the sentence aloud.', target: '', ipa: '', threshold: 70, explain: '', explainEn: '' }),
    errid: () => ({ type: 'errid', prompt: 'Identify the underlined part that must be changed to make the sentence correct.', sentence: '', answer: 0, explain: '', explainEn: '' }),
    fixword: () => ({ type: 'fixword', prompt: 'The word in bold is wrong. Write the correct word.', sentence: '', answers: [], bank: '', explain: '', explainEn: '' }),
    passfix: () => ({ type: 'passfix', prompt: 'Each underlined part may contain a mistake. Correct it, or write OK if there is none.', passage: '', items: [] }),
    compose: () => ({ type: 'compose', prompt: 'Write a complete sentence using the words below.', words: [], answers: [], starter: '', explain: '', explainEn: '' }),
    rewrite: () => ({ type: 'rewrite', prompt: '', cue: '', starter: '', answers: [], explain: '', explainEn: '' }),
  };

  function editorFor(q) {
    const box = h('div', {});
    if (q.type === 'mcq' || q.type === 'pron') {
      box.append(F('Câu hỏi', input(q, 'prompt', { rows: 2 }), 'Dùng __chữ__ để gạch chân, **chữ** để in đậm.'), imageField(q), F('Các đáp án', optionsEditor(q, { pron: q.type === 'pron' })), explainFields(q));
    } else if (q.type === 'match') {
      const rows = h('div', {});
      const draw = () => {
        rows.innerHTML = '';
        q.pairs.forEach((p, i) => { const l = h('input', { type: 'text', placeholder: 'Từ / vế trái' }), r = h('input', { type: 'text', placeholder: 'Nghĩa / vế phải' }); l.value = p.l; r.value = p.r; l.oninput = () => { p.l = l.value; touch(); }; r.oninput = () => { p.r = r.value; touch(); };
          rows.append(h('div', { class: 'opt-row' }, h('b', { text: i + 1 }), l, h('span', { text: '→' }), r, h('button', { type: 'button', class: 'btn sm danger', onclick: () => { if (q.pairs.length <= 2) return; q.pairs.splice(i, 1); touch(); draw(); } }, '✕'))); });
        rows.append(h('button', { type: 'button', class: 'btn sm', onclick: () => { q.pairs.push({ l: '', r: '' }); touch(); draw(); } }, '+ Thêm cặp'));
      }; draw();
      box.append(F('Yêu cầu', input(q, 'prompt', { rows: 1 })), imageField(q), F('Các cặp nối đúng', rows, 'Học sinh sẽ thấy vế phải bị xáo trộn.'), explainFields(q));
    } else if (q.type === 'fill') {
      const ta = input(q, 'text', { rows: 3, ph: 'She {{goes}} to school every day.' });
      const wrapBtn = h('button', { type: 'button', class: 'btn sm alt', onclick: () => { const s = ta.selectionStart, e = ta.selectionEnd; if (s === e) { C.toast('Bôi đen từ cần làm chỗ trống trước nhé'); return; } ta.value = ta.value.slice(0, s) + '{{' + ta.value.slice(s, e) + '}}' + ta.value.slice(e); q.text = ta.value; touch(); } }, '✂ Biến chữ bôi đen thành chỗ trống');
      box.append(F('Yêu cầu (tuỳ chọn)', input(q, 'prompt', { rows: 1, ph: 'Fill in the blanks with the correct form.' })), imageField(q),
        F('Câu có chỗ trống', h('div', {}, ta, wrapBtn), 'Viết đáp án trong {{…}}. Nhiều đáp án chấp nhận được: {{don\'t|do not}}. Có thể nhiều chỗ trống trong một câu.'),
        F('Từ gợi ý / ngân hàng từ (tuỳ chọn)', input(q, 'bank', { ph: 'play, plays, playing' })), explainFields(q));
    } else if (q.type === 'cloze') {
      const list = h('div', {});
      const sync = () => {
        const nums = (String(q.passage).match(/\[(\d+)\]/g) || []).map((x) => Number(x.slice(1, -1))); const n = nums.length ? Math.max(...nums) : 0;
        while (q.blanks.length < n) q.blanks.push({ options: ['', '', '', ''], answer: 0, explain: '', explainEn: '' });
        if (q.blanks.length > n) q.blanks.length = n; draw();
      };
      const draw = () => {
        list.innerHTML = '';
        q.blanks.forEach((b, i) => list.append(h('div', { class: 'sub' }, h('b', { text: 'Chỗ trống [' + (i + 1) + ']' }), optionsEditor(b), explainFields(b))));
        if (!q.blanks.length) list.append(h('div', { class: 'hint', text: 'Chưa có chỗ trống. Viết [1], [2]… vào đoạn văn rồi bấm “Cập nhật chỗ trống”.' }));
      };
      const pa = input(q, 'passage', { rows: 6, ph: 'Last summer, my family [1] to Da Nang. We [2] on the beach…', on: () => {} });
      pa.addEventListener('blur', sync);
      box.append(imageField(q), F('Đoạn văn (đánh dấu chỗ trống bằng [1], [2], …)', h('div', {}, pa, h('button', { type: 'button', class: 'btn sm alt', onclick: sync }, '⟳ Cập nhật chỗ trống'))), list); draw();
    } else if (q.type === 'reading' || q.type === 'listening') {
      const list = h('div', {});
      const draw = () => {
        list.innerHTML = '';
        q.items.forEach((it, i) => list.append(h('div', { class: 'sub' }, h('div', { class: 'row' }, h('b', { text: 'Câu hỏi con ' + (i + 1) }), h('span', { style: { flex: 1 } }), h('button', { type: 'button', class: 'btn sm danger', onclick: () => { if (q.items.length <= 1) return; q.items.splice(i, 1); touch(); draw(); } }, '✕')),
          F('Câu hỏi', input(it, 'prompt', { rows: 1 })), F('Đáp án', optionsEditor(it)), explainFields(it))));
        list.append(h('button', { type: 'button', class: 'btn sm', onclick: () => { q.items.push({ prompt: '', options: ['', '', '', ''], answer: 0, explain: '', explainEn: '' }); touch(); draw(); } }, '+ Thêm câu hỏi con'));
      }; draw();
      if (q.type === 'listening') box.append(audioFields(q), list);
      else box.append(imageField(q), F('Đoạn văn (cách đoạn bằng một dòng trống)', input(q, 'passage', { rows: 8 })), list);
    } else if (q.type === 'order') {
      const prev = h('div', { class: 'row', style: { marginTop: '6px' } });
      const showPrev = () => { prev.innerHTML = ''; (q.parts || []).forEach((p) => prev.append(h('span', { class: 'chip', text: p }))); };
      const el = h('textarea', { rows: 2, placeholder: 'She / has lived / in Hanoi / since 2015.' }); el.value = (q.parts || []).join(' / ');
      el.addEventListener('input', () => { q.parts = el.value.split(/\s*\/\s*/).map((s) => s.trim()).filter(Boolean); touch(); showPrev(); }); showPrev();
      box.append(F('Yêu cầu', input(q, 'prompt', { rows: 1 })), imageField(q), F('Câu đúng, ngăn cách các cụm bằng dấu /', h('div', {}, el, prev), 'Học sinh sẽ thấy các cụm bị xáo trộn và phải xếp lại.'), explainFields(q));
    } else if (q.type === 'stress') {
      if (!q.mode) q.mode = 'diff';
      const inner = h('div', {});
      const modeSel = h('select', {}, h('option', { value: 'diff', text: 'Chọn từ có trọng âm khác 3 từ còn lại (4 từ)' }), h('option', { value: 'syllable', text: 'Chạm vào âm tiết mang trọng âm (1 từ)' }));
      modeSel.value = q.mode;
      const draw = () => {
        inner.innerHTML = '';
        if (q.mode === 'syllable') {
          if (!Array.isArray(q.syllables)) q.syllables = []; if (typeof q.answer !== 'number') q.answer = 0;
          const radios = h('div', {});
          const drawR = () => { radios.innerHTML = ''; const g = 'st' + rid(); q.syllables.forEach((sy, i) => radios.append(h('label', { class: 'opt-row' }, h('input', { type: 'radio', name: g, checked: q.answer === i, onchange: () => { q.answer = i; touch(); } }), h('b', { text: sy })))); if (!q.syllables.length) radios.append(h('div', { class: 'hint', text: 'Nhập các âm tiết ở ô trên trước.' })); };
          const syl = h('input', { type: 'text', placeholder: 'im - por - tant' }); syl.value = q.syllables.join(' - ');
          syl.addEventListener('input', () => { q.syllables = syl.value.split(/\s*[-\/·•]\s*/).map((x) => x.trim()).filter(Boolean); if (q.answer >= q.syllables.length) q.answer = 0; touch(); drawR(); });
          inner.append(F('Yêu cầu', input(q, 'prompt', { rows: 1 })), F('Từ cần xét', input(q, 'word', { ph: 'important' })), F('Tách âm tiết (ngăn cách bằng dấu -)', syl), F('Chọn âm tiết mang trọng âm', radios), explainFields(q)); drawR();
        } else {
          inner.append(F('Câu hỏi', input(q, 'prompt', { rows: 2 })), imageField(q), F('4 từ – chọn ◉ ở từ có trọng âm KHÁC', optionsEditor(q), 'Học sinh có nút 🔊 nghe từng từ. Nên ghi trọng âm trong phần giải thích, ví dụ: **ˈta**ble (nhấn âm 1).'), explainFields(q));
        }
      };
      modeSel.addEventListener('change', () => {
        q.mode = modeSel.value;
        if (q.mode === 'syllable') { if (!q.prompt || /different stress/.test(q.prompt)) q.prompt = 'Tap the syllable that carries the main stress.'; }
        else { if (!Array.isArray(q.options)) q.options = ['', '', '', '']; if (!q.prompt || /Tap the syllable/.test(q.prompt)) q.prompt = 'Choose the word that has a different stress pattern from the others.'; }
        touch(); draw();
      });
      box.append(F('Kiểu bài trọng âm', modeSel), inner); draw();
    } else if (q.type === 'speak') {
      box.append(F('Yêu cầu', input(q, 'prompt', { rows: 1 })), imageField(q),
        F('Từ / câu học sinh cần đọc to', input(q, 'target', { rows: 2, ph: 'Hello, my name is Lan.' }), 'Có thể là một từ (VD: vegetable) hoặc cả câu. Máy nghe học sinh đọc rồi so từng từ.'),
        F('Phiên âm gợi ý (tuỳ chọn)', input(q, 'ipa', { ph: '/ˈvedʒtəbl/' })),
        speakAudioField(q),
        F('Cách viết để máy đọc đúng (tuỳ chọn)', input(q, 'ttsText', { ph: 'thought, thought' }), 'Chỉ dùng khi không có file thu âm. Nếu máy nuốt âm cuối, thử lặp từ hoặc thêm dấu câu: “thought, thought” hoặc “thought.” – chữ hiện cho học sinh vẫn giữ nguyên.'),
        F('Các cách máy có thể nghe ra mà vẫn tính ĐÚNG (tuỳ chọn)', input(q, 'accept', { ph: 'threw, true' }), 'Máy hay nghe từ đồng âm thành từ khác (VD: bạn đọc đúng “through” nhưng máy ghi “threw”). Ghi các kết quả đó vào đây, ngăn bằng dấu phẩy.'),
        F('Điểm tối thiểu để tính đúng (%)', input(q, 'threshold', { type: 'number', ph: '70' }), 'Gợi ý: 1 từ → 100, câu ngắn → 70–80. Chấm bằng nhận dạng giọng nói của trình duyệt nên có thể nghe nhầm các từ đồng âm hoặc giọng nặng; đừng đặt quá cao. Chạy tốt nhất trên Chrome/Edge và cần cho phép micro.'), explainFields(q));
    } else if (q.type === 'errid') {
      const parts = () => (String(q.sentence || '').match(/__.+?__/g) || []).map((x) => x.slice(2, -2));
      const radios = h('div', { class: 'row' });
      const drawR = () => { radios.innerHTML = ''; const ps = parts(); (ps.length ? ps : ['', '', '', '']).forEach((t, i) => { const r = h('input', { type: 'radio', name: 'ea' + (q.id || ''), checked: q.answer === i }); r.addEventListener('change', () => { q.answer = i; touch(); }); radios.append(h('label', { class: 'row', style: { gap: '4px', marginRight: '10px' } }, r, h('b', { text: 'ⒶⒷⒸⒹⒺⒻ'[i] }), ' ', t)); }); };
      const sen = input(q, 'sentence', { rows: 2, ph: 'The new __city__ library __near__ my house __built__ in 2010.', on: () => {} }); sen.addEventListener('input', drawR); drawR();
      box.append(F('Yêu cầu (tuỳ chọn)', input(q, 'prompt', { rows: 1 })), imageField(q),
        F('Câu có các phần gạch chân (viết __phần__ cho mỗi phần A, B, C, D theo thứ tự)', sen, 'Học sinh sẽ thấy câu có các phần gạch chân đánh dấu Ⓐ Ⓑ Ⓒ Ⓓ và chọn phần sai.'),
        F('Phần SAI là', radios), explainFields(q));
    } else if (q.type === 'fixword') {
      const ans = h('input', { class: 'ctl', placeholder: 'favour' }); ans.value = (q.answers || []).join(' | ');
      ans.addEventListener('input', () => { q.answers = ans.value.split('|').map((x) => x.trim()).filter(Boolean); touch(); });
      box.append(F('Yêu cầu', input(q, 'prompt', { rows: 1 })), imageField(q),
        F('Câu (từ dùng sai đặt trong **…**)', input(q, 'sentence', { rows: 2, ph: 'Are you really in **heart** of the new school policy?' }), 'Từ trong ** ** sẽ hiện in đậm. Học sinh gõ từ đúng vào ô trống ở cuối câu.'),
        F('Từ đúng (nhiều đáp án chấp nhận thì ngăn bằng dấu |)', ans),
        F('Khung từ cho sẵn (tuỳ chọn)', input(q, 'bank', { ph: 'heart, general, fact, conclusion, favour, instance' })), explainFields(q));
    } else if (q.type === 'passfix') {
      const list = h('div', {});
      const nParts = () => (String(q.passage || '').match(/__.+?__/g) || []).map((x) => x.slice(2, -2));
      const sync = () => { const ps = nParts(); while (q.items.length < ps.length) q.items.push({ answers: [], noError: false, explain: '', explainEn: '' }); if (q.items.length > ps.length) q.items.length = ps.length; draw(); };
      const draw = () => {
        list.innerHTML = ''; const ps = nParts();
        q.items.forEach((it, i) => {
          const a = h('input', { class: 'ctl', placeholder: 'went | has gone' }); a.value = (it.answers || []).join(' | '); a.disabled = !!it.noError;
          a.addEventListener('input', () => { it.answers = a.value.split('|').map((x) => x.trim()).filter(Boolean); touch(); });
          const cb = h('input', { type: 'checkbox', checked: !!it.noError }); cb.addEventListener('change', () => { it.noError = cb.checked; if (cb.checked) { it.answers = []; a.value = ''; } a.disabled = cb.checked; touch(); });
          list.append(h('div', { class: 'sub' }, h('b', { text: '(' + (i + 1) + ') ' }), h('u', { text: ps[i] || '' }),
            h('div', { class: 'row', style: { marginTop: '6px' } }, h('div', { class: 'grow' }, F('Sửa đúng thành (nhiều cách thì ngăn bằng |)', a)), h('label', { class: 'row', style: { gap: '4px' } }, cb, ' Phần này KHÔNG có lỗi')), explainFields(it)));
        });
        if (!q.items.length) list.append(h('div', { class: 'hint', text: 'Chưa có phần gạch chân. Viết __chữ__ trong đoạn văn rồi bấm “Cập nhật”.' }));
      };
      const pa = input(q, 'passage', { rows: 7, ph: 'Last year I __have gone__ to Hue. The food __was__ great…', on: () => {} }); pa.addEventListener('blur', sync); draw();
      box.append(F('Yêu cầu (tuỳ chọn)', input(q, 'prompt', { rows: 1 })), imageField(q),
        F('Đoạn văn (đặt __…__ quanh mỗi phần cần xét, kể cả phần không có lỗi)', h('div', {}, pa, h('button', { type: 'button', class: 'btn sm alt', onclick: sync }, '⟳ Cập nhật các phần gạch chân'))), list);
    } else if (q.type === 'compose') {
      const ans = h('textarea', { rows: 3, placeholder: 'She goes to school every day.' }); ans.value = (q.answers || []).join('\n');
      ans.addEventListener('input', () => { q.answers = ans.value.split('\n').map((s) => s.trim()).filter(Boolean); touch(); });
      const w = h('input', { class: 'ctl', placeholder: 'she / go / school / every day' }); w.value = (q.words || []).join(' / ');
      w.addEventListener('input', () => { q.words = w.value.split('/').map((s) => s.trim()).filter(Boolean); touch(); });
      box.append(F('Yêu cầu', input(q, 'prompt', { rows: 1 })), imageField(q), F('Các từ/cụm cho sẵn (ngăn cách bằng dấu /)', w, 'Học sinh thấy các từ này theo đúng thứ tự bạn gõ và phải viết thành câu hoàn chỉnh.'),
        F('Các đáp án chấp nhận (mỗi dòng một đáp án)', ans, 'Bỏ qua khác biệt hoa/thường, khoảng trắng và dấu chấm cuối câu. Hãy liệt kê mọi cách viết đúng (VD: dạng rút gọn, đổi vị trí trạng từ).'), explainFields(q));
    } else if (q.type === 'rewrite') {
      const ans = h('textarea', { rows: 3, placeholder: 'The last time I saw him was two years ago.' }); ans.value = (q.answers || []).join('\n');
      ans.addEventListener('input', () => { q.answers = ans.value.split('\n').map((s) => s.trim()).filter(Boolean); touch(); });
      box.append(F('Câu gốc', input(q, 'prompt', { rows: 2, ph: "I haven't seen him for two years." })), imageField(q),
        h('div', { class: 'two' }, F('Từ gợi ý (cue)', input(q, 'cue', { ph: 'last' })), F('Phần mở đầu cho sẵn (tuỳ chọn)', input(q, 'starter', { ph: 'The last time' }))),
        F('Các đáp án chấp nhận (mỗi dòng một đáp án)', ans, 'Hệ thống bỏ qua khác biệt hoa/thường, khoảng trắng và dấu chấm cuối câu. Nên liệt kê mọi cách viết đúng.'), explainFields(q));
    }
    return box;
  }
  function validate(q) {
    const w = [];
    const mcqCheck = (d, tag) => { if (!String(d.prompt || '').trim() && tag) w.push(tag + ': thiếu câu hỏi'); const o = (d.options || []).filter((x) => String(x).trim()); if (o.length < 2) w.push((tag || 'Câu') + ': cần ít nhất 2 đáp án'); if (!String((d.options || [])[d.answer] || '').trim()) w.push((tag || 'Câu') + ': đáp án đúng đang trống'); };
    if (q._note) w.push('AI ghi chú: ' + q._note);
    if (q._missing) w.push('Chưa có đáp án đúng (nhập từ file) – hãy bổ sung');
    if (q.type === 'mcq' || q.type === 'pron') mcqCheck(q, '');
    else if (q.type === 'fill') { const s = E.parseFill(q.text).filter((x) => x.t === 'blank'); if (!s.length) w.push('Chưa có chỗ trống {{…}}'); if (s.some((x) => !x.answers.length || x.answers[0] === '???')) w.push('Có chỗ trống chưa có đáp án'); }
    else if (q.type === 'match') { if ((q.pairs || []).filter((p) => p.l && p.r).length < 2) w.push('Cần ít nhất 2 cặp'); }
    else if (q.type === 'cloze') { if (!q.blanks.length) w.push('Chưa có chỗ trống [1], [2]…'); q.blanks.forEach((b, i) => mcqCheck(b, 'Chỗ trống ' + (i + 1))); }
    else if (q.type === 'reading') { if (!String(q.passage || '').trim()) w.push('Thiếu đoạn văn'); q.items.forEach((b, i) => mcqCheck(b, 'Câu con ' + (i + 1))); }
    else if (q.type === 'order') { if ((q.parts || []).length < 2) w.push('Cần ít nhất 2 cụm từ'); }
    else if (q.type === 'stress') { if (q.mode === 'syllable') { if (!String(q.word || '').trim()) w.push('Thiếu từ cần xét'); if ((q.syllables || []).length < 2) w.push('Cần tách ít nhất 2 âm tiết'); } else mcqCheck(q, ''); }
    else if (q.type === 'listening') { if (!q.audio && !q.drive && !String(q.script || '').trim()) w.push('Chưa có file nghe, link Drive hay script'); if (!(q.items || []).length) w.push('Chưa có câu hỏi con'); (q.items || []).forEach((b, i) => mcqCheck(b, 'Câu con ' + (i + 1))); }
    else if (q.type === 'speak') { if (!String(q.target || '').trim()) w.push('Chưa nhập từ/câu cần đọc'); }
    else if (q.type === 'errid') { const n = (String(q.sentence || '').match(/__.+?__/g) || []).length; if (n < 2) w.push('Cần gạch chân ít nhất 2 phần bằng __…__'); else if (q.answer >= n) w.push('Phần sai nằm ngoài các phần gạch chân'); }
    else if (q.type === 'fixword') { if (!(q.answers || []).length) w.push('Chưa có từ đúng'); if (!/\*\*.+?\*\*/.test(String(q.sentence || ''))) w.push('Nên đặt từ sai trong **…**'); if (!String(q.sentence || '').trim()) w.push('Thiếu câu'); }
    else if (q.type === 'passfix') { if (!(q.items || []).length) w.push('Chưa có phần gạch chân __…__'); (q.items || []).forEach((it, i) => { if (!it.noError && !(it.answers || []).length) w.push('Phần (' + (i + 1) + ') chưa có đáp án'); }); }
    else if (q.type === 'compose') { if (!(q.answers || []).length) w.push('Chưa có đáp án'); if ((q.words || []).length < 2) w.push('Cần ít nhất 2 từ/cụm cho sẵn'); }
    else if (q.type === 'rewrite') { if (!(q.answers || []).length) w.push('Chưa có đáp án'); if (!String(q.prompt || '').trim()) w.push('Thiếu câu gốc'); }
    return w;
  }
  const qSummary = (q) => plain(q.target || q.word || q.sentence || q.prompt || q.text || q.passage || q.script || (q.parts || []).join(' ') || '').replace(/\{\{|\}\}/g, '').slice(0, 70);

  /* ---------- Giao diện chung ---------- */
  function modal(content, title) {
    const m = h('div', { class: 'modal' }, h('div', { class: 'box' }, h('div', { class: 'row', style: { marginBottom: '8px' } }, h('h2', { style: { margin: 0, flex: 1 }, text: title || '' }), h('button', { type: 'button', class: 'btn sm', onclick: () => close() }, '✕ Đóng')), content));
    let onClose = null; const close = () => { onClose && onClose(); m.remove(); };
    document.body.append(m); return { close, onClose: (f) => { onClose = f; } };
  }
  const copy = (txt) => { (navigator.clipboard ? navigator.clipboard.writeText(txt) : Promise.reject()).then(() => C.toast('Đã chép link ✓'), () => prompt('Chép link này:', txt)); };
  const linkOf = (id) => location.origin + '/#/a/' + id;

  function showLogin(msg) {
    C.LS.set('adm_token', '');
    const pw = h('input', { type: 'password', placeholder: 'Mật khẩu quản trị', autocomplete: 'current-password' });
    const err = h('div', { class: 'bad-text', style: { minHeight: '1.4em' }, text: msg || '' });
    const go = guard(async () => {
      err.textContent = '';
      try { const r = await C.api('/admin/login', { method: 'POST', body: { password: pw.value } }); C.LS.set('adm_token', r.token); showApp(); }
      catch (e) { err.textContent = e.status === 401 ? 'Sai mật khẩu.' : errMsg(e); }
    });
    pw.addEventListener('keydown', (e) => { if (e.key === 'Enter') go(); });
    root.replaceChildren(h('div', { class: 'wrap', style: { maxWidth: '420px', paddingTop: '60px' } }, h('div', { class: 'card center' }, h('div', { style: { fontSize: '3rem' }, text: site.mascot || '🔐' }), h('h2', { text: 'Khu vực quản trị' }), pw, err, h('button', { class: 'btn primary', style: { marginTop: '8px' }, type: 'button', onclick: go }, 'Đăng nhập'), h('p', { class: 'hint', text: 'Học sinh không cần đăng nhập. Chỉ giáo viên mới dùng trang này.' }))));
    pw.focus();
  }

  function showApp() {
    const view = h('div', { id: 'view' });
    const tabs = h('div', { class: 'tabs' });
    const defs = [['list', '📚 Bài tập'], ['edit', '✏️ Soạn bài'], ['results', '📊 Kết quả'], ['theme', '🎨 Giao diện'], ['help', '❓ Hướng dẫn']];
    defs.forEach(([k, label]) => tabs.append(h('button', { type: 'button', 'data-k': k, onclick: () => go(k) }, label)));
    root.replaceChildren(h('div', { class: 'wrap' }, h('div', { class: 'row' }, h('h1', { style: { margin: 0, flex: 1 }, text: (site.mascot || '🦄') + ' Quản trị' }), h('a', { class: 'btn sm', href: '/', target: '_blank' }, '👀 Xem trang học sinh'), h('button', { class: 'btn sm ghost', type: 'button', onclick: () => { if (dirty && !confirm('Có thay đổi chưa lưu. Đăng xuất?')) return; dirty = false; C.LS.set('adm_token', ''); showLogin(); } }, 'Đăng xuất')), tabs, view));
    window.__go = go;
    function go(k) {
      if (tab === 'edit' && k !== 'edit' && dirty && !confirm('Bài đang soạn chưa lưu. Rời khỏi trang này?')) return;
      if (tab === 'edit' && k !== 'edit' && dirty) dirty = false;
      tab = k; tabs.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.k === k));
      view.replaceChildren(h('div', { class: 'center' }, h('span', { class: 'spin' })));
      ({ list: viewList, edit: viewEdit, results: viewResults, theme: viewTheme, help: viewHelp })[k](view).catch((e) => { if (e.status === 401) showLogin('Phiên đăng nhập đã hết hạn.'); else view.replaceChildren(h('div', { class: 'card' }, '⚠ ' + errMsg(e))); });
    }
    go('list');
  }

  /* ---------- Tab: danh sách bài ---------- */
  async function viewList(view) {
    asgList = await C.api('/admin/assignments', { admin: true });
    const lvl = (id) => { const l = site.levels.find((x) => x.id === id); return l ? (l.emoji || '') + ' ' + l.vi : id || '—'; };
    const filter = h('select', {}, h('option', { value: '', text: 'Tất cả lớp / trình độ' }), ...site.levels.map((l) => h('option', { value: l.id, text: (l.emoji || '') + ' ' + l.vi })));
    const body = h('div', {});
    // Gộp nhiều bài thành 1 đề
    const picked = []; // id theo thứ tự chọn
    const mTitle = h('input', { class: 'ctl', placeholder: 'Tên đề hoàn chỉnh, VD: Đề kiểm tra Unit 4' });
    const mList = h('div', {});
    const mChosen = h('div', {});
    const mergePanel = h('div', { class: 'card', style: { display: 'none', marginBottom: '12px' } }, h('h3', { text: '🧩 Gộp nhiều bài thành 1 đề hoàn chỉnh' }),
      h('p', { class: 'hint', text: 'Tick các bài cần gộp (theo thứ tự tick), chỉnh thứ tự ở khung “Thứ tự trong đề”. Mỗi bài trở thành 1 phần có tiêu đề riêng; số câu đánh liên tục. Đề mới là BẢN SAO – sửa bài gốc sau này sẽ không đổi đề đã gộp. Đề được tạo ở trạng thái chưa đăng để bạn xem lại.' }),
      F('Tên đề', mTitle), h('div', { class: 'two' }, h('div', {}, h('b', { text: 'Chọn bài' }), mList), h('div', {}, h('b', { text: 'Thứ tự trong đề' }), mChosen)),
      h('div', { class: 'row', style: { marginTop: '8px' } }, h('button', { type: 'button', class: 'btn primary', onclick: guard(async () => {
        if (picked.length < 2) { C.toast('Chọn ít nhất 2 bài để gộp'); return; }
        const docs = []; for (const id of picked) docs.push(await C.api('/admin/assignments/' + id, { admin: true }));
        const qs = [], notes = []; let mins = 0;
        docs.forEach((d) => {
          (d.questions || []).forEach((q, i) => { const c = JSON.parse(JSON.stringify(q)); c.id = 'q' + rid() + rid(); if (i === 0 && !c.section) c.section = d.title; qs.push(c); });
          if (d.notes && d.notes.trim()) notes.push('<h3>' + esc(d.title) + '</h3>' + d.notes);
          mins += (d.settings && Number(d.settings.timeLimitMin)) || 0;
        });
        cur = Object.assign(blankAssignment(), { title: mTitle.value.trim() || ('Đề tổng hợp – ' + docs.map((d) => d.title).join(' + ')).slice(0, 120), level: docs[0].level || '', notes: notes.join('<hr>'), questions: qs });
        cur.settings = Object.assign({}, docs[0].settings || {}, { timeLimitMin: mins }); dirty = true; window.__go('edit'); C.toast('Đã gộp ' + qs.length + ' mục từ ' + docs.length + ' bài ✓ – xem lại rồi bấm Lưu', 5000); }) }, '🧩 Tạo đề gộp'), h('button', { type: 'button', class: 'btn ghost', onclick: () => { mergePanel.style.display = 'none'; } }, 'Đóng')));
    const drawMerge = () => {
      const t = (id) => (asgList.find((a) => a.id === id) || {}).title || id;
      mList.replaceChildren(...asgList.map((a) => { const c = h('input', { type: 'checkbox', checked: picked.includes(a.id) }); c.addEventListener('change', () => { const k = picked.indexOf(a.id); if (c.checked && k < 0) picked.push(a.id); else if (!c.checked && k >= 0) picked.splice(k, 1); drawMerge(); }); return h('label', { class: 'mergeitem' }, c, h('span', { class: 'grow', text: a.title }), h('span', { class: 'hint', text: a.qCount + ' câu' })); }));
      mChosen.replaceChildren(...(picked.length ? picked.map((id, i) => h('div', { class: 'mergeitem' }, h('b', { text: 'Phần ' + (i + 1) }), h('span', { class: 'grow', text: t(id) }),
        h('button', { type: 'button', class: 'btn sm', onclick: () => { if (i > 0) { [picked[i - 1], picked[i]] = [picked[i], picked[i - 1]]; drawMerge(); } } }, '▲'),
        h('button', { type: 'button', class: 'btn sm', onclick: () => { if (i < picked.length - 1) { [picked[i + 1], picked[i]] = [picked[i], picked[i + 1]]; drawMerge(); } } }, '▼'))) : [h('div', { class: 'hint', text: 'Chưa chọn bài nào.' })]));
    };
    drawMerge();
    const draw = () => {
      const items = asgList.filter((a) => !filter.value || a.level === filter.value);
      if (!items.length) { body.replaceChildren(h('div', { class: 'card center' }, h('div', { style: { fontSize: '2.5rem' }, text: '🌱' }), h('p', { text: 'Chưa có bài tập nào. Bấm “Bài mới” hoặc thử “Tạo bài mẫu”.' }))); return; }
      const rows = items.map((a) => h('tr', {},
        h('td', {}, h('b', { text: a.title }), h('div', { class: 'hint', text: a.id })),
        h('td', { text: lvl(a.level) }), h('td', { text: a.qCount }),
        h('td', {}, h('button', { class: 'btn sm ' + (a.published ? 'alt' : 'ghost'), type: 'button', title: 'Bật/tắt hiển thị cho học sinh', onclick: guard(async () => { const full = await C.api('/admin/assignments/' + a.id, { admin: true }); full.published = !a.published; await C.api('/admin/assignments/' + a.id, { method: 'PUT', admin: true, body: full }); a.published = full.published; draw(); C.toast(full.published ? 'Đã đăng ✓' : 'Đã ẩn'); }) }, a.published ? '🟢 Đang đăng' : '⚪ Bản nháp')),
        h('td', { class: 'hint', text: fmtDate(a.updatedAt) }),
        h('td', {}, h('div', { class: 'row' },
          h('button', { class: 'btn sm primary', type: 'button', onclick: guard(() => editAssignment(a.id)) }, 'Sửa'),
          h('button', { class: 'btn sm', type: 'button', onclick: () => copy(linkOf(a.id)) }, '🔗 Chép link'),
          h('button', { class: 'btn sm', type: 'button', onclick: guard(async () => { resultsFilter = a.id; window.__go('results'); }) }, '📊'),
          h('button', { class: 'btn sm', type: 'button', onclick: guard(async () => { const full = await C.api('/admin/assignments/' + a.id, { admin: true }); full.title += ' (bản sao)'; full.published = false; const nid = slug(full.title) + '-' + rid(); full.id = nid; await C.api('/admin/assignments/' + nid, { method: 'PUT', admin: true, body: full }); C.toast('Đã nhân bản ✓'); window.__go('list'); }) }, '🗐'),
          h('button', { class: 'btn sm danger', type: 'button', onclick: guard(async () => { if (!confirm('Xóa bài “' + a.title + '”? (Kết quả học sinh đã nộp vẫn được giữ)')) return; await C.api('/admin/assignments/' + a.id, { method: 'DELETE', admin: true }); asgList = asgList.filter((x) => x.id !== a.id); draw(); }) }, '🗑')))));
      body.replaceChildren(h('div', { class: 'tablewrap' }, h('table', { class: 't' }, h('thead', {}, h('tr', {}, ...['Bài tập', 'Lớp', 'Số câu', 'Trạng thái', 'Cập nhật', ''].map((x) => h('th', { text: x })))), h('tbody', {}, ...rows))));
    };
    // Tạo cả đề bằng AI từ ảnh / Word / văn bản
    const exTxt = h('textarea', { rows: 6, class: 'ctl', placeholder: 'Dán toàn bộ câu trả lời của AI (khối JSON) vào đây…' });
    const exSt = h('div', { class: 'hint' });
    const exLevel = h('select', {}, ...site.levels.map((l) => h('option', { value: l.id, text: (l.emoji || '') + ' ' + l.vi })));
    const examPanel = h('div', { class: 'card', style: { display: 'none', marginBottom: '12px' } }, h('h3', { text: '🤖 Tạo cả đề từ ảnh / file Word bằng AI' }),
      h('ol', { class: 'hint', style: { paddingLeft: '18px' } },
        h('li', { text: 'Bấm “Chép prompt tạo đề”.' }),
        h('li', { text: 'Mở ChatGPT / Claude / Gemini, dán prompt, rồi đính kèm ảnh chụp đề hoặc file Word (hoặc dán chữ) ngay bên dưới.' }),
        h('li', { text: 'Chép toàn bộ câu trả lời của AI, dán vào ô dưới, chọn lớp rồi bấm “Tạo đề”.' }),
        h('li', { text: 'Đề mở ra ở trạng thái CHƯA đăng, với tên đề, các phần, đáp án và lời giải thích do AI soạn. Bạn kiểm tra các câu có ⚠ rồi bật đăng.' })),
      h('div', { class: 'row' }, h('button', { type: 'button', class: 'btn alt', onclick: async () => { try { await navigator.clipboard.writeText(I.AI_PROMPT_EXAM); C.toast('Đã chép prompt tạo đề ✓'); } catch (e) { exTxt.value = I.AI_PROMPT_EXAM; exTxt.select(); C.toast('Prompt đã hiện trong ô, hãy chép thủ công'); } } }, '📋 Chép prompt tạo đề'), h('span', { text: 'Lớp:' }), exLevel), exTxt, exSt,
      h('div', { class: 'row', style: { marginTop: '8px' } }, h('button', { type: 'button', class: 'btn primary', onclick: () => {
        let r; try { r = I.parseJson(exTxt.value); } catch (e) { exSt.textContent = '⚠ ' + e.message; return; }
        if (!r.questions.length) { exSt.textContent = '⚠ Không có câu hỏi nào. ' + r.errors.join(' '); return; }
        const m = r.meta || {};
        cur = Object.assign(blankAssignment(), { title: m.title || 'Đề mới từ AI', titleEn: m.titleEn || '', level: exLevel.value, notes: m.notes ? m.notes.split(/\n{2,}|\n/).map((x) => '<p>' + esc(x) + '</p>').join('') : '', questions: r.questions.map((q) => Object.assign(q, { _open: false })) });
        dirty = true; window.__go('edit'); C.toast('Đã tạo đề ' + r.questions.length + ' mục ✓ – kiểm tra các câu có dấu ⚠' + (r.errors.length ? ' (bỏ qua ' + r.errors.length + ' mục lỗi)' : ''), 5000); } }, '✨ Tạo đề')));
    filter.addEventListener('change', draw);
    view.replaceChildren(h('div', { class: 'row', style: { marginBottom: '10px' } },
      h('button', { class: 'btn primary', type: 'button', onclick: () => { cur = blankAssignment(); dirty = false; window.__go('edit'); } }, '➕ Bài mới'),
      h('button', { class: 'btn alt', type: 'button', onclick: () => { cur = window.makeSample(); cur._new = true; dirty = true; window.__go('edit'); } }, '✨ Tạo bài mẫu (đủ 8 dạng)'),
      h('button', { class: 'btn alt', type: 'button', onclick: () => mergePanel.style.display = mergePanel.style.display === 'none' ? 'block' : 'none' }, '🧩 Gộp thành đề hoàn chỉnh'),
      h('button', { class: 'btn alt', type: 'button', onclick: () => examPanel.style.display = examPanel.style.display === 'none' ? 'block' : 'none' }, '🤖 Tạo cả đề từ ảnh / Word'),
      h('span', { style: { flex: 1 } }), h('div', { style: { minWidth: '220px' } }, filter)), mergePanel, examPanel, body);
    draw();
  }
  const blankAssignment = () => ({ _new: true, title: '', titleEn: '', level: (site.levels[0] || {}).id || '', published: false, order: 0, settings: { instant: false, shuffleOptions: false, timeLimitMin: 0 }, notes: '', questions: [] });
  async function editAssignment(id) { cur = await C.api('/admin/assignments/' + id, { admin: true }); cur.settings = cur.settings || {}; dirty = false; window.__go('edit'); }

  /* ---------- Tab: soạn bài ---------- */
  function buildDoc() {
    const doc = JSON.parse(JSON.stringify(cur, (k, v) => (k.startsWith('_') ? undefined : v)));
    doc.notes = rte ? rte.getHtml() : cur.notes; return doc;
  }
  async function viewEdit(view) {
    if (!cur) { view.replaceChildren(h('div', { class: 'card center' }, h('p', { text: 'Chưa chọn bài nào.' }), h('button', { class: 'btn primary', type: 'button', onclick: () => { cur = blankAssignment(); window.__go('edit'); } }, '➕ Tạo bài mới'))); return; }
    cur.settings = cur.settings || {}; cur.questions = cur.questions || [];
    cur.questions.forEach((q) => { if (!q.id) q.id = 'q' + rid() + rid(); });
    const levelSel = h('select', {}, ...site.levels.map((l) => h('option', { value: l.id, text: (l.emoji || '') + ' ' + l.vi + ' · ' + l.en })), ...(cur.level && !site.levels.some((l) => l.id === cur.level) ? [h('option', { value: cur.level, text: cur.level })] : []));
    levelSel.value = cur.level; levelSel.addEventListener('change', () => { cur.level = levelSel.value; touch(); });
    const chk = (obj, key, label) => { const c = h('input', { type: 'checkbox', checked: !!obj[key] }); c.addEventListener('change', () => { obj[key] = c.checked; touch(); }); return h('label', { style: { display: 'flex', gap: '8px', alignItems: 'center', fontWeight: 700 } }, c, label); };

    const meta = h('div', { class: 'card' },
      h('div', { class: 'two' }, F('Tên bài (tiếng Việt)', input(cur, 'title', { ph: 'VD: Unit 4 – Phrasal verbs' })), F('Title (English, optional)', input(cur, 'titleEn'))),
      h('div', { class: 'two' }, F('Lớp / trình độ', levelSel), F('Thứ tự hiển thị (số nhỏ lên trước)', input(cur, 'order', { type: 'number' }))),
      h('div', { class: 'row', style: { marginTop: '10px', gap: '20px' } },
        chk(cur, 'published', '🟢 Đăng cho học sinh làm'), chk(cur.settings, 'instant', '⚡ Hiện đáp án & giải thích ngay sau mỗi câu'), chk(cur.settings, 'shuffleOptions', '🔀 Xáo trộn đáp án trắc nghiệm'),
        h('label', { style: { display: 'flex', gap: '8px', alignItems: 'center', fontWeight: 700 } }, '⏰ Giới hạn (phút, 0 = không):', h('input', { type: 'number', min: 0, style: { width: '80px' }, value: cur.settings.timeLimitMin || 0, oninput: (e) => { cur.settings.timeLimitMin = Number(e.target.value) || 0; touch(); } }))));

    rte = makeRte(cur.notes);
    const notes = h('div', { class: 'card' }, h('h3', { text: '📌 Ghi chú trước bài tập' }), h('div', { class: 'hint', text: 'Học sinh thấy phần này trước khi làm (và xem lại được trong lúc làm). Chèn chữ, ảnh (tải lên hoặc dán), link/nhúng Google Drive ngữ pháp. File Drive cần chia sẻ “Bất kỳ ai có đường liên kết”.' }), rte.el);

    // Nhập bằng AI (khuyên dùng)
    const aiTxt = h('textarea', { rows: 7, class: 'ctl', placeholder: 'Dán toàn bộ câu trả lời của AI (khối JSON) vào đây…' });
    const aiStatus = h('div', { class: 'hint' });
    const aiPanel = h('details', { class: 'card', style: { marginTop: '12px' }, open: true }, h('summary', { style: { fontWeight: 800, cursor: 'pointer' }, text: '🤖 Nhập nhanh bằng AI (khuyên dùng) – AI soạn luôn lời giải thích' }),
      h('ol', { class: 'hint', style: { paddingLeft: '18px' } },
        h('li', { text: 'Bấm “Chép prompt chuẩn”.' }),
        h('li', { text: 'Mở ChatGPT / Claude / Gemini, dán prompt, rồi dán đề (chữ) hoặc đính kèm ảnh / file Word ngay bên dưới prompt.' }),
        h('li', { text: 'Chép toàn bộ câu trả lời của AI, dán vào ô dưới và bấm “Thêm vào bài”.' }),
        h('li', { text: 'Các câu mới có dấu ⚠: kiểm tra đáp án, chỉnh lời giải thích rồi bấm “✓ Đã kiểm tra”.' })),
      h('div', { class: 'row' }, h('button', { type: 'button', class: 'btn alt', onclick: async () => {
        try { await navigator.clipboard.writeText(I.AI_PROMPT); C.toast('Đã chép prompt ✓ – dán vào AI'); }
        catch (e) { aiTxt.value = I.AI_PROMPT; aiTxt.select(); C.toast('Không tự chép được – prompt đã hiện trong ô, hãy chép thủ công'); } } }, '📋 Chép prompt chuẩn')), aiTxt, aiStatus,
      h('div', { class: 'row', style: { marginTop: '8px' } }, h('button', { type: 'button', class: 'btn primary', onclick: () => {
        let r; try { r = I.parseJson(aiTxt.value); } catch (e) { aiStatus.textContent = '⚠ ' + e.message; return; }
        if (!r.questions.length) { aiStatus.textContent = '⚠ Không có câu hỏi nào. ' + r.errors.join(' '); return; }
        r.questions.forEach((q) => { q._open = false; cur.questions.push(q); }); aiTxt.value = '';
        aiStatus.textContent = r.errors.length ? 'Đã thêm ' + r.questions.length + ' câu. Bỏ qua: ' + r.errors.join('; ') : ''; touch(); drawQs(); C.toast('Đã thêm ' + r.questions.length + ' câu ✓ – kiểm tra các câu có dấu ⚠'); } }, '➕ Thêm vào bài')));

    // Nhập hàng loạt từ cần đọc (chấm phát âm)
    const spTxt = h('textarea', { rows: 8, class: 'ctl', placeholder: 'Mỗi dòng một từ hoặc câu. Có thể thêm phiên âm và nghĩa, ngăn bằng dấu |\n\nthrough | /θruː/ | qua, xuyên qua\nthought | /θɔːt/\nI have been learning English for three years.' });
    const spThr = h('input', { type: 'number', value: '70', min: '30', max: '100', class: 'ctl', style: { width: '80px' } });
    const spPanel = h('details', { class: 'card', style: { marginTop: '12px' } }, h('summary', { style: { fontWeight: 800, cursor: 'pointer' }, text: '🎤 Nhập hàng loạt từ cho bài “Đọc & chấm phát âm”' }),
      h('p', { class: 'hint', text: 'Dán danh sách (từ Word, Excel, Quizlet…): mỗi dòng thành 1 câu đọc. Cú pháp mỗi dòng: từ | phiên âm | nghĩa (phiên âm và nghĩa có thể bỏ trống). Nếu chỉ có 1 dòng, các từ ngăn bằng dấu phẩy cũng được tách ra.' }),
      spTxt, h('div', { class: 'row', style: { marginTop: '8px' } }, h('span', { text: 'Ngưỡng đạt (%):' }), spThr,
        h('button', { type: 'button', class: 'btn primary', onclick: () => {
          let lines = spTxt.value.split(/\r?\n/).map((x) => x.trim()).filter(Boolean);
          if (lines.length === 1 && !lines[0].includes('|') && lines[0].includes(',')) lines = lines[0].split(',').map((x) => x.trim()).filter(Boolean);
          if (!lines.length) { C.toast('Chưa có từ nào'); return; }
          const th = Math.min(100, Math.max(30, Number(spThr.value) || 70));
          lines.forEach((ln) => { const [t, ipa, vi] = ln.split('|').map((x) => x.trim()); const q = newQ.speak(); q.target = t; q.ipa = ipa || ''; q.explain = vi || ''; q.threshold = th; q._open = false; cur.questions.push(q); });
          spTxt.value = ''; touch(); drawQs(); C.toast('Đã thêm ' + lines.length + ' từ/câu ✓'); } }, '➕ Thêm tất cả'),
        h('button', { type: 'button', class: 'btn sm alt', onclick: guard(async () => {
          const todo = cur.questions.filter((q) => q.type === 'speak' && !q.audio && /^[A-Za-z'-]+$/.test(String(q.target || '').trim())); if (!todo.length) { C.toast('Không có từ đơn nào chưa có giọng mẫu'); return; }
          let ok = 0; for (let i = 0; i < todo.length; i++) { C.toast('Đang lấy giọng mẫu ' + (i + 1) + '/' + todo.length + '…', 3000); const u = await dictAudio(todo[i].target); if (u) { todo[i].audio = u; ok++; } }
          touch(); drawQs(); C.toast('Đã lấy ' + ok + '/' + todo.length + ' giọng người thật ✓ (từ không có sẽ dùng giọng máy)', 5000); }) }, '📖 Lấy giọng người thật cho các từ đã thêm')));

    // Nhập từ Word / ảnh / văn bản (cách cũ)
    const txt = h('textarea', { rows: 8, placeholder: I.FORMAT_HELP, class: 'ctl' });
    const status = h('div', { class: 'hint' });
    const fileIn = h('input', { type: 'file', accept: '.docx,image/*', multiple: true, hidden: true });
    fileIn.addEventListener('change', guard(async () => {
      for (const f of Array.from(fileIn.files)) {
        if (/\.docx$/i.test(f.name)) { status.textContent = 'Đang đọc Word…'; txt.value += (txt.value ? '\n\n' : '') + await I.docxToText(f); }
        else if (/^image\//.test(f.type)) { status.textContent = 'Đang nhận dạng chữ trong ảnh (lần đầu hơi lâu)…'; txt.value += (txt.value ? '\n\n' : '') + await I.imageToText(f, (p) => { status.textContent = 'Nhận dạng chữ: ' + p + '%'; }); }
        else status.textContent = 'File “' + f.name + '” chưa hỗ trợ (hãy lưu Word thành .docx).';
      }
      status.textContent = 'Xong. Hãy xem lại văn bản (OCR có thể sai chữ) rồi bấm “Phân tích thành câu hỏi”.'; fileIn.value = '';
    }));
    const importer = h('details', { class: 'card', style: { marginTop: '12px' } }, h('summary', { style: { fontWeight: 800, cursor: 'pointer' }, text: '📥 Cách cũ: đọc trực tiếp từ Word / ảnh (dễ lỗi hơn)' }),
      h('p', { class: 'hint', text: 'Chọn file .docx hoặc ảnh chụp đề → văn bản hiện bên dưới → chỉnh lại nếu cần → bấm Phân tích. Câu nhập vào có dấu ⚠ để bạn kiểm tra đáp án trước khi đăng. Trắc nghiệm có 4 đáp án A–D; câu không có đáp án A–D sẽ thành bài điền từ.' }),
      h('div', { class: 'row' }, h('button', { type: 'button', class: 'btn alt', onclick: () => fileIn.click() }, '📎 Chọn file Word / ảnh'), fileIn, status), txt,
      h('div', { class: 'row', style: { marginTop: '8px' } }, h('button', { type: 'button', class: 'btn primary', onclick: () => {
        const qs = I.parseText(txt.value); if (!qs.length) { C.toast('Chưa nhận ra câu hỏi nào. Mỗi câu cần bắt đầu bằng “1.” “2.” …'); return; }
        qs.forEach((q) => { q._open = false; cur.questions.push(q); }); txt.value = ''; touch(); drawQs(); C.toast('Đã thêm ' + qs.length + ' câu ✓ – kiểm tra các câu có dấu ⚠'); } }, '⚙ Phân tích thành câu hỏi'), h('button', { type: 'button', class: 'btn sm ghost', onclick: () => { txt.value = I.FORMAT_HELP; } }, 'Xem mẫu định dạng')));

    // Danh sách câu hỏi
    const qbox = h('div', {}); const counter = h('b', {});
    function drawQs() {
      qbox.innerHTML = ''; let total = 0;
      cur.questions.forEach((q, i) => {
        total += (q.type === 'reading' || q.type === 'listening') ? q.items.length : q.type === 'cloze' ? q.blanks.length : q.type === 'passfix' ? (q.items || []).length : 1;
        const warns = validate(q);
        const move = (d) => (e) => { e.preventDefault(); e.stopPropagation(); const j = i + d; if (j < 0 || j >= cur.questions.length) return; [cur.questions[i], cur.questions[j]] = [cur.questions[j], cur.questions[i]]; touch(); drawQs(); };
        const sbtn = (label, title, fn, cls) => h('button', { type: 'button', class: 'btn sm ' + (cls || ''), title, onclick: fn }, label);
        const det = h('details', { class: 'qedit' + (q._review ? ' review' : ''), open: !!q._open },
          h('summary', { style: { cursor: 'pointer' } }, h('span', { class: 'qh' },
            h('span', { class: 'qno', text: '#' + (i + 1) }), h('span', { class: 'qtype', text: typeName(q.type) }), warns.length || q._review ? h('span', { class: 'pill gray', style: { background: 'var(--c3s)' }, text: '⚠ ' + (warns[0] || 'Cần kiểm tra'), title: warns.join('\n') }) : null,
            h('span', { class: 'hint sp', text: qSummary(q) }),
            sbtn('▲', 'Lên', move(-1)), sbtn('▼', 'Xuống', move(1)),
            sbtn('🗐', 'Nhân bản', (e) => { e.preventDefault(); e.stopPropagation(); const c = JSON.parse(JSON.stringify(q)); c.id = 'q' + rid() + rid(); c._open = true; cur.questions.splice(i + 1, 0, c); touch(); drawQs(); }),
            sbtn('🗑', 'Xóa', (e) => { e.preventDefault(); e.stopPropagation(); if (!confirm('Xóa câu #' + (i + 1) + '?')) return; cur.questions.splice(i, 1); touch(); drawQs(); }, 'danger'))),
          h('div', { class: 'hint', style: { marginBottom: '4px' } }, F('📑 Tên phần (tuỳ chọn) – hiện thành tiêu đề phần ngay trước câu này', input(q, 'section', { ph: 'VD: Part I – Pronunciation' }))),
          editorFor(q),
          q._review ? h('div', { style: { marginTop: '8px' } }, h('button', { type: 'button', class: 'btn sm alt', onclick: () => { delete q._review; delete q._missing; touch(); drawQs(); } }, '✓ Đã kiểm tra câu này')) : null);
        det.addEventListener('toggle', () => { q._open = det.open; });
        qbox.append(det);
      });
      counter.textContent = cur.questions.length + ' mục · ' + total + ' câu tính điểm';
      if (!cur.questions.length) qbox.append(h('div', { class: 'card center hint', text: 'Chưa có câu hỏi. Chọn một dạng ở thanh bên dưới để thêm câu.' }));
    }
    const addBar = h('div', { class: 'card', style: { position: 'sticky', bottom: '8px', zIndex: 10 } }, h('div', { class: 'row' }, h('b', { text: '➕ Thêm câu:' }),
      ...TYPES.map(([k, name, ic]) => h('button', { type: 'button', class: 'btn sm', onclick: () => { const q = newQ[k](); q.id = 'q' + rid() + rid(); q._open = true; cur.questions.push(q); touch(); drawQs(); qbox.lastElementChild.scrollIntoView({ behavior: 'smooth', block: 'center' }); } }, ic + ' ' + name))));

    const saveBar = h('div', { class: 'card row', style: { position: 'sticky', top: '4px', zIndex: 12 } },
      h('button', { class: 'btn primary', type: 'button', onclick: guard(save) }, '💾 Lưu'),
      h('button', { class: 'btn alt', type: 'button', onclick: () => preview() }, '👁 Xem thử'),
      h('span', { id: 'dirty', class: 'pill pink', hidden: !dirty, text: '● Chưa lưu' }), counter, h('span', { style: { flex: 1 } }),
      h('span', { id: 'sharelink' }),
      h('button', { class: 'btn sm ghost', type: 'button', onclick: () => window.__go('list') }, '← Danh sách'));

    async function save() {
      const doc = buildDoc();
      if (!doc.title.trim()) { C.toast('Hãy nhập tên bài trước khi lưu'); return; }
      const problems = []; cur.questions.forEach((q, i) => validate(q).forEach((w) => problems.push('#' + (i + 1) + ' ' + w)));
      if (problems.length && !confirm('Có ' + problems.length + ' cảnh báo:\n\n' + problems.slice(0, 8).join('\n') + (problems.length > 8 ? '\n…' : '') + '\n\nVẫn lưu?')) return;
      if (!cur.id) cur.id = slug(doc.title) + '-' + rid();
      doc.id = cur.id;
      await C.api('/admin/assignments/' + cur.id, { method: 'PUT', admin: true, body: doc });
      cur._new = false; cur.notes = doc.notes; dirty = false; document.getElementById('dirty').hidden = true; C.toast('Đã lưu ✓'); showShare();
    }
    function showShare() { const s = document.getElementById('sharelink'); s.replaceChildren(); if (cur.id && !cur._new) s.append(h('button', { class: 'btn sm', type: 'button', onclick: () => copy(linkOf(cur.id)) }, '🔗 Chép link bài này')); }
    function preview() {
      const doc = buildDoc(); const host = h('div', {}); const m = modal(host, '👁 Xem thử (không gửi kết quả)');
      const nb = doc.notes && doc.notes.trim() ? h('details', { class: 'notes', open: true }, h('summary', {}, h('b', { text: '📌 ' + C.tOne('notes', 'vi') })), h('div', { class: 'notes-body', html: C.sanitize(doc.notes) })) : null;
      const p = E.play(host, doc, { preview: true, notesNode: nb, onExit: () => m.close() }); m.onClose(() => p.destroy());
    }
    view.replaceChildren(saveBar, meta, h('div', { style: { height: '12px' } }), notes, aiPanel, spPanel, importer, h('h2', { text: '📝 Câu hỏi' }), qbox, addBar);
    drawQs(); showShare();
  }

  /* ---------- Tab: kết quả ---------- */
  let resultsFilter = '';
  async function viewResults(view) {
    if (!asgList.length) asgList = await C.api('/admin/assignments', { admin: true });
    const titleOf = (id) => (asgList.find((a) => a.id === id) || {}).title || id;
    const sel = h('select', {}, h('option', { value: '', text: 'Tất cả bài tập' }), ...asgList.map((a) => h('option', { value: a.id, text: a.title }))); sel.value = resultsFilter;
    const q = h('input', { type: 'search', placeholder: 'Tìm tên học sinh…' });
    const onlyFirst = h('input', { type: 'checkbox' });
    const out = h('div', {});
    let data = [];
    async function load() {
      out.replaceChildren(h('div', { class: 'center' }, h('span', { class: 'spin' })));
      data = await C.api('/admin/results?limit=800' + (sel.value ? '&assignment=' + encodeURIComponent(sel.value) : ''), { admin: true }); resultsFilter = sel.value; draw();
    }
    function draw() {
      const kw = q.value.trim().toLowerCase();
      const rows = data.filter((r) => (!kw || (r.name + ' ' + r.className).toLowerCase().includes(kw)) && (!onlyFirst.checked || !r.redo));
      const firsts = rows.filter((r) => !r.redo);
      const avg = firsts.length ? Math.round(firsts.reduce((s, r) => s + r.percent, 0) / firsts.length) : 0;
      // câu sai nhiều nhất (chỉ tính lần làm đầu)
      const stat = {};
      firsts.forEach((r) => (r.details || []).forEach((d) => { const k = r.assignmentId + '|' + d.id; const s = stat[k] || (stat[k] = { a: r.assignmentId, no: d.no, prompt: d.prompt, expected: d.expected, n: 0, bad: 0 }); s.n++; if (!d.ok) s.bad++; }));
      const hard = Object.values(stat).filter((s) => s.bad > 0).sort((a, b) => (b.bad / b.n) - (a.bad / a.n) || b.bad - a.bad).slice(0, 10);
      const table = h('table', { class: 't' }, h('thead', {}, h('tr', {}, ...['Thời gian', 'Học sinh', 'Lớp', 'Bài', 'Điểm', '%', 'Làm', ''].map((x) => h('th', { text: x })))), h('tbody', {}));
      const tb = table.querySelector('tbody');
      rows.forEach((r) => {
        const det = h('tr', { hidden: true }, h('td', { colspan: 8 }, detailBox(r)));
        tb.append(h('tr', {},
          h('td', { text: fmtDate(r.submittedAt) }), h('td', {}, h('b', { text: r.name })), h('td', { text: r.className || '' }), h('td', { text: titleOf(r.assignmentId) }),
          h('td', { text: r.score + '/' + r.total }), h('td', {}, h('span', { class: 'pill ' + (r.percent >= 70 ? '' : 'pink'), text: r.percent + '%' })),
          h('td', { class: 'hint', text: (r.redo ? '🔁 sửa lỗi #' + r.round : 'Lần đầu') + (r.durationSec ? ' · ' + Math.floor(r.durationSec / 60) + "'" + String(r.durationSec % 60).padStart(2, '0') : '') }),
          h('td', {}, h('div', { class: 'row' }, h('button', { class: 'btn sm', type: 'button', onclick: () => { det.hidden = !det.hidden; } }, 'Chi tiết'),
            h('button', { class: 'btn sm danger', type: 'button', onclick: guard(async () => { if (!confirm('Xóa kết quả này?')) return; await C.api('/admin/results?key=' + encodeURIComponent(r.key), { method: 'DELETE', admin: true }); data = data.filter((x) => x.key !== r.key); draw(); }) }, '🗑')))));
        tb.append(det);
      });
      out.replaceChildren(
        h('div', { class: 'row', style: { margin: '8px 0' } }, h('span', { class: 'pill', text: rows.length + ' lượt nộp' }), h('span', { class: 'pill pink', text: 'Điểm TB (lần đầu): ' + avg + '%' })),
        rows.length ? h('div', { class: 'tablewrap' }, table) : h('div', { class: 'card center', text: 'Chưa có kết quả nào.' }),
        hard.length ? h('div', { class: 'card', style: { marginTop: '14px' } }, h('h3', { text: '🎯 Câu học sinh sai nhiều nhất' }), ...hard.map((s) => h('div', { class: 'detail' }, h('b', { text: titleOf(s.a) + ' · câu ' + s.no + ': ' }), s.prompt.slice(0, 160), h('div', { class: 'hint', text: 'Sai ' + s.bad + '/' + s.n + ' lượt · Đáp án: ' + s.expected.slice(0, 120) })))) : document.createDocumentFragment());
    }
    function detailBox(r) {
      const wrong = (r.details || []).filter((d) => !d.ok), right = (r.details || []).filter((d) => d.ok);
      const wrap = h('div', {}, wrong.length ? h('b', { class: 'bad-text', text: '❌ ' + wrong.length + ' câu sai' }) : h('b', { class: 'ok-text', text: '✔ Làm đúng hết!' }),
        ...wrong.map((d) => h('div', { class: 'detail' }, h('b', { text: 'Câu ' + d.no + ' (' + typeName(d.type) + '): ' }), d.prompt, h('div', {}, 'Em chọn/viết: ', h('b', { class: 'bad-text', text: d.user || '(bỏ trống)' })), h('div', {}, 'Đáp án: ', h('b', { class: 'ok-text', text: d.expected })))));
      if (right.length) { const more = h('details', {}, h('summary', { class: 'hint', text: 'Xem ' + right.length + ' câu đúng' }), ...right.map((d) => h('div', { class: 'detail ok' }, h('b', { text: 'Câu ' + d.no + ': ' }), d.prompt.slice(0, 160), h('div', {}, '→ ', d.user)))); wrap.append(more); }
      return wrap;
    }
    function csv() {
      const q2 = (s) => '"' + String(s == null ? '' : s).replace(/"/g, '""') + '"';
      const lines = [['Thời gian', 'Học sinh', 'Lớp', 'Bài tập', 'Điểm', 'Tổng', '%', 'Lần', 'Giây', 'Các câu sai'].map(q2).join(',')];
      data.forEach((r) => lines.push([fmtDate(r.submittedAt), r.name, r.className, titleOf(r.assignmentId), r.score, r.total, r.percent, r.redo ? 'sửa lỗi ' + r.round : 'lần đầu', r.durationSec, (r.details || []).filter((d) => !d.ok).map((d) => 'Câu ' + d.no + ': ' + d.user + ' → ' + d.expected).join(' | ')].map(q2).join(',')));
      const a = h('a', { href: URL.createObjectURL(new Blob(['\ufeff' + lines.join('\n')], { type: 'text/csv;charset=utf-8' })), download: 'ket-qua-' + new Date().toISOString().slice(0, 10) + '.csv' }); document.body.append(a); a.click(); a.remove();
    }
    sel.addEventListener('change', guard(load)); q.addEventListener('input', draw); onlyFirst.addEventListener('change', draw);
    view.replaceChildren(h('div', { class: 'card' }, h('div', { class: 'row' }, h('div', { class: 'grow' }, sel), h('div', { class: 'grow' }, q), h('label', { style: { fontWeight: 700 } }, onlyFirst, ' Chỉ lần làm đầu'), h('button', { class: 'btn sm', type: 'button', onclick: guard(load) }, '↻ Tải lại'), h('button', { class: 'btn sm alt', type: 'button', onclick: csv }, '⬇ Xuất Excel (CSV)'))), out);
    await load();
  }

  /* ---------- Tab: giao diện ---------- */
  async function viewTheme(view, keep) {
    // keep: giữ nguyên bản đang chỉnh (chưa lưu) khi vẽ lại trang, thay vì tải lại bản cũ từ máy chủ
    let raw = {}; if (!keep) { try { raw = await C.api('/site'); } catch (e) {} }
    site = keep || C.mergeSite(raw); const s = site; C.applyTheme(s);
    const live = () => { C.applyTheme(s); markDirty(); };
    let saved = true; const markDirty = () => { saved = false; };
    const pair = (label, key) => h('div', { class: 'two' }, F(label + ' (VI)', textIn(s[key], 'vi')), F(label + ' (EN)', textIn(s[key], 'en')));
    function textIn(obj, k) { const el = h('input', { type: 'text' }); el.value = obj[k] || ''; el.addEventListener('input', () => { obj[k] = el.value; markDirty(); }); return el; }
    const colorIn = (label, key) => { const el = h('input', { type: 'color', value: s[key], style: { height: '42px', padding: '2px' } }); el.addEventListener('input', () => { s[key] = el.value; s.preset = 'custom'; live(); }); return F(label, el); };
    const presets = h('div', { class: 'presets' });
    const drawPresets = () => { presets.replaceChildren(...Object.entries(C.PRESETS).map(([k, p]) => h('button', { type: 'button', class: 'preset' + (s.preset === k ? ' on' : ''), onclick: () => { Object.assign(s, p, { preset: k }); live(); window.__go_theme(); } }, p.name, ' ', h('span', { class: 'swatch' }, h('i', { style: { background: p.c1 } }), h('i', { style: { background: p.c2 } }), h('i', { style: { background: p.c3 } }))))); };
    drawPresets();
    const fontSel = h('select', {}, ...Object.keys({ Nunito: 1, 'Baloo 2': 1, Quicksand: 1, 'Be Vietnam Pro': 1 }).map((f) => h('option', { value: f, text: f }))); fontSel.value = s.font; fontSel.addEventListener('change', () => { s.font = fontSel.value; live(); });
    const langSel = h('select', {}, h('option', { value: 'both', text: 'Song ngữ Việt · Anh' }), h('option', { value: 'vi', text: 'Tiếng Việt' }), h('option', { value: 'en', text: 'English' })); langSel.value = s.defaultLang; langSel.addEventListener('change', () => { s.defaultLang = langSel.value; markDirty(); });
    const levels = h('div', {});
    const drawLevels = () => {
      levels.innerHTML = '';
      s.levels.forEach((l, i) => levels.append(h('div', { class: 'opt-row' }, h('input', { type: 'text', value: l.emoji || '', style: { width: '60px' }, oninput: (e) => { l.emoji = e.target.value; markDirty(); } }), h('input', { type: 'text', value: l.vi, placeholder: 'Tên tiếng Việt', oninput: (e) => { l.vi = e.target.value; markDirty(); } }), h('input', { type: 'text', value: l.en, placeholder: 'English name', oninput: (e) => { l.en = e.target.value; markDirty(); } }),
        h('button', { type: 'button', class: 'btn sm', onclick: () => { if (i > 0) { [s.levels[i - 1], s.levels[i]] = [s.levels[i], s.levels[i - 1]]; markDirty(); drawLevels(); } } }, '▲'), h('button', { type: 'button', class: 'btn sm danger', onclick: () => { if (!confirm('Xóa mục “' + l.vi + '”? Bài thuộc lớp này sẽ chuyển vào mục “khác”.')) return; s.levels.splice(i, 1); markDirty(); drawLevels(); } }, '✕'))));
      levels.append(h('button', { type: 'button', class: 'btn sm', onclick: () => { s.levels.push({ id: 'l' + rid(), vi: 'Lớp mới', en: 'New level', emoji: '📘' }); markDirty(); drawLevels(); } }, '+ Thêm lớp / trình độ'));
    }; drawLevels();
    const css = h('textarea', { rows: 5, placeholder: '/* CSS tuỳ chỉnh nâng cao (không bắt buộc) */\n.topbar{border-bottom-color:#f783ac}', class: 'ctl', style: { fontFamily: 'monospace' } }); css.value = s.customCss || ''; css.addEventListener('input', () => { s.customCss = css.value; live(); });
    const round = h('input', { type: 'range', min: 0, max: 32, value: s.round == null ? 18 : s.round }); round.addEventListener('input', () => { s.round = Number(round.value); live(); });
    window.__go_theme = () => viewTheme(document.getElementById('view'), s);
    view.replaceChildren(
      h('div', { class: 'card' }, h('h3', { text: '🎨 Chọn concept có sẵn' }), presets, h('p', { class: 'hint', text: 'Chọn xong có thể chỉnh tiếp từng màu bên dưới. Trang này đã áp dụng màu mới để bạn xem thử ngay.' })),
      h('div', { class: 'card', style: { marginTop: '12px' } }, h('h3', { text: '🖌️ Tuỳ chỉnh' }),
        h('div', { class: 'two' }, colorIn('Màu chính (nút, tiêu đề)', 'c1'), colorIn('Màu phụ', 'c2')), h('div', { class: 'two' }, colorIn('Màu nhấn (vàng)', 'c3'), h('div', {}, F('Bo góc thẻ', round))),
        h('div', { class: 'two' }, colorIn('Nền – màu 1', 'bg1'), colorIn('Nền – màu 2', 'bg2')),
        h('div', { class: 'two' }, F('Linh vật (emoji)', textIn(s, 'mascot')), F('Hoạ tiết nền (vài emoji)', (() => { const el = textIn(s, 'decor'); el.addEventListener('input', live); return el; })())),
        h('div', { class: 'two' }, F('Phông chữ', fontSel), F('Ngôn ngữ mặc định cho học sinh mới', langSel))),
      h('div', { class: 'card', style: { marginTop: '12px' } }, h('h3', { text: '🏫 Tên & lời chào' }), pair('Tên lớp / trang web', 'siteName'), pair('Khẩu hiệu', 'tagline'), pair('Thông báo nổi bật (để trống nếu không cần)', 'announce')),
      h('div', { class: 'card', style: { marginTop: '12px' } }, h('h3', { text: '🏷️ Các lớp / trình độ' }), levels),
      h('details', { class: 'card', style: { marginTop: '12px' } }, h('summary', { style: { fontWeight: 800, cursor: 'pointer' }, text: 'CSS nâng cao' }), css),
      h('div', { class: 'row', style: { margin: '14px 0 40px' } },
        h('button', { class: 'btn primary', type: 'button', onclick: guard(async () => { const body = JSON.parse(JSON.stringify(s)); await C.api('/admin/site', { method: 'PUT', admin: true, body }); site = C.mergeSite(body); saved = true; C.toast('Đã lưu giao diện ✓'); }) }, '💾 Lưu giao diện'),
        h('button', { class: 'btn ghost', type: 'button', onclick: () => { if (confirm('Đưa giao diện về mặc định? (chưa lưu cho đến khi bấm Lưu)')) { Object.keys(s).forEach((k) => delete s[k]); Object.assign(s, JSON.parse(JSON.stringify(C.DEFAULT_SITE))); C.applyTheme(s); window.__go_theme(); } } }, '↺ Mặc định')));
  }

  /* ---------- Tab: hướng dẫn ---------- */
  async function viewHelp(view) {
    const code = (s) => h('pre', { class: 'code', text: s });
    view.replaceChildren(h('div', { class: 'card' }, h('h2', { text: '❓ Hướng dẫn nhanh' }),
      h('h3', { text: '1. Giao bài cho học sinh' }), h('p', { html: 'Soạn bài → bật “🟢 Đăng cho học sinh làm” → <b>Lưu</b> → bấm “🔗 Chép link” rồi gửi link cho học sinh (Zalo, nhóm lớp…). Học sinh mở link, nhập tên và làm ngay, <b>không cần đăng nhập</b>. Muốn gửi cả lớp: gửi <code>' + esc(location.origin) + '</code> để các em tự chọn lớp.' }),
      h('h3', { text: '2. Cú pháp nhanh khi soạn' }), code('__chữ__           → gạch chân (dùng cho bài phát âm: b__oo__k)\n**chữ**           → in đậm\nĐiền từ:  She {{goes}} to school.   |  nhiều đáp án: {{don\'t|do not}}\nĐục lỗ:   Last summer, we [1] to Da Nang and [2] seafood.\nSắp xếp:  She / has lived / in Hanoi / since 2015.\nViết lại: mỗi dòng một đáp án chấp nhận được'),
      h('h3', { text: '3. Nhập câu hỏi bằng AI (khuyên dùng)' }), h('p', { text: 'Trong tab Soạn bài, mục “🤖 Nhập nhanh bằng AI”: chép prompt chuẩn → dán vào ChatGPT/Claude cùng đề (chữ, ảnh hoặc Word) → dán kết quả JSON về → AI đã soạn sẵn đáp án và lời giải thích, bạn chỉ cần chỉnh lại. Ảnh minh hoạ: copy ảnh rồi Cmd+V trong khung câu hỏi.' }), code(I.AI_PROMPT), h('h3', { text: '3b. Cách cũ: Word / ảnh' }), code(I.FORMAT_HELP), h('p', { class: 'hint', text: 'Word: dùng .docx. Chữ gạch chân trong Word được giữ lại (hữu ích cho bài phát âm); nếu bạn in đậm đúng 1 đáp án thì hệ thống coi đó là đáp án đúng. Ảnh: nhận dạng chữ (OCR) chạy ngay trên máy bạn, chữ in rõ nét cho kết quả tốt, chữ viết tay hoặc ảnh mờ có thể sai nhiều – luôn xem lại các câu có dấu ⚠.' }),
      h('h3', { text: '4. Ghi chú & Google Drive' }), h('p', { text: 'Trong tab Soạn bài, phần “Ghi chú trước bài tập” cho phép chèn chữ, ảnh (tải lên hoặc dán trực tiếp), nút mở file Drive (“Link Drive”) hoặc nhúng xem ngay trong trang (“Nhúng Drive”). Trên Google Drive nhớ chia sẻ file ở chế độ “Bất kỳ ai có đường liên kết – Người xem”.' }),
      h('h3', { text: '5. Xem điểm & lỗi sai' }), h('p', { text: 'Tab Kết quả: xem từng lượt nộp, bấm “Chi tiết” để thấy từng câu sai (em chọn gì, đáp án đúng là gì), danh sách câu cả lớp hay sai nhất, và xuất file Excel (CSV).' }),
      h('h3', { text: '6. Lưu ý bảo mật' }), h('p', { text: 'Bài được chấm ngay trên máy học sinh để các em xem đáp án tức thì, nên học sinh biết kỹ thuật có thể xem được đáp án trong mã trang. Điểm được ghi nhận theo thông tin học sinh gửi lên, phù hợp cho bài tập về nhà/luyện tập, không nên dùng cho thi chính thức. Link trang quản trị không được chia sẻ ở trang học sinh; mật khẩu quản trị nằm ở biến môi trường ADMIN_PASSWORD trên Netlify.' })));
  }

  // Dán ảnh (Cmd/Ctrl+V) vào ô hình ảnh gần nhất với con trỏ
  document.addEventListener('paste', (e) => {
    const items = Array.from((e.clipboardData && e.clipboardData.items) || []);
    const it = items.find((x) => x.kind === 'file' && /^image\//.test(x.type)); if (!it) return;
    const t = e.target; if (!t || !t.closest || t.closest('[contenteditable="true"]') || !t.closest('details.qedit')) return;
    let el = t, f = null;
    while (el && !el.matches('details.qedit')) { f = el.querySelector('.imgfield'); if (f) break; el = el.parentElement; }
    if (!f && el) f = el.querySelector('.imgfield');
    if (!f || !f._put) return;
    const file = it.getAsFile(); if (!file) return; e.preventDefault(); f._put(file);
  });

  /* ---------- Khởi động ---------- */
  (async function boot() {
    try { const s = await C.api('/site'); site = C.mergeSite(s); } catch (e) {}
    C.applyTheme(site);
    if (!C.LS.get('adm_token', '')) return showLogin();
    try { await C.api('/admin/ping', { admin: true }); showApp(); } catch (e) { showLogin(e.status === 401 ? '' : 'Không kết nối được máy chủ: ' + errMsg(e)); }
  })();
})();
