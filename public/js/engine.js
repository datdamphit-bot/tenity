/* Bộ máy làm bài: hiển thị 8 dạng câu hỏi, chấm điểm, giải thích, tô sáng/gạch chân, làm lại câu sai.
   Dùng chung cho trang học sinh và phần xem thử của quản trị. */
(function (global) {
  'use strict';
  const C = global.Common;
  const { h, fmt, plain, norm, shuffle, esc } = C;
  const LET = 'ABCDEFGHIJKL';
  const ti = (tag, key, attrs) => h(tag, Object.assign({ 'data-i': key, text: C.t(key) }, attrs || {}));

  /* ---------- Phân tích dữ liệu ---------- */
  // Mỗi "unit" = 1 câu được tính điểm (reading/cloze có nhiều unit)
  function enumerate(A) {
    let no = 0; const blocks = [];
    (A.questions || []).forEach((q, qi) => {
      const qid = q.id || ('q' + (qi + 1));
      const b = { q, qid, type: q.type, units: [] };
      if (q.type === 'reading' || q.type === 'listening') (q.items || []).forEach((it, i) => b.units.push({ id: qid + '.' + (i + 1), no: ++no, data: it, kind: 'mcq', sub: true }));
      else if (q.type === 'passfix') (q.items || []).forEach((it, i) => b.units.push({ id: qid + '.' + (i + 1), no: ++no, data: it, kind: 'fixitem', sub: true, manual: true, idx: i }));
      else if (q.type === 'cloze') (q.blanks || []).forEach((it, i) => b.units.push({ id: qid + '.' + (i + 1), no: ++no, data: it, kind: 'mcq', sub: true, idx: i }));
      else b.units.push({ id: qid, no: ++no, data: q, kind: q.type });
      blocks.push(b);
    });
    return { blocks, total: no };
  }
  function parseFill(text) {
    const segs = []; const re = /\{\{(.*?)\}\}/g; let last = 0, m;
    text = String(text || '');
    while ((m = re.exec(text))) {
      if (m.index > last) segs.push({ t: 'text', v: text.slice(last, m.index) });
      segs.push({ t: 'blank', answers: m[1].split('|').map((s) => s.trim()).filter(Boolean) });
      last = re.lastIndex;
    }
    if (last < text.length) segs.push({ t: 'text', v: text.slice(last) });
    return segs;
  }
  const normRewrite = (s) => norm(s).replace(/\s+([.,!?;:])/g, '$1').replace(/[.!?]+$/, '').trim();
  // Chọn giọng đọc tự nhiên nhất có trong máy (giọng mặc định hay nuốt âm cuối như /t/, /d/)
  let voiceCache = null;
  function bestVoice() {
    try {
      const vs = speechSynthesis.getVoices() || []; if (!vs.length) return null; if (voiceCache && vs.includes(voiceCache)) return voiceCache;
      const us = vs.filter((v) => /^en[-_]US/i.test(v.lang)), pool = us.length ? us : vs.filter((v) => /^en/i.test(v.lang));
      const pref = [/Google US English/i, /(Aria|Jenny|Guy|Ava|Andrew|Emma|Brian).*(Online|Natural)/i, /Natural|Neural|Premium|Enhanced/i, /Samantha|Siri|Alex|Ava/i];
      for (const re of pref) { const v = pool.find((x) => re.test(x.name)); if (v) return (voiceCache = v); }
      return (voiceCache = pool[0] || null);
    } catch (e) { return null; }
  }
  try { if (global.speechSynthesis) speechSynthesis.onvoiceschanged = () => { voiceCache = null; }; } catch (e) {}
  let curAudio = null;
  function tts(text) {
    try { const u = new SpeechSynthesisUtterance(text); u.lang = 'en-US'; u.rate = 0.85; const v = bestVoice(); if (v) { u.voice = v; u.lang = v.lang; } speechSynthesis.cancel(); speechSynthesis.speak(u); } catch (e) {}
  }
  // opts.audio: file/ link giọng người thật (ưu tiên); lỗi thì quay về máy đọc
  function speak(text, opts) {
    try { if (curAudio) { curAudio.pause(); curAudio = null; } if (global.speechSynthesis) speechSynthesis.cancel(); } catch (e) {}
    if (opts && opts.audio) {
      try { const a = new Audio(opts.audio); curAudio = a; a.onerror = () => tts(text); const pr = a.play(); if (pr && pr.catch) pr.catch(() => tts(text)); return; } catch (e) {}
    }
    tts(text);
  }
  function explainHtml(d) {
    const lang = C.getLang(), vi = d.explain, en = d.explainEn;
    let parts;
    if (lang === 'vi') parts = [vi || en]; else if (lang === 'en') parts = [en || vi];
    else parts = (vi && en && vi !== en) ? [vi, en] : [vi || en];
    parts = parts.filter(Boolean);
    if (!parts.length) return '';
    return '<div class="ex">💡 <b>' + esc(C.t('explain')) + '</b><br>' + parts.map((p) => fmt(p)).join('<br>') + '</div>';
  }

  /* ---------- Từng loại câu (impl) ---------- */
  function mcqImpl(d, uid, ctx, o) {
    o = o || {};
    const opts = d.options || [];
    const idxs = opts.map((_, i) => i).filter((i) => String(opts[i] == null ? '' : opts[i]).trim() !== ''); // bỏ ô đáp án để trống
    const order = ctx.shuffleOptions ? shuffle(idxs) : idxs;
    let val = null, locked = false; const labels = {}, inputs = [];
    const impl = {};
    const wrap = h('div', { class: 'opts' });
    order.forEach((oi, di) => {
      const inp = h('input', { type: 'radio', name: uid, value: String(oi) });
      const kids = [inp, h('span', { class: 'letter', text: LET[di] }), h('span', { class: 'otext', html: fmt(opts[oi]) })];
      if (o.speak) kids.push(h('button', { type: 'button', class: 'spk', title: C.tOne('listen', 'vi'), text: '🔊', onclick: (e) => { e.preventDefault(); e.stopPropagation(); speak(plain(opts[oi])); } }));
      const lab = h('label', { class: 'opt' }, ...kids);
      inp.addEventListener('change', () => {
        if (locked) return; val = oi;
        Object.values(labels).forEach((l) => l.classList.remove('sel')); lab.classList.add('sel');
        impl.onChange && impl.onChange();
      });
      labels[oi] = lab; inputs.push(inp); wrap.appendChild(lab);
    });
    const letter = (oi) => LET[order.indexOf(oi)];
    Object.assign(impl, {
      node: wrap,
      answered: () => val !== null,
      grade: () => ({ ok: val === d.answer, empty: val === null }),
      userText: () => (val === null ? '' : letter(val) + '. ' + plain(opts[val])),
      expectedText: () => (opts[d.answer] == null ? '' : letter(d.answer) + '. ' + plain(opts[d.answer])),
      mark: () => {
        locked = true; inputs.forEach((i) => (i.disabled = true));
        Object.keys(labels).forEach((k) => { const oi = Number(k), l = labels[k]; l.classList.add('locked'); if (oi === d.answer) l.classList.add('ok'); else if (oi === val) l.classList.add('bad'); });
      },
      promptText: () => plain(d.prompt || '') + ' [' + order.map((oi, di) => LET[di] + '. ' + plain(opts[oi])).join(' | ') + ']',
    });
    return impl;
  }

  function selectImpl(d, no) { // ô trống của bài đục lỗ
    const opts = d.options || [];
    const sel = h('select', { class: 'blank' }, h('option', { value: '', text: '(' + no + ')' }), ...opts.map((o, i) => h('option', { value: String(i), text: plain(o) })));
    const val = () => (sel.value === '' ? null : Number(sel.value));
    const impl = {
      node: sel,
      answered: () => val() !== null,
      grade: () => ({ ok: val() === d.answer, empty: val() === null }),
      userText: () => (val() === null ? '' : plain(opts[val()])),
      expectedText: () => plain(opts[d.answer] || ''),
      mark: (g) => { sel.disabled = true; sel.classList.add(g.ok ? 'ok' : 'bad'); },
      promptText: () => 'Cloze (' + no + '): ' + opts.map((o, i) => LET[i] + '. ' + plain(o)).join(' | '),
    };
    sel.addEventListener('change', () => impl.onChange && impl.onChange());
    return impl;
  }

  function fillImpl(d) {
    const segs = parseFill(d.text), blanks = [];
    const wrap = h('div', { class: 'fillrow qprompt' });
    const impl = {};
    segs.forEach((s) => {
      if (s.t === 'text') { wrap.append(h('span', { html: fmt(s.v) })); return; }
      const L = Math.max(3, ...s.answers.map((a) => a.length));
      const inp = h('input', { type: 'text', class: 'fill', autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false', style: { width: (L + 3) + 'ch' } });
      inp.addEventListener('input', () => impl.onChange && impl.onChange());
      blanks.push({ inp, answers: s.answers }); wrap.append(inp);
    });
    const okOf = (b) => b.answers.some((a) => norm(a) === norm(b.inp.value));
    Object.assign(impl, {
      node: wrap,
      answered: () => blanks.length > 0 && blanks.every((b) => b.inp.value.trim() !== ''),
      grade: () => ({ ok: blanks.length > 0 && blanks.every(okOf), empty: blanks.every((b) => b.inp.value.trim() === '') }),
      userText: () => blanks.map((b) => b.inp.value.trim()).join(' | ').replace(/^(\s*\|\s*)+$/, ''),
      expectedText: () => blanks.map((b) => b.answers.join(' / ')).join(' | '),
      mark: () => blanks.forEach((b) => { b.inp.disabled = true; b.inp.classList.add(okOf(b) ? 'ok' : 'bad'); }),
      promptText: () => plain(d.prompt ? d.prompt + ' ' : '') + String(d.text || '').replace(/\{\{.*?\}\}/g, '___'),
    });
    return impl;
  }

  function matchImpl(d) {
    const pairs = (d.pairs || []).filter((p) => p.l || p.r);
    const opts = shuffle(Array.from(new Set(pairs.map((p) => p.r))));
    const impl = {};
    const rows = pairs.map((p) => {
      const sel = h('select', {}, h('option', { value: '', text: C.t('pick') }), ...opts.map((r) => h('option', { value: r, text: plain(r) })));
      sel.addEventListener('change', () => impl.onChange && impl.onChange());
      const mk = h('span', { class: 'mk2' });
      return { p, sel, mk, el: h('div', { class: 'mrow' }, h('div', { class: 'l', html: fmt(p.l) }), sel, mk) };
    });
    Object.assign(impl, {
      node: h('div', {}, ...rows.map((r) => r.el)),
      answered: () => rows.length > 0 && rows.every((r) => r.sel.value !== ''),
      grade: () => ({ ok: rows.length > 0 && rows.every((r) => r.sel.value === r.p.r), empty: rows.every((r) => r.sel.value === '') }),
      userText: () => rows.map((r) => plain(r.p.l) + ' → ' + (r.sel.value ? plain(r.sel.value) : '?')).join('; '),
      expectedText: () => rows.map((r) => plain(r.p.l) + ' → ' + plain(r.p.r)).join('; '),
      mark: () => rows.forEach((r) => { const ok = r.sel.value === r.p.r; r.sel.disabled = true; r.sel.classList.add(ok ? 'ok' : 'bad'); r.mk.textContent = ok ? '✔' : '✘'; r.mk.style.color = ok ? 'var(--ok)' : 'var(--bad2)'; if (!ok) r.mk.title = plain(r.p.r); }),
      promptText: () => (d.prompt ? plain(d.prompt) + ': ' : '') + pairs.map((p) => plain(p.l)).join(', '),
    });
    return impl;
  }

  function orderImpl(d) {
    const parts = (d.parts || []).map(String).filter((x) => x.trim());
    let all = parts.map((p, i) => ({ id: i, t: p }));
    all = shuffle(all);
    for (let n = 0; parts.length > 1 && all.map((x) => x.t).join('\u0001') === parts.join('\u0001') && n < 10; n++) all = shuffle(all);
    let placed = [], locked = false;
    const ansBox = h('div', { class: 'order-ans' }), poolBox = h('div', { class: 'order-pool' });
    const impl = {};
    const chip = (c, inAns) => h('button', { type: 'button', class: 'chip', text: c.t, disabled: locked, onclick: () => { if (locked) return; if (inAns) placed = placed.filter((x) => x !== c); else placed.push(c); render(); impl.onChange && impl.onChange(); } });
    function render() {
      ansBox.innerHTML = ''; poolBox.innerHTML = '';
      placed.forEach((c) => ansBox.append(chip(c, true)));
      all.filter((c) => !placed.includes(c)).forEach((c) => poolBox.append(chip(c, false)));
    }
    render();
    const reset = h('button', { type: 'button', class: 'btn sm ghost', onclick: () => { if (locked) return; placed = []; render(); impl.onChange && impl.onChange(); } }, '↺ ', ti('span', 'reset'));
    const joined = (arr) => norm(arr.join(' '));
    Object.assign(impl, {
      node: h('div', {}, ti('div', 'orderHint', { class: 'hint' }), ansBox, poolBox, h('div', { style: { marginTop: '6px' } }, reset)),
      answered: () => parts.length > 0 && placed.length === parts.length,
      grade: () => ({ ok: placed.length === parts.length && joined(placed.map((c) => c.t)) === joined(parts), empty: placed.length === 0 }),
      userText: () => placed.map((c) => c.t).join(' '),
      expectedText: () => parts.join(' '),
      mark: () => { locked = true; render(); },
      promptText: () => (d.prompt ? plain(d.prompt) + ' ' : '') + '(sắp xếp: ' + parts.slice().sort().join(' / ') + ')',
    });
    return impl;
  }

  /* ---- Tìm lỗi sai: 4 phần gạch chân A–D ---- */
  const CIRC = ['Ⓐ', 'Ⓑ', 'Ⓒ', 'Ⓓ', 'Ⓔ', 'Ⓕ'];
  function deriveErrid(q) {
    const opts = []; const txt = String(q.sentence || q.prompt || '').replace(/__(.+?)__/g, (m, t) => { const i = opts.length; opts.push(t); return '__' + t + '__' + (CIRC[i] || ''); });
    const head = q.sentence && q.prompt ? q.prompt + '\n' : '';
    return { prompt: head + txt, options: opts, answer: q.answer, explain: q.explain, explainEn: q.explainEn, image: q.image };
  }
  /* ---- Sửa từ sai: câu có từ **in đậm** dùng sai → gõ từ đúng ---- */
  function deriveFixword(q) {
    const ans = (Array.isArray(q.answers) ? q.answers : String(q.answers || '').split('|')).map((x) => String(x).trim()).filter(Boolean);
    return { prompt: q.prompt, text: String(q.sentence || q.text || '') + ' {{' + (ans.join('|') || '???') + '}}', bank: q.bank, explain: q.explain, explainEn: q.explainEn };
  }
  /* ---- Sửa lỗi trong đoạn văn: mỗi phần gạch chân → gõ lại cho đúng hoặc OK ---- */
  const NOERR = ['ok', 'no error', 'no mistake', 'correct', 'đúng', 'không lỗi', 'khong loi', 'x', '✓', '✔', 'none'];
  function fixitemImpl(d, no, orig) {
    const answers = (Array.isArray(d.answers) ? d.answers : String(d.answers || '').split('|')).map((x) => String(x).trim()).filter(Boolean);
    const noErr = !!d.noError;
    const inp = h('input', { type: 'text', class: 'blank fixin', placeholder: '(' + no + ') ' + C.t('fixPh'), autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false', size: 14 });
    const impl = {};
    inp.addEventListener('input', () => impl.onChange && impl.onChange());
    const val = () => normRewrite(inp.value);
    const ok = () => (noErr ? NOERR.includes(val()) : answers.some((a) => normRewrite(a) === val()));
    Object.assign(impl, {
      node: inp,
      answered: () => inp.value.trim() !== '',
      grade: () => ({ ok: inp.value.trim() !== '' && ok(), empty: inp.value.trim() === '' }),
      userText: () => inp.value.trim(),
      expectedText: () => (noErr ? C.t('fixNoErr') : answers.join(' / ')),
      mark: (g) => { inp.disabled = true; inp.classList.add(g.ok ? 'ok' : 'bad'); },
      promptText: () => 'Sửa lỗi (' + no + '): ' + plain(orig || ''),
    });
    return impl;
  }

  // Từ những từ cho sẵn → viết thành câu hoàn chỉnh (được thêm/bớt/biến đổi từ)
  function composeImpl(d) {
    const words = (Array.isArray(d.words) ? d.words : String(d.words || '').split('/')).map((x) => String(x).trim()).filter(Boolean);
    const inner = rewriteImpl({ answers: d.answers, starter: d.starter, prompt: '' });
    const impl = Object.assign({}, inner);
    impl.node = h('div', {},
      h('div', { class: 'qprompt', html: fmt(d.prompt || '') }),
      ti('div', 'composeHint', { class: 'hint' }),
      h('div', { class: 'chips', style: { margin: '6px 0 10px' } }, ...words.map((w) => h('span', { class: 'chip', style: { cursor: 'default' }, html: fmt(w) }))),
      inner.node.querySelector('.rewrite-in'));
    impl.promptText = () => (plain(d.prompt || '') + ' [' + words.join(' / ') + ']').trim();
    return impl;
  }
  function rewriteImpl(d) {
    const ta = h('textarea', { rows: 2, autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false' });
    const impl = {};
    ta.addEventListener('input', () => impl.onChange && impl.onChange());
    const answers = (d.answers || []).map(String).filter((x) => x.trim());
    const starter = (d.starter || '').trim();
    const full = () => (starter ? starter + ' ' : '') + ta.value.trim();
    const okNow = () => {
      const cands = [normRewrite(ta.value), normRewrite(full())];
      return ta.value.trim() !== '' && answers.some((a) => cands.includes(normRewrite(a)));
    };
    Object.assign(impl, {
      node: h('div', {},
        h('div', { class: 'qprompt', html: fmt(d.prompt) }),
        d.cue ? h('div', {}, ti('span', 'cue', { class: 'hint' }), ' ', h('span', { class: 'cue', html: fmt(d.cue) })) : null,
        h('div', { class: 'rewrite-in' }, starter ? h('span', { class: 'starter', html: fmt(starter) }) : null, ta)),
      answered: () => ta.value.trim() !== '',
      grade: () => ({ ok: okNow(), empty: ta.value.trim() === '' }),
      userText: () => (ta.value.trim() ? full() : ''),
      expectedText: () => answers.join('  /  '),
      mark: (g) => { ta.disabled = true; ta.classList.add(g.ok ? 'ok' : 'bad'); },
      promptText: () => plain(d.prompt || '') + (d.cue ? ' (' + plain(d.cue) + ')' : ''),
    });
    return impl;
  }


  /* ---- Đọc to & chấm phát âm (Web Speech API) ---- */
  const SRClass = () => global.SpeechRecognition || global.webkitSpeechRecognition;
  function tokenize(text) {
    const toks = [], owner = [];
    String(text || '').split(/\s+/).filter(Boolean).forEach((w, wi) => {
      w.toLowerCase().replace(/[’‘`´]/g, "'").replace(/[^a-z0-9'\s-]/g, ' ').replace(/-/g, ' ').split(/\s+/).filter(Boolean).forEach((t) => { toks.push(t); owner.push(wi); });
    });
    return { toks, owner };
  }
  const NUMW = { 0: 'zero', 1: 'one', 2: 'two', 3: 'three', 4: 'four', 5: 'five', 6: 'six', 7: 'seven', 8: 'eight', 9: 'nine', 10: 'ten', 11: 'eleven', 12: 'twelve', 13: 'thirteen', 14: 'fourteen', 15: 'fifteen', 16: 'sixteen', 17: 'seventeen', 18: 'eighteen', 19: 'nineteen', 20: 'twenty' };
  const canon = (t) => (NUMW[t] || t).replace(/'/g, '');
  function lev(a, b) {
    if (Math.abs(a.length - b.length) > 2) return 9;
    let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
    for (let i = 1; i <= a.length; i++) { const cur = [i]; for (let j = 1; j <= b.length; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); prev = cur; }
    return prev[b.length];
  }
  // Từ dài (≥6 chữ) cho phép lệch 1 ký tự vì máy hay nghe sai đuôi (-s, -ed); từ ngắn phải đúng hẳn để không lẫn cặp ship/sheep
  const tokEq = (x, y) => { x = canon(x); y = canon(y); return x === y || (x.length >= 6 && y.length >= 6 && lev(x, y) <= 1); };
  // So khớp theo dãy từ (LCS): trả về % từ đọc đúng và cờ đúng/sai cho từng từ của câu mẫu
  function speakScore(target, heard, accept) {
    const ac = tokenize(heard).toks.join(' ');
    if ((accept || []).some((x) => tokenize(x).toks.join(' ') === ac && ac)) return { pct: 100, wordFlag: new Array(String(target || '').split(/\s+/).filter(Boolean).length).fill(true) };
    const A = tokenize(target), B = tokenize(heard).toks, a = A.toks, n = a.length, m = B.length;
    const dp = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(0));
    for (let i = 1; i <= n; i++) for (let j = 1; j <= m; j++) dp[i][j] = tokEq(a[i - 1], B[j - 1]) ? dp[i - 1][j - 1] + 1 : Math.max(dp[i - 1][j], dp[i][j - 1]);
    const tokOk = new Array(n).fill(false); let i = n, j = m;
    while (i > 0 && j > 0) { if (tokEq(a[i - 1], B[j - 1])) { tokOk[i - 1] = true; i--; j--; } else if (dp[i - 1][j] >= dp[i][j - 1]) i--; else j--; }
    const nWords = String(target || '').split(/\s+/).filter(Boolean).length, wordFlag = new Array(nWords).fill(null);
    a.forEach((_, k) => { const w = A.owner[k]; wordFlag[w] = (wordFlag[w] === null ? true : wordFlag[w]) && tokOk[k]; });
    return { pct: n ? Math.round(dp[n][m] * 100 / n) : 0, wordFlag };
  }
  function speakImpl(d) {
    const SR = SRClass(), th = Number(d.threshold) || 70, words = String(d.target || '').split(/\s+/).filter(Boolean);
    let heard = null, pct = null, flags = null, self = false, locked = false, rec = null, listening = false, tries = 0, reported = false;
    const accept = String(d.accept || '').split(/[,;\n]/).map((x) => x.trim()).filter(Boolean);
    const impl = {};
    const wordsEl = h('div', { class: 'speak-words' }), heardEl = h('div', { class: 'speak-heard' }), msg = h('div', { class: 'hint' });
    const drawWords = () => { wordsEl.innerHTML = ''; words.forEach((w, i) => wordsEl.append(h('span', { class: 'sw' + (flags ? (flags[i] === true ? ' ok' : flags[i] === false ? ' bad' : '') : ''), text: w }))); };
    drawWords();
    const listen = h('button', { type: 'button', class: 'btn sm', onclick: () => speak(String(d.ttsText || '').trim() || plain(d.target), { audio: d.audio }) }, '🔊 ', ti('span', 'listen'));
    const micLabel = ti('span', 'speakTap');
    const mic = h('button', { type: 'button', class: 'btn primary mic', onclick: () => start() }, '🎤 ', micLabel);
    const setMic = () => { mic.classList.toggle('rec', listening); micLabel.setAttribute('data-i', listening ? 'speakListening' : (heard === null ? 'speakTap' : 'speakAgain')); micLabel.textContent = C.t(micLabel.getAttribute('data-i')); mic.disabled = locked || listening; };
    function start() {
      if (locked || listening || !SR) return;
      msg.textContent = '';
      try { rec = new SR(); } catch (e) { msg.textContent = C.t('speakError'); return; }
      rec.lang = 'en-US'; rec.interimResults = true; rec.maxAlternatives = 10; rec.continuous = false;
      listening = true; setMic(); let got = false, errored = false;
      const take = (ev, final) => {
        let best = null;
        for (let r = ev.resultIndex || 0; r < ev.results.length; r++) Array.from(ev.results[r] || []).forEach((alt) => { const sc = speakScore(d.target, alt.transcript, accept); if (!best || sc.pct > best.sc.pct) best = { t: alt.transcript, sc }; });
        if (!best) return; got = true;
        heard = best.t; pct = best.sc.pct; flags = best.sc.wordFlag; drawWords();
        heardEl.innerHTML = esc(C.t('heardLabel')) + ': <b>“' + esc(heard) + '”</b> · ' + esc(C.t('speakMatch')) + ' <b>' + pct + '%</b> (' + esc(C.t('speakNeed')) + ' ' + th + '%)' + (final ? '' : ' …');
        impl.onChange && impl.onChange();
      };
      rec.onresult = (ev) => { const last = ev.results[ev.results.length - 1]; take(ev, last && last.isFinal); };
      rec.onerror = (e) => {
        errored = true; const er = e && e.error;
        msg.textContent = (er === 'not-allowed' || er === 'service-not-allowed') ? C.t('speakDenied') : er === 'no-speech' ? C.t('speakNoSpeech') : er === 'audio-capture' ? C.t('speakNoMic') : er === 'network' ? C.t('speakNetwork') : er === 'aborted' ? '' : C.t('speakError');
      };
      rec.onend = () => {
        listening = false; if (got) tries++; else if (!errored) msg.textContent = C.t('speakNoSpeech'); setMic();
        if (got && pct < th && tries >= 2 && !locked && !reported) { msg.replaceChildren(h('span', { text: C.t('speakWrong') + ' ' }), h('button', { type: 'button', class: 'btn sm alt', onclick: () => { reported = true; self = true; msg.textContent = '✓ ' + C.t('speakReported'); impl.onChange && impl.onChange(); } }, C.t('speakReport'))); }
      };
      try { rec.start(); } catch (e) { listening = false; setMic(); }
    }
    const controls = SR
      ? h('div', { class: 'row' }, listen, mic)
      : h('div', {}, ti('div', 'speakUnsupported', { class: 'hint' }), h('div', { class: 'row', style: { marginTop: '6px' } }, listen, h('button', { type: 'button', class: 'btn alt', onclick: () => { if (locked) return; self = true; heardEl.textContent = '✓ ' + C.t('speakSelf'); impl.onChange && impl.onChange(); } }, '✓ ', ti('span', 'speakSelf'))));
    Object.assign(impl, {
      node: h('div', {}, h('div', { class: 'speak-target', html: fmt(d.target) }), d.ipa ? h('div', { class: 'hint', text: d.ipa }) : null, wordsEl, controls, heardEl, msg),
      answered: () => heard !== null || self,
      grade: () => ({ ok: self || (pct !== null && pct >= th), empty: heard === null && !self }),
      userText: () => (self ? (heard === null ? '(tự đánh giá – trình duyệt không hỗ trợ nhận dạng giọng nói)' : '(em báo máy nhận sai; máy nghe: “' + heard + '” ' + pct + '%)') : heard === null ? '' : '“' + heard + '” (' + pct + '%)'),
      expectedText: () => plain(d.target) + ' (≥' + th + '%)',
      mark: () => { locked = true; setMic(); },
      promptText: () => 'Đọc to: ' + plain(d.target),
    });
    setMic();
    return impl;
  }


  /* ---- Trọng âm dạng chạm vào âm tiết ---- */
  function syllableImpl(d) {
    const syl = (d.syllables || []).map(String).filter(Boolean); let val = null, locked = false; const btns = [];
    const impl = {}; const wrap = h('div', { class: 'syl' });
    syl.forEach((sy, i) => {
      const b = h('button', { type: 'button', class: 'chip syl-chip', text: sy, onclick: () => { if (locked) return; val = i; btns.forEach((x, k) => x.classList.toggle('sel', k === i)); impl.onChange && impl.onChange(); } });
      btns.push(b); wrap.append(b); if (i < syl.length - 1) wrap.append(h('span', { class: 'dash', text: '·' }));
    });
    const lab = (i) => syl[i] + ' (' + C.tOne('syllableNo', 'vi') + ' ' + (i + 1) + ')';
    Object.assign(impl, {
      node: h('div', {}, h('div', { class: 'speak-target', html: fmt(d.word || syl.join('')) }), h('div', { class: 'row' }, h('button', { type: 'button', class: 'btn sm', onclick: () => speak(plain(d.word || syl.join(''))) }, '🔊 ', ti('span', 'listen'))), ti('div', 'tapSyllable', { class: 'hint', style: { margin: '6px 0' } }), wrap),
      answered: () => val !== null,
      grade: () => ({ ok: val === d.answer, empty: val === null }),
      userText: () => (val === null ? '' : lab(val)),
      expectedText: () => (syl[d.answer] == null ? '' : lab(d.answer)),
      mark: () => { locked = true; btns.forEach((b, i) => { b.disabled = true; b.classList.remove('sel'); if (i === d.answer) b.classList.add('ok'); else if (i === val) b.classList.add('bad'); }); },
      promptText: () => 'Trọng âm: ' + plain(d.word || '') + ' (' + syl.join('-') + ')',
    });
    return impl;
  }

  /* ---- Bài nghe: file mp3 / link Drive / máy đọc script (TTS) ---- */
  function listenBox(q, ctx) {
    const maxPlays = Number(q.maxPlays) || 0; let plays = 0, playing = false, audio = null, token = 0;
    const msg = h('div', { class: 'hint' }), info = h('span', { class: 'hint' });
    const btn = h('button', { type: 'button', class: 'btn alt big' });
    const box = h('div', { class: 'listen' });
    const driveUrl = q.drive ? C.driveEmbedUrl(q.drive) : null;
    const paint = () => {
      btn.replaceChildren(playing ? '⏸ ' : '▶ ', ti('span', playing ? 'listenStop' : 'listenPlay'));
      const out = maxPlays > 0 && plays >= maxPlays;
      btn.disabled = !playing && out;
      info.textContent = maxPlays > 0 ? (out ? C.t('noPlays') : C.t('playsLeft', { n: maxPlays - plays })) : '';
    };
    const stop = () => { token++; playing = false; try { if (audio) { audio.pause(); audio.currentTime = 0; } if (global.speechSynthesis) speechSynthesis.cancel(); } catch (e) {} paint(); };
    ctx.stops.push(stop);
    if (q.audio) {
      audio = new global.Audio(); audio.preload = 'auto'; audio.src = q.audio;
      audio.addEventListener('ended', () => { playing = false; paint(); });
      audio.addEventListener('error', () => { playing = false; msg.textContent = C.t('audioFail'); paint(); });
    }
    const playTts = () => {
      const sents = String(q.script || '').replace(/\s+/g, ' ').match(/[^.!?]+[.!?]*/g) || []; const my = ++token; let i = 0;
      const next = () => {
        if (my !== token) return;
        if (i >= sents.length) { playing = false; paint(); return; }
        const u = new global.SpeechSynthesisUtterance(sents[i++].trim()); u.lang = 'en-US'; u.rate = 0.9; u.onend = next; u.onerror = () => { if (my === token) { playing = false; msg.textContent = C.t('audioFail'); paint(); } };
        speechSynthesis.speak(u);
      };
      try { speechSynthesis.cancel(); } catch (e) {} next();
    };
    btn.addEventListener('click', () => {
      if (playing) { stop(); return; }
      if (maxPlays > 0 && plays >= maxPlays) return;
      msg.textContent = ''; plays++; playing = true; paint();
      if (audio) { audio.currentTime = 0; const pr = audio.play(); if (pr && pr.catch) pr.catch(() => { playing = false; msg.textContent = C.t('audioFail'); paint(); }); }
      else playTts();
    });
    if (driveUrl) box.append(h('iframe', { src: driveUrl, class: 'drive-audio', allow: 'autoplay', title: 'audio' }));
    if (q.audio || (!driveUrl && q.script)) box.append(h('div', { class: 'row' }, btn, info));
    box.append(ti('div', 'listenTip', { class: 'hint' }), msg); paint();
    return box;
  }

  /* ---------- Dựng một khối câu hỏi ---------- */
  const numLabel = (nos) => {
    if (nos.length === 1) return String(nos[0]);
    const contiguous = nos.every((n, i) => i === 0 || n === nos[i - 1] + 1);
    return contiguous ? nos[0] + '–' + nos[nos.length - 1] : nos.join(', ');
  };
  const AUTO = new Set(['mcq', 'pron', 'stress', 'errid']);

  function buildBlock(block, ctx, only) {
    const q = block.q;
    const shown = block.units.filter((u) => !only || only.has(u.id));
    const card = h('section', { class: 'qcard', 'data-type': block.type });
    const units = []; let transcriptEl = null;
    if (q.section && String(q.section).trim()) card.append(h('div', { class: 'sec-title', text: q.section }));
    card.append(h('div', { class: 'qhead' },
      h('span', { class: 'qno', text: C.t('question') + ' ' + numLabel(shown.map((u) => u.no)) }),
      ti('span', 'type_' + block.type, { class: 'qtype' })));
    const img = (src) => (src ? h('img', { class: 'qimg', src, alt: '', loading: 'lazy' }) : document.createDocumentFragment());
    const mkUnit = (u, impl) => {
      const unit = Object.assign({}, u, { impl, checked: false, g: null, card, block });
      unit.explEl = h('div', { class: 'expl', hidden: true });
      unit.check = () => {
        if (unit.checked) return unit.g;
        const g = impl.grade(); unit.g = g; unit.checked = true; impl.mark(g);
        const e = unit.explEl; e.hidden = false; e.className = 'expl ' + (g.ok ? 'ok' : 'bad');
        const user = impl.userText();
        e.innerHTML = (unit.sub && (block.type === 'cloze' || block.type === 'passfix') ? '<b>(' + u.no + ')</b> ' : '') +
          '<div class="v">' + (g.ok ? '✔ ' + esc(C.t('correct')) : '✘ ' + esc(C.t('wrong'))) + '</div>' +
          (g.ok ? '' : '<div>' + esc(C.t('yourAns')) + ': <b>' + (user ? esc(user) : '<i>' + esc(C.t('none')) + '</i>') + '</b></div>') +
          '<div>' + esc(C.t('rightAns')) + ': <b>' + esc(impl.expectedText()) + '</b></div>' + explainHtml(u.data);
        const mine = units.filter((x) => x.block === block);
        card.classList.toggle('bad', mine.some((x) => x.checked && !x.g.ok));
        card.classList.toggle('ok', mine.every((x) => x.checked) && mine.every((x) => x.g.ok));
        if (transcriptEl && mine.every((x) => x.checked)) transcriptEl.hidden = false;
        return g;
      };
      impl.onChange = () => {
        ctx.changed && ctx.changed();
        if (ctx.instant && (AUTO.has(unit.kind) || (unit.sub && !unit.manual)) && impl.answered()) unit.check();
      };
      units.push(unit); return unit;
    };
    const withCheckBtn = (unit, host) => {
      if (!ctx.instant || AUTO.has(unit.kind) || (unit.sub && !unit.manual)) return;
      host.append(h('div', { style: { marginTop: '8px' } }, h('button', { type: 'button', class: 'btn sm alt', onclick: () => { if (unit.impl.answered()) unit.check(); else C.toast(C.t('none')); } }, '✓ ', ti('span', 'check'))));
    };

    if (block.type === 'reading' || block.type === 'listening') {
      card.append(img(q.image));
      if (block.type === 'listening') {
        card.append(listenBox(q, ctx));
        if (q.script && String(q.script).trim()) transcriptEl = h('details', { class: 'transcript', hidden: true, open: true }, h('summary', {}, '📝 ', ti('b', 'transcript')), h('div', { class: 'passage', html: fmt(q.script) }));
      }
      if (q.passage) card.append(h('div', { class: 'passage', html: String(q.passage).split(/\n{2,}/).map((p) => '<p>' + fmt(p) + '</p>').join('') }));
      shown.forEach((u) => {
        const unit = mkUnit(u, mcqImpl(u.data, 'r' + block.qid + u.id, ctx));
        card.append(h('div', { class: 'subq' }, h('div', { class: 'qprompt', html: '<span class="qno" style="margin-right:6px">' + u.no + '</span>' + fmt(u.data.prompt) }), img(u.data.image), unit.impl.node, unit.explEl));
      });
      if (transcriptEl) card.append(transcriptEl);
    } else if (block.type === 'passfix') {
      card.append(img(q.image));
      if (q.prompt) card.append(h('div', { class: 'qprompt', html: fmt(q.prompt) }));
      card.append(ti('div', 'fixHint', { class: 'hint' }));
      const pass = h('div', { class: 'passage' }); let k = 0;
      String(q.passage || '').split(/(__.+?__)/).forEach((pc) => {
        const m = /^__(.+)__$/.exec(pc);
        if (!m) { if (pc) pass.append(h('span', { html: fmt(pc) })); return; }
        const u = block.units[k++];
        const und = h('span', { class: 'fix-und', html: '<u>' + esc(m[1]) + '</u><sup>' + (u ? u.no : '') + '</sup> ' });
        if (!u) { pass.append(h('span', { html: '<u>' + esc(m[1]) + '</u> ' })); return; }
        u.orig = m[1];
        if (only && !only.has(u.id)) { pass.append(h('span', { html: esc(m[1]) + ' ' })); return; }
        const unit = mkUnit(u, fixitemImpl(u.data, u.no, m[1]));
        const btn = ctx.instant ? h('button', { type: 'button', class: 'btn sm alt', onclick: () => { if (unit.impl.answered()) unit.check(); else C.toast(C.t('none')); } }, '✓') : null;
        pass.append(und, h('span', { class: 'fix-in' }, unit.impl.node, btn ? ' ' : null, btn || document.createDocumentFragment()), ' ');
      });
      card.append(pass);
      shown.forEach((u) => { if (!units.some((x) => x.id === u.id)) { const unit = mkUnit(u, fixitemImpl(u.data, u.no, u.data.text || '')); card.append(h('div', { class: 'subq' }, h('b', { text: '(' + u.no + ') ' }), unit.impl.node)); } });
      units.sort((a, b) => a.no - b.no);
      units.forEach((u) => card.append(u.explEl));
    } else if (block.type === 'cloze') {
      card.append(img(q.image));
      const pass = h('div', { class: 'passage' });
      const pieces = String(q.passage || '').split(/\[(\d+)\]/);
      pieces.forEach((pc, i) => {
        if (i % 2 === 0) { if (pc) pass.append(h('span', { html: fmt(pc) })); return; }
        const u = block.units[Number(pc) - 1]; if (!u) { pass.append(h('span', { text: '[' + pc + ']' })); return; }
        if (only && !only.has(u.id)) { pass.append(h('span', { class: 'fixed-blank', text: plain(u.data.options[u.data.answer] || '') })); return; }
        const unit = mkUnit(u, selectImpl(u.data, u.no)); pass.append(unit.impl.node);
      });
      card.append(pass);
      // các ô trống không nằm trong passage (thiếu marker) vẫn phải làm được
      shown.forEach((u) => { if (!units.some((x) => x.id === u.id)) { const unit = mkUnit(u, selectImpl(u.data, u.no)); card.append(h('div', { class: 'subq' }, h('b', { text: '(' + u.no + ') ' }), unit.impl.node)); } });
      units.sort((a, b) => a.no - b.no);
      units.forEach((u) => card.append(u.explEl));
    } else {
      const u = shown[0];
      let impl, dq = null;
      if (u.kind === 'stress' && q.mode === 'syllable') impl = syllableImpl(q);
      else if (u.kind === 'mcq' || u.kind === 'pron' || u.kind === 'stress') impl = mcqImpl(q, 'q' + block.qid, ctx, { speak: u.kind !== 'mcq' });
      else if (u.kind === 'fill') impl = fillImpl(q);
      else if (u.kind === 'match') impl = matchImpl(q);
      else if (u.kind === 'order') impl = orderImpl(q);
      else if (u.kind === 'rewrite') impl = rewriteImpl(q);
      else if (u.kind === 'compose') impl = composeImpl(q);
      else if (u.kind === 'errid') { dq = deriveErrid(q); impl = mcqImpl(dq, 'q' + block.qid, Object.assign({}, ctx, { shuffleOptions: false }), {}); }
      else if (u.kind === 'fixword') { dq = deriveFixword(q); impl = fillImpl(dq); }
      else if (u.kind === 'speak') impl = speakImpl(q);
      else { card.append(h('div', { class: 'hint', text: 'Loại câu không hỗ trợ: ' + u.kind })); return { el: card, units: [] }; }
      const unit = mkUnit(u, impl);
      card.append(img(q.image));
      if (u.kind === 'errid') card.append(h('div', { class: 'qprompt', html: fmt(dq.prompt).replace(/\n/g, '<br>') }));
      else if (u.kind === 'fixword') {
        if (q.prompt) card.append(h('div', { class: 'qprompt', html: fmt(q.prompt) }));
        if (q.bank) card.append(h('div', { class: 'bank' }, ti('b', 'bank'), ...String(q.bank).split(/[,;/]/).map((w) => w.trim()).filter(Boolean).map((w) => h('span', { text: w }))));
      } else if (u.kind === 'mcq' || u.kind === 'pron' || u.kind === 'stress') card.append(h('div', { class: 'qprompt', html: fmt(q.prompt) }));
      else if (u.kind === 'fill') {
        if (q.prompt) card.append(h('div', { class: 'qprompt', html: fmt(q.prompt) }));
        if (q.bank) card.append(h('div', { class: 'bank' }, ti('b', 'bank'), ...String(q.bank).split(/[,;/]/).map((w) => w.trim()).filter(Boolean).map((w) => h('span', { text: w }))));
      } else if (u.kind === 'match' || u.kind === 'order' || u.kind === 'speak') { if (q.prompt) card.append(h('div', { class: 'qprompt', html: fmt(q.prompt) })); }
      card.append(impl.node); withCheckBtn(unit, card); card.append(unit.explEl);
    }
    return { el: card, units };
  }

  /* ---------- Hiển thị toàn bộ bài ---------- */
  function render(host, A, opts) {
    opts = opts || {};
    const only = opts.only ? new Set(opts.only) : null;
    const ctx = { instant: !!opts.instant, shuffleOptions: !!(A.settings && A.settings.shuffleOptions), stops: [] };
    host.innerHTML = '';
    const units = [], cards = [];
    enumerate(A).blocks.forEach((b) => {
      if (only && !b.units.some((u) => only.has(u.id))) return;
      const r = buildBlock(b, ctx, only);
      host.appendChild(r.el); units.push(...r.units); cards.push(r);
    });
    const ctrl = {
      units, onChange: null,
      answeredCount: () => units.filter((u) => u.impl.answered()).length,
      stopMedia: () => ctx.stops.forEach((f) => { try { f(); } catch (e) {} }),
      finalize: () => units.forEach((u) => u.check()),
      collect: () => {
        const details = units.map((u) => {
          const g = u.g || u.impl.grade();
          return { id: u.id, no: u.no, type: u.block.type, prompt: u.impl.promptText(), user: u.impl.userText(), expected: u.impl.expectedText(), ok: !!g.ok };
        });
        const score = details.filter((d) => d.ok).length, total = details.length;
        return { score, total, percent: total ? Math.round(score * 100 / total) : 0, details };
      },
      filter: (mode) => cards.forEach((c) => { c.el.hidden = mode === 'wrong' && c.units.length > 0 && c.units.every((u) => u.g && u.g.ok); }),
    };
    ctx.changed = () => ctrl.onChange && ctrl.onChange();
    return ctrl;
  }

  /* ---------- Tô sáng / gạch chân ---------- */
  function wrapRange(range, cls, root) {
    const sc = range.startContainer, so = range.startOffset, ec = range.endContainer, eo = range.endOffset;
    const base = range.commonAncestorContainer.nodeType === 3 ? range.commonAncestorContainer.parentNode : range.commonAncestorContainer;
    const walker = document.createTreeWalker(base, NodeFilter.SHOW_TEXT);
    const nodes = [];
    while (walker.nextNode()) { const n = walker.currentNode; if (range.intersectsNode(n)) nodes.push(n); }
    nodes.forEach((n) => {
      if (!n.nodeValue.trim() && n !== sc) return;
      const par = n.parentNode; if (!par || !root.contains(par) || par.closest('input,textarea,select,button,option,.nohl')) return;
      let s = 0, e = n.nodeValue.length;
      if (n === sc) s = so; if (n === ec) e = eo;
      if (s >= e) return;
      if (par.classList && par.classList.contains(cls) && par.classList.contains('mk') && s === 0 && e === n.nodeValue.length) return;
      let target = n;
      if (e < n.nodeValue.length) target.splitText(e);
      if (s > 0) target = target.splitText(s);
      const sp = document.createElement('span'); sp.className = 'mk ' + cls;
      target.parentNode.insertBefore(sp, target); sp.appendChild(target);
    });
  }
  function unwrap(m) { const p = m.parentNode; while (m.firstChild) p.insertBefore(m.firstChild, m); m.remove(); p.normalize(); }
  function initHighlighter(root, getMode) {
    const apply = () => {
      const mode = getMode(); if (mode === 'off') return;
      const sel = global.getSelection(); if (!sel || sel.isCollapsed || !sel.rangeCount) return;
      const range = sel.getRangeAt(0); if (!root.contains(range.commonAncestorContainer)) return;
      if (mode === 'er') Array.from(root.querySelectorAll('.mk')).filter((m) => range.intersectsNode(m)).forEach(unwrap);
      else wrapRange(range, mode === 'ul' ? 'hl-u' : 'hl-y', root);
      sel.removeAllRanges();
    };
    let touch = false, tm = null;
    const onSel = () => { if (!touch || getMode() === 'off') return; clearTimeout(tm); tm = setTimeout(apply, 800); };
    const onTouch = () => { touch = true; };
    const onMouseUp = () => { if (!touch) setTimeout(apply, 0); };
    const onClick = (e) => { if (getMode() === 'er') { const m = e.target.closest && e.target.closest('.mk'); if (m && root.contains(m)) unwrap(m); } };
    root.addEventListener('touchstart', onTouch, { passive: true });
    root.addEventListener('mouseup', onMouseUp);
    root.addEventListener('click', onClick);
    document.addEventListener('selectionchange', onSel);
    return () => { document.removeEventListener('selectionchange', onSel); root.removeEventListener('mouseup', onMouseUp); root.removeEventListener('click', onClick); };
  }

  /* ---------- Player: giao diện làm bài + kết quả + làm lại câu sai ---------- */
  function play(host, A, o) {
    o = o || {};
    const t = C.t;
    let round = 0, only = null, ctrl = null, t0 = Date.now(), submitted = false, timerId = null, mode = 'off', lastRes = null;
    host.innerHTML = ''; host.classList.add('player');

    const statEl = h('div', { class: 'stat' }), barEl = h('i');
    const prog = h('div', { class: 'prog' }, statEl, h('div', { class: 'bar' }, barEl));
    const timerEl = h('span', { class: 'timer', hidden: true });
    const toolBtns = {};
    const setMode = (m) => {
      mode = (mode === m) ? 'off' : m;
      Object.keys(toolBtns).forEach((k) => toolBtns[k].classList.toggle('on', k === mode));
      host.classList.toggle('hl-on', mode !== 'off'); host.classList.toggle('er', mode === 'er');
    };
    const mkTool = (k, icon, key) => { toolBtns[k] = h('button', { type: 'button', class: 'tool', onclick: () => setMode(k) }, icon + ' ', ti('span', key)); return toolBtns[k]; };
    const tools = h('div', { class: 'tools' }, mkTool('hl', '🖍️', 'hl'), mkTool('ul', '〰️', 'ul'), mkTool('er', '🧽', 'er'));
    const bar = h('div', { class: 'qbar' }, prog, tools, timerEl);
    const hint = ti('div', 'hlHint', { class: 'hint', style: { margin: '0 4px' } });
    const resultBox = h('div', { class: 'resultbox' });
    const quiz = h('div', { class: 'quiz' });
    const submitBtn = h('button', { type: 'button', class: 'btn primary big', onclick: () => submit(false) }, '✅ ', ti('span', 'submit'));
    const foot = h('div', { class: 'qfoot' }, submitBtn);
    host.append(bar, hint, o.notesNode || document.createDocumentFragment(), resultBox, quiz, foot);
    const stopHl = initHighlighter(host, () => mode);

    function updateProg() {
      const n = ctrl.units.length, a = ctrl.answeredCount();
      statEl.textContent = t('answered') + ': ' + a + '/' + n;
      barEl.style.width = (n ? a * 100 / n : 0) + '%';
    }
    function stopTimer() { if (timerId) clearInterval(timerId); timerId = null; timerEl.hidden = true; }
    function startTimer() {
      stopTimer();
      const mins = Number(A.settings && A.settings.timeLimitMin) || 0;
      if (!mins || round > 0) return;
      const end = Date.now() + mins * 60000; timerEl.hidden = false;
      const tick = () => {
        const left = Math.max(0, Math.round((end - Date.now()) / 1000));
        timerEl.textContent = '⏰ ' + Math.floor(left / 60) + ':' + String(left % 60).padStart(2, '0');
        timerEl.classList.toggle('low', left <= 60);
        if (left <= 0) { stopTimer(); if (!submitted) { C.toast(t('timeUp'), 4000); submit(true); } }
      };
      tick(); timerId = setInterval(tick, 1000);
    }
    function start(onlySet) {
      submitted = false; only = onlySet || null; resultBox.innerHTML = '';
      if (ctrl) ctrl.stopMedia();
      ctrl = render(quiz, A, { instant: !!(A.settings && A.settings.instant), only });
      ctrl.onChange = updateProg; updateProg(); foot.hidden = false; t0 = Date.now(); startTimer();
      try { bar.scrollIntoView({ behavior: 'smooth', block: 'start' }); } catch (e) {}
    }
    function submit(auto) {
      if (submitted || !ctrl.units.length) return;
      const un = ctrl.units.length - ctrl.answeredCount();
      if (!auto && un > 0 && !global.confirm(t('confirmSubmit', { n: un }))) return;
      submitted = true; stopTimer(); ctrl.stopMedia(); ctrl.finalize();
      const res = ctrl.collect(); lastRes = res; foot.hidden = true;
      const status = h('div', { class: 'stat' });
      showResult(res, status);
      const payload = Object.assign({}, res, { durationSec: Math.round((Date.now() - t0) / 1000), round, redo: round > 0 });
      const send = () => {
        if (o.preview || !o.onSubmit) { status.className = 'stat'; status.textContent = t('previewMode'); return; }
        status.className = 'stat'; status.innerHTML = '<span class="spin"></span> ' + esc(t('sending'));
        Promise.resolve().then(() => o.onSubmit(payload)).then(() => { status.className = 'stat ok'; status.textContent = t('sent'); })
          .catch(() => { status.className = 'stat err'; status.textContent = t('sendFail') + ' '; status.append(h('button', { class: 'btn sm', type: 'button', onclick: send }, '↻ ' + t('resend'))); });
      };
      send();
    }
    function showResult(res, status) {
      const allFixed = round > 0 && res.score === res.total;
      const msg = allFixed ? t('allFixed') : res.percent >= 90 ? t('m90') : res.percent >= 70 ? t('m70') : res.percent >= 50 ? t('m50') : t('m0');
      const wrongIds = res.details.filter((d) => !d.ok).map((d) => d.id);
      const filt = h('div', { class: 'actions' });
      let fm = 'all';
      const bAll = h('button', { type: 'button', class: 'btn sm primary', onclick: () => { fm = 'all'; ctrl.filter('all'); bAll.classList.add('primary'); bWrong.classList.remove('primary'); } }, '👀 ', ti('span', 'showAll'));
      const bWrong = h('button', { type: 'button', class: 'btn sm', onclick: () => { fm = 'wrong'; ctrl.filter('wrong'); bWrong.classList.add('primary'); bAll.classList.remove('primary'); } }, '❌ ', ti('span', 'showWrong'));
      if (wrongIds.length) filt.append(bAll, bWrong);
      const acts = h('div', { class: 'actions' });
      if (wrongIds.length) acts.append(h('button', { type: 'button', class: 'btn warn', onclick: () => { round++; start(new Set(wrongIds)); } }, '🔁 ', ti('span', 'redo'), ' (' + wrongIds.length + ')'));
      acts.append(h('button', { type: 'button', class: 'btn alt', onclick: () => { round = 0; start(null); } }, '🔄 ', ti('span', 'retry')));
      if (o.onExit) acts.append(h('button', { type: 'button', class: 'btn ghost', onclick: o.onExit }, '📚 ', ti('span', 'tryOther')));
      const card = h('div', { class: 'card' },
        round > 0 ? h('div', { class: 'pill pink' }, t('roundN') + ' ' + round) : null,
        h('div', { class: 'ring', style: { '--p': res.percent } }, h('div', {}, h('span', {}, res.score + '/' + res.total, h('small', { text: res.percent + '%' })))),
        h('div', { class: 'msg', text: msg }),
        h('div', { class: 'stat', html: '✔ ' + esc(t('correctN')) + ': <b>' + res.score + '</b> &nbsp; ✘ ' + esc(t('wrongN')) + ': <b>' + (res.total - res.score) + '</b>' }),
        status, filt, acts);
      resultBox.innerHTML = ''; resultBox.append(card);
      try { resultBox.scrollIntoView({ behavior: 'smooth', block: 'start' }); } catch (e) {}
    }
    start(null);
    return { destroy: () => { stopTimer(); stopHl(); if (ctrl) ctrl.stopMedia(); }, submit: () => submit(true), get ctrl() { return ctrl; }, get last() { return lastRes; } };
  }

  global.Engine = { enumerate, parseFill, render, play, normRewrite, initHighlighter, wrapRange, speakScore };
})(typeof window !== 'undefined' ? window : globalThis);
