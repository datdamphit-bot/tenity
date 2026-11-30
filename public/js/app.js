/* Trang học sinh: chọn lớp → chọn bài → làm bài. Không cần đăng nhập. */
(function () {
  'use strict';
  const C = window.Common, E = window.Engine;
  const { h, t, esc } = C;
  const app = document.getElementById('app');
  let site = C.mergeSite(C.LS.get('site_cache', null));
  let list = null, player = null, loadErr = null;

  function applySite(s) {
    site = C.applyTheme(s);
    document.getElementById('mascot').textContent = site.mascot || '🦄';
    document.getElementById('siteName').textContent = C.pick(site.siteName);
    document.getElementById('tagline').textContent = C.pick(site.tagline);
    document.title = C.pick(site.siteName) || 'Lớp học vui';
  }
  applySite(site);

  const levelName = (id) => { const l = site.levels.find((x) => x.id === id); return l ? C.pick(l) : (id || ''); };
  const asgTitle = (a) => C.pick(C.pair(a.title, a.titleEn));
  const loading = () => h('div', { class: 'center' }, h('span', { class: 'spin' }), h('div', { 'data-i': 'loading', text: t('loading') }));

  async function ensureData(force) {
    if (list && !force) return;
    try {
      const [s, l] = await Promise.all([C.api('/site').catch(() => ({})), C.api('/assignments')]);
      if (s && Object.keys(s).length) { C.LS.set('site_cache', s); applySite(s); }
      list = l; loadErr = null;
    } catch (e) { loadErr = e; list = []; }
  }
  const errorBox = (e) => h('div', { class: 'card center' }, h('div', { style: { fontSize: '2.4rem' } }, '😵'), h('b', { text: t('error') }), h('div', { class: 'hint', text: e && e.message ? e.message : '' }));

  /* ----- Trang chủ: chọn lớp ----- */
  async function viewHome() {
    app.replaceChildren(loading()); await ensureData();
    const count = (id) => list.filter((a) => a.level === id).length;
    const known = new Set(site.levels.map((l) => l.id));
    const extra = list.filter((a) => !known.has(a.level));
    const wrap = h('div', {});
    wrap.append(h('div', { class: 'hero' }, h('h1', { text: C.pick(site.siteName) }), h('p', { text: C.pick(site.tagline) })));
    const ann = C.pick(site.announce); if (ann) wrap.append(h('div', { class: 'announce', text: '📢 ' + ann }));
    if (loadErr) { wrap.append(errorBox(loadErr)); app.replaceChildren(wrap); return; }
    wrap.append(h('h2', { 'data-i': 'chooseLevel', text: t('chooseLevel'), style: { textAlign: 'center' } }));
    const grid = h('div', { class: 'grid' });
    site.levels.forEach((l) => {
      const n = count(l.id);
      grid.append(h('button', { class: 'card level-card', type: 'button', onclick: () => { location.hash = '#/l/' + l.id; } },
        h('span', { class: 'em', text: l.emoji || '📘' }), h('b', { text: C.pick(l) }), h('small', { text: n + ' ' + (n === 1 ? '📄' : '📄') })));
    });
    if (extra.length) grid.append(h('button', { class: 'card level-card', type: 'button', onclick: () => { location.hash = '#/l/_other'; } }, h('span', { class: 'em', text: '📦' }), h('b', { text: '…' }), h('small', { text: extra.length + ' 📄' })));
    wrap.append(grid); app.replaceChildren(wrap);
  }

  /* ----- Danh sách bài của một lớp ----- */
  async function viewLevel(id) {
    app.replaceChildren(loading()); await ensureData();
    const known = new Set(site.levels.map((l) => l.id));
    const items = list.filter((a) => id === '_other' ? !known.has(a.level) : a.level === id);
    const wrap = h('div', {});
    wrap.append(h('div', { class: 'crumbs' }, h('a', { class: 'btn sm', href: '#/' }, '← ', h('span', { 'data-i': 'home', text: t('home') })), h('h2', { style: { margin: 0 }, text: id === '_other' ? '…' : levelName(id) })));
    if (loadErr) wrap.append(errorBox(loadErr));
    else if (!items.length) wrap.append(h('div', { class: 'card center' }, h('div', { style: { fontSize: '2.4rem' } }, '🌈'), h('div', { 'data-i': 'noAsg', text: t('noAsg') })));
    else {
      const box = h('div', { class: 'list' });
      items.forEach((a) => box.append(h('a', { class: 'card asg', href: '#/a/' + a.id },
        h('span', { style: { fontSize: '2rem' }, text: '📝' }),
        h('span', { class: 'tt' }, h('b', { text: asgTitle(a) }), h('small', { text: a.qCount + ' ' + t('nQ') + (a.timeLimitMin ? ' · ⏰ ' + a.timeLimitMin + ' ' + C.tOne('minutes', 'vi') : '') })),
        h('span', { class: a.instant ? 'pill' : 'pill pink', text: a.instant ? C.t('practiceTag') : C.t('examTag') }))));
      wrap.append(box);
    }
    app.replaceChildren(wrap);
  }

  /* ----- Một bài tập: ghi chú → nhập tên → làm bài ----- */
  async function viewAssignment(id) {
    app.replaceChildren(loading());
    let A;
    try { A = await C.api('/assignments/' + encodeURIComponent(id)); }
    catch (e) { app.replaceChildren(h('div', { class: 'card center' }, h('div', { style: { fontSize: '2.4rem' } }, '🔍'), h('b', { 'data-i': 'notFound', text: t('notFound') }), h('div', {}, h('a', { class: 'btn sm', href: '#/' }, '← ', t('home'))))); return; }
    const saved = C.LS.get('student', { name: '', className: '' });
    const notesHtml = A.notes && A.notes.trim() ? C.sanitize(A.notes) : '';
    const mkNotes = () => notesHtml ? h('details', { class: 'notes', open: true }, h('summary', {}, h('b', { 'data-i': 'notes', text: '📌 ' + t('notes') })), h('div', { class: 'notes-body', html: notesHtml })) : null;
    const back = A.level ? '#/l/' + A.level : '#/';
    const nameIn = h('input', { type: 'text', maxlength: 60, autocomplete: 'name', value: saved.name, 'data-i-ph': 'yourName', placeholder: t('yourName') });
    const classIn = h('input', { type: 'text', maxlength: 40, value: saved.className, 'data-i-ph': 'yourClass', placeholder: t('yourClass') });
    const save = () => C.LS.set('student', { name: nameIn.value.trim(), className: classIn.value.trim() });
    nameIn.addEventListener('input', save); classIn.addEventListener('input', save);
    const startBtn = h('button', { class: 'btn primary big', type: 'button', onclick: () => {
      if (!nameIn.value.trim()) { C.toast(t('needName')); nameIn.focus(); return; }
      save(); begin();
    } }, '🚀 ', h('span', { 'data-i': 'start', text: t('start') }));
    const wrap = h('div', {},
      h('div', { class: 'crumbs' }, h('a', { class: 'btn sm', href: back }, '← ', h('span', { 'data-i': 'back', text: t('back') }))),
      h('div', { class: 'hero', style: { paddingTop: 0 } }, h('h1', { text: C.pick(C.pair(A.title, A.titleEn)) }),
        h('div', {}, h('span', { class: 'pill', text: levelName(A.level) }), ' ', h('span', { class: 'pill pink', text: (countUnits(A)) + ' ' + t('nQ') }), A.settings && A.settings.timeLimitMin ? ' ' : null, A.settings && A.settings.timeLimitMin ? h('span', { class: 'pill gray', text: '⏰ ' + A.settings.timeLimitMin + ' ' + C.tOne('minutes', 'vi') }) : null)),
      mkNotes(),
      h('div', { class: 'card' }, h('div', { class: 'two' }, h('div', {}, h('label', { class: 'f', 'data-i': 'yourName', text: t('yourName') }), nameIn), h('div', {}, h('label', { class: 'f', 'data-i': 'yourClass', text: t('yourClass') }), classIn)),
        h('div', { class: 'actions' }, startBtn)));
    app.replaceChildren(wrap);

    function begin() {
      const host = h('div', {});
      app.replaceChildren(h('div', { class: 'crumbs' }, h('a', { class: 'btn sm', href: back }, '← ', h('span', { 'data-i': 'back', text: t('back') })), h('b', { text: C.pick(C.pair(A.title, A.titleEn)) })), host);
      player = E.play(host, A, {
        notesNode: mkNotes(),
        onExit: () => { location.hash = back; },
        onSubmit: (payload) => C.api('/results', { method: 'POST', body: Object.assign({ assignmentId: A.id, name: nameIn.value.trim(), className: classIn.value.trim() }, payload) }),
      });
      window.scrollTo(0, 0);
    }
  }
  function countUnits(a) {
    let n = 0; (a.questions || []).forEach((q) => { n += (q.type === 'reading' || q.type === 'listening') ? (q.items || []).length : q.type === 'cloze' ? (q.blanks || []).length : q.type === 'passfix' ? (q.items || []).length : 1; }); return n;
  }

  /* ----- Điều hướng ----- */
  function route() {
    if (player) { player.destroy(); player = null; }
    const m = location.hash.replace(/^#\/?/, '').split('/');
    if (m[0] === 'a' && m[1]) viewAssignment(decodeURIComponent(m[1]));
    else if (m[0] === 'l' && m[1]) viewLevel(decodeURIComponent(m[1]));
    else viewHome();
    window.scrollTo(0, 0);
  }
  document.querySelectorAll('.langsw button').forEach((b) => b.addEventListener('click', () => C.setLang(b.dataset.l)));
  C.onLang(() => {
    applySite(site);
    if (!player) { const r = location.hash.replace(/^#\/?/, '').split('/')[0]; if (r !== 'a') route(); }
  });
  window.addEventListener('hashchange', route);
  C.applyI18n(document);
  route();
  // đọc lại cấu hình mới nhất của trường lớp (ví dụ ngôn ngữ mặc định)
  if (C.LS.get('lang', null) === null && site.defaultLang) C.setLang(site.defaultLang);
})();
