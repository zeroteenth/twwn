/* บัญชีรายรับรายจ่าย — โค้ดหน้าเว็บทั้งหมด
 * เก็บข้อมูล: ปกติใช้ localStorage ของเบราว์เซอร์
 * ถ้าเปิดเป็น artifact บน claude.ai จะใช้ที่เก็บข้อมูลส่วนตัวของผู้ใช้แทน (คนอื่นมองไม่เห็น)
 */
{
  'use strict';

  const P = window.StatementParser;
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const pad = n => String(n).padStart(2, '0');
  const isoOf = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const todayISO = () => isoOf(new Date());
  const nowHM = () => { const d = new Date(); return `${pad(d.getHours())}:${pad(d.getMinutes())}`; };
  const parseISO = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

  const NUM = new Intl.NumberFormat('th-TH', { minimumFractionDigits: 0, maximumFractionDigits: 2 });
  const baht = n => '฿' + NUM.format(Math.round(n * 100) / 100);
  const signed = (n, type) => (type === 'in' ? '+' : '−') + baht(n);
  const F_MONTH = new Intl.DateTimeFormat('th-TH', { month: 'long', year: 'numeric' });
  const F_DAY = new Intl.DateTimeFormat('th-TH', { weekday: 'short', day: 'numeric', month: 'short' });
  const F_SHORT = new Intl.DateTimeFormat('th-TH', { day: 'numeric', month: 'short' });
  const F_FULL = new Intl.DateTimeFormat('th-TH', { day: 'numeric', month: 'short', year: '2-digit' });
  const COMPACT = new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 });

  const ICONS = {
    game: '<path d="M7 8h10a5 5 0 0 1 4.8 6.3l-.6 2.2a2.6 2.6 0 0 1-4.4 1L15 15.5H9l-1.8 2a2.6 2.6 0 0 1-4.4-1l-.6-2.2A5 5 0 0 1 7 8z"/><path d="M8 10.5v3M6.5 12h3"/><path d="M15.5 11h.01M17.5 13h.01" stroke-width="2.6"/>',
    food: '<path d="M3 12h18a9 9 0 0 1-18 0z"/><path d="M7.5 12a4.5 3.5 0 0 1 9 0"/><path d="M14 3.5 11 10M19 5l-5.5 5.5"/>',
    work: '<rect x="3" y="7.5" width="18" height="12" rx="2"/><path d="M9 7.5V6a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2v1.5M3 13h18M11 13v2h2v-2"/>',
    shop: '<path d="M5 8h14l-1.2 12H6.2z"/><path d="M9 10V7a3 3 0 0 1 6 0v3"/>',
    'other-out': '<circle cx="12" cy="12" r="8.5"/><path d="M8 12h8"/>',
    'other-in': '<circle cx="12" cy="12" r="8.5"/><path d="M8 12h8M12 8v8"/>',
    tag: '<path d="M3.5 12.5v-8a1 1 0 0 1 1-1h8l8 8-9 9z"/><path d="M8.5 8.5h.01" stroke-width="3"/>',
  };
  const MAIN = ['game', 'food', 'work', 'shop'];
  const K_TX = 'twwn.tx.v1', K_CAT = 'twwn.cat.v1', K_LAST = 'twwn.lastcat', K_VIEW = 'twwn.view';

  const LS = {
    get(k) { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch { return false; } },
  };

  // ---------------- state ----------------
  const S = {
    mode: window.claude && typeof window.claude.use === 'function' ? 'connecting' : 'local',
    cloud: null,
    tx: new Map(),
    pending: new Map(),
    cats: P.DEFAULT_CATS.map(c => ({ ...c, kw: [...c.kw] })),
    catsLoaded: false,
    ready: false,
    syncNote: '',
    syncWarn: false,
    ym: todayISO().slice(0, 7),
    view: LS.get(K_VIEW) === 'year' ? 'year' : 'month',
    filter: 'all',
    q: '',
    limit: 120,
    sumKind: 'out',
    editId: null,
    formCat: LS.get(K_LAST) || 'food',
    dateTouched: false,
    review: null,
    pdf: null,
    demo: null,
  };

  // ---------------- helpers: categories ----------------
  const catById = id => S.cats.find(c => c.id === id) || S.cats.find(c => c.id === 'other-out');
  const catColor = c => `var(--s${c && c.slot ? c.slot : 0})`;
  const catInk = c => (c && c.slot === 4 ? '#0b0b0b' : '#fff');
  const icon = id => `<svg viewBox="0 0 24 24" aria-hidden="true">${ICONS[id] || ICONS.tag}</svg>`;
  const icoHTML = c => `<span class="ico" style="--c:${catColor(c)};--ci:${catInk(c)}">${icon(c.id)}</span>`;

  function mergeCats(saved) {
    if (!Array.isArray(saved)) return S.cats;
    const out = [];
    const seen = new Set();
    for (const raw of saved) {
      if (!raw || typeof raw.id !== 'string' || seen.has(raw.id)) continue;
      const def = P.DEFAULT_CATS.find(d => d.id === raw.id);
      const type = def ? def.type : raw.type === 'in' ? 'in' : 'out';
      out.push({
        id: raw.id.slice(0, 40),
        name: String(raw.name || (def && def.name) || 'หมวด').slice(0, 30),
        type,
        slot: def ? def.slot : Math.max(0, Math.min(8, Number(raw.slot) || 0)),
        kw: Array.isArray(raw.kw) ? raw.kw.map(k => String(k).slice(0, 40)).filter(Boolean).slice(0, 80) : [],
      });
      seen.add(raw.id);
    }
    for (const d of P.DEFAULT_CATS) if (!seen.has(d.id)) out.push({ ...d, kw: [...d.kw] });
    return out;
  }

  function clean(t) {
    if (!t || typeof t !== 'object') return null;
    const amount = Math.round(Number(t.amount) * 100) / 100;
    if (typeof t.id !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(t.date) || !(amount > 0) || amount > 1e10) return null;
    const out = {
      id: t.id.slice(0, 60),
      date: t.date,
      time: /^\d{2}:\d{2}$/.test(t.time) ? t.time : '',
      type: t.type === 'in' ? 'in' : 'out',
      cat: typeof t.cat === 'string' ? t.cat.slice(0, 40) : (t.type === 'in' ? 'other-in' : 'other-out'),
      amount,
      note: typeof t.note === 'string' ? t.note.slice(0, 200) : '',
      src: t.src === 'import' ? 'import' : 'manual',
      ts: Number(t.ts) || 0,
    };
    if (typeof t.ref === 'string') out.ref = t.ref.slice(0, 80);
    return out;
  }

  // ---------------- storage ----------------
  function loadLocal() {
    const arr = LS.get(K_TX);
    if (Array.isArray(arr)) for (const t of arr) { const c = clean(t); if (c) S.tx.set(c.id, c); }
    S.cats = mergeCats(LS.get(K_CAT) || S.cats);
    S.catsLoaded = true;
    S.ready = true;
  }
  function saveLocal() {
    if (!LS.set(K_TX, [...S.tx.values()])) toast('บันทึกลงเบราว์เซอร์ไม่ได้ ลองสำรองเป็นไฟล์ไว้ก่อน');
  }

  function goLocal() {
    S.mode = 'local';
    S.tx = new Map();
    loadLocal();
    if (S.pending.size) {
      for (const [id, t] of S.pending) t ? S.tx.set(id, t) : S.tx.delete(id);
      S.pending.clear();
      saveLocal();
    }
    render();
  }

  function failMsg(e) {
    const code = e && e.code;
    if (code === 'quota_exceeded') return 'พื้นที่เก็บข้อมูลเต็ม ลองสำรองเป็นไฟล์แล้วลบรายการเก่า';
    if (code === 'invalid_argument') return 'บันทึกไม่ได้ บัญชีที่เปิดอยู่อาจมีสิทธิ์ดูอย่างเดียว';
    if (code === 'resource_exhausted') return 'บันทึกเร็วเกินไป รอสักครู่แล้วลองอีกครั้ง';
    return 'ยังบันทึกไม่ได้ ลองอีกครั้งภายหลัง';
  }

  async function writeDoc(id, t) {
    const ref = S.cloud.col.doc(id);
    for (let i = 0; ; i++) {
      try { return t ? await ref.set(t) : await ref.delete(); } catch (e) {
        const code = e && e.code;
        if (code === 'unavailable' && i < 1) { await sleep(400 + Math.random() * 800); continue; }
        if (code === 'resource_exhausted' && i < 3) { await sleep(1000 * 2 ** i); continue; }
        throw e;
      }
    }
  }

  async function persist(ops, progress) {
    if (S.mode === 'local') { saveLocal(); return 0; }
    if (S.mode === 'connecting') { for (const [id, t] of ops) S.pending.set(id, t); return 0; }
    let i = 0, done = 0, failed = 0, lastErr = null;
    const worker = async () => {
      while (i < ops.length) {
        const [id, t] = ops[i++];
        try { await writeDoc(id, t); } catch (e) { failed++; lastErr = e; }
        done++;
        if (progress) progress(done, ops.length);
      }
    };
    await Promise.all(Array.from({ length: Math.min(3, ops.length) }, worker));
    if (failed) toast(failMsg(lastErr) + (ops.length > 1 ? ` (${failed} รายการ)` : ''));
    return failed;
  }

  function putTx(list, progress) {
    for (const t of list) S.tx.set(t.id, t);
    render();
    return persist(list.map(t => [t.id, t]), progress);
  }
  function delTx(ids) {
    for (const id of ids) S.tx.delete(id);
    render();
    return persist(ids.map(id => [id, null]));
  }

  async function persistCats() {
    if (S.mode === 'local') { if (!LS.set(K_CAT, S.cats)) toast('บันทึกหมวดลงเบราว์เซอร์ไม่ได้'); return; }
    if (S.mode !== 'cloud') return;
    try { await S.cloud.cat.set({ list: S.cats }); } catch (e) { toast(failMsg(e)); }
  }

  async function connect() {
    let db = null, user = null, uid = null;
    try {
      [db, user] = await Promise.all([window.claude.use('db'), window.claude.use('user')]);
      uid = db && user ? await user.id() : null;
    } catch { db = null; }
    if (!db || !uid) { goLocal(); return; }
    const base = 'data/users/' + uid;
    try {
      S.cloud = { col: db.collection(base), cat: db.doc(base + '/lists/cats/all') };
    } catch { goLocal(); return; }
    S.mode = 'cloud';
    const ops = [...S.pending];
    S.pending.clear();
    if (ops.length) persist(ops);

    const timer = setTimeout(() => {
      if (!S.ready) setSync('ยังโหลดข้อมูลไม่ได้ ตรวจอินเทอร์เน็ตแล้วรอสักครู่', true);
    }, 10000);
    S.cloud.col.onSnapshot(snap => {
      const m = new Map();
      for (const d of snap.docs) { const t = clean({ ...d.data(), id: d.id }); if (t) m.set(t.id, t); }
      S.tx = m;
      if (!snap.metadata.fromCache) { clearTimeout(timer); S.ready = true; setSync('', false); }
      render();
    }, () => {
      clearTimeout(timer);
      S.ready = true;
      setSync('ขาดการเชื่อมต่อ ข้อมูลที่เห็นอาจไม่ล่าสุด', true);
      render();
    });
    S.cloud.cat.onSnapshot(snap => {
      if (snap.exists) { const d = snap.data(); if (d && Array.isArray(d.list)) S.cats = mergeCats(d.list); }
      if (!snap.metadata.fromCache) S.catsLoaded = true;
      render();
    }, () => { S.catsLoaded = true; });
  }

  function setSync(note, warn) { S.syncNote = note; S.syncWarn = warn; renderSync(); }

  // ---------------- demo data (shown only while the ledger is empty) ----------------
  function demoTx() {
    const now = new Date();
    const y = now.getFullYear(), m = now.getMonth(), today = now.getDate();
    const rows = [
      [13, 'work', 2400, 'ค่าจ้างพาร์ทไทม์', '18:00'], [12, 'food', 45, 'ข้าวมันไก่', '12:10'],
      [11, 'game', 100, 'เติม ROV', '20:30'], [10, 'food', 50, 'ก๋วยเตี๋ยว', '12:20'],
      [9, 'shop', 299, 'หูฟังจาก Shopee', '21:05'], [8, 'food', 35, 'ชานมไข่มุก', '15:40'],
      [7, 'food', 60, 'ข้าวกะเพราไข่ดาว', '19:00'], [6, 'shop', 82, '7-Eleven', '08:05'],
      [5, 'other-in', 300, 'ขายของมือสอง', '17:30'], [4, 'game', 349, 'เกมใน Steam', '22:10'],
      [3, 'food', 45, 'ข้าวผัด', '12:05'], [2, 'work', 2400, 'ค่าจ้างพาร์ทไทม์', '18:00'],
      [1, 'food', 120, 'หมูกระทะกับเพื่อน', '19:30'], [0, 'food', 40, 'ข้าวเหนียวหมูปิ้ง', '07:40'],
    ];
    return rows.map(([back, cat, amount, note, time], i) => {
      const d = new Date(y, m, Math.max(1, today - back));
      const c = catById(cat);
      return { id: 'demo' + i, date: isoOf(d), time, type: c.type, cat, amount, note, src: 'manual', ts: i, demo: true };
    });
  }
  const showingDemo = () => S.ready && S.tx.size === 0;
  const allTx = () => (showingDemo() ? (S.demo ||= demoTx()) : [...S.tx.values()]);

  // ---------------- render ----------------
  const sortTx = (a, b) => (b.date + b.time).localeCompare(a.date + a.time) || b.ts - a.ts;
  const isYear = () => S.view === 'year';
  const scope = () => (isYear() ? S.ym.slice(0, 4) : S.ym);
  const unit = () => (isYear() ? 'ปี' : 'เดือน');
  const F_MLONG = new Intl.DateTimeFormat('th-TH', { month: 'long' });
  const F_MSHORT = new Intl.DateTimeFormat('th-TH', { month: 'short' });

  function totals(list, prefix) {
    let inc = 0, exp = 0, n = 0;
    for (const t of list) if (t.date.startsWith(prefix)) { n++; t.type === 'in' ? (inc += t.amount) : (exp += t.amount); }
    return { inc, exp, net: inc - exp, n };
  }
  function shiftYM(ym, k) {
    const [y, m] = ym.split('-').map(Number);
    const d = new Date(y, m - 1 + k, 1);
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
  }
  const moneyNet = n => (n < 0 ? '−' : '+') + baht(Math.abs(n));

  function render() {
    renderSync();
    renderTop();
    renderForm();
    renderList();
    renderCatBars();
    drawChart();
    renderStoreNote();
  }

  function renderSync() {
    const el = $('#sync');
    let text;
    if (S.syncNote) text = S.syncNote;
    else if (S.mode === 'connecting') text = 'กำลังโหลดข้อมูล…';
    else if (S.mode === 'cloud') text = S.ready ? 'บันทึกออนไลน์ เห็นเฉพาะคุณ' : 'กำลังโหลดข้อมูล…';
    else text = 'บันทึกในเบราว์เซอร์นี้';
    el.textContent = text;
    el.classList.toggle('warn', !!S.syncWarn);
  }

  function renderTop() {
    const list = allTx();
    const [y, m] = S.ym.split('-').map(Number);
    const u = unit();
    $('#monthLabel').textContent = isYear() ? `ปี ${y + 543}` : F_MONTH.format(new Date(y, m - 1, 1));
    $('#prevM').setAttribute('aria-label', u + 'ก่อน');
    $('#nextM').setAttribute('aria-label', u + 'ถัดไป');
    $$('.viewseg button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.v === S.view)));
    $('#netLab').textContent = 'คงเหลือทั้ง' + u;
    const known = S.ready || S.tx.size > 0;
    const cur = totals(list, scope());
    const prev = totals(list, isYear() ? String(y - 1) : shiftYM(S.ym, -1));
    $('#net').textContent = known ? (cur.net < 0 ? '−' : '') + baht(Math.abs(cur.net)) : '—';
    $('#inc').textContent = known ? '+' + baht(cur.inc) : '—';
    $('#exp').textContent = known ? '−' + baht(cur.exp) : '—';
    const delta = (a, b) => {
      if (!known || !b) return '';
      const p = Math.round(((a - b) / b) * 100);
      if (p === 0) return `เท่ากับ${u}ก่อน`;
      // ฐานเล็กมาก (เช่น เพิ่งเริ่มจดปลายปีก่อน) เปอร์เซ็นต์จะสูงเกินจริง บอกเป็นจำนวนเงินแทน
      if (p >= 300) return `▲ มากกว่า${u}ก่อน ${baht(a - b)}`;
      return (p > 0 ? '▲ ' : '▼ ') + Math.abs(p) + `% จาก${u}ก่อน`;
    };
    $('#incD').textContent = delta(cur.inc, prev.inc);
    $('#expD').textContent = delta(cur.exp, prev.exp);
    const share = cur.inc > 0 ? cur.exp / cur.inc : cur.exp > 0 ? 1 : 0;
    $('#meterFill').style.width = Math.min(100, Math.round(share * 100)) + '%';
    let mt = '';
    if (known && cur.inc > 0 && cur.exp <= cur.inc) mt = `ใช้ไปแล้ว ${Math.round(share * 100)}% ของรายรับทั้ง${u}`;
    else if (known && cur.exp > cur.inc) mt = `ใช้เกินรายรับ ${baht(cur.exp - cur.inc)}`;
    else if (known) mt = `ยังไม่มีรายการใน${u}นี้`;
    $('#meterText').textContent = mt;
    let all = 0;
    for (const t of list) all += t.type === 'in' ? t.amount : -t.amount;
    $('#allBal').textContent = known && list.length ? `ยอดสะสมทั้งหมด ${(all < 0 ? '−' : '') + baht(Math.abs(all))}` : '';
  }

  function renderForm() {
    if (!S.cats.find(c => c.id === S.formCat)) S.formCat = 'food';
    const pick = $('#catPick');
    pick.innerHTML = MAIN.map(id => catById(id)).map(c =>
      `<button type="button" class="cat" role="radio" aria-checked="${c.id === S.formCat}" data-cat="${esc(c.id)}">${icoHTML(c)}<span>${esc(c.name)}</span></button>`).join('');
    const others = S.cats.filter(c => !MAIN.includes(c.id));
    $('#catMore').innerHTML = others.map(c =>
      `<button type="button" class="chip" role="radio" aria-checked="${c.id === S.formCat}" data-cat="${esc(c.id)}"><span class="dot" style="--c:${catColor(c)}"></span>${esc(c.name)}<span class="sr">${c.type === 'in' ? ' (รายรับ)' : ''}</span></button>`).join('');
    const c = catById(S.formCat);
    $('#saveBtn').textContent = S.editId ? 'บันทึกการแก้ไข' : c.type === 'in' ? 'บันทึกรายรับ' : 'บันทึกรายจ่าย';
    $('#formTitle').textContent = S.editId ? 'แก้ไขรายการ' : 'จดรายการ';
    $('#cancelEdit').hidden = !S.editId;
    $('#delBtn').hidden = !S.editId;
    const q = c.type === 'in' ? [100, 300, 500, 1000] : [20, 40, 50, 100, 200];
    $('#quick').innerHTML = q.map(v => `<button type="button" class="chip" data-q="${v}">${NUM.format(v)}</button>`).join('');
    if (!S.dateTouched && !S.editId) $('#date').value = todayISO();
  }

  function filteredMonth() {
    const q = S.q.trim().toLowerCase();
    return allTx().filter(t => t.date.startsWith(S.ym))
      .filter(t => S.filter === 'all' || t.cat === S.filter)
      .filter(t => !q || (t.note + ' ' + catById(t.cat).name).toLowerCase().includes(q))
      .sort(sortTx);
  }

  // เดือนที่จะแสดงในมุมมองรายปี: ปีที่ผ่านมาแสดงครบ 12 เดือน ปีนี้แสดงถึงเดือนปัจจุบัน (บวกเดือนที่มีรายการ)
  function yearMonths(list, y) {
    const now = todayISO();
    const lastM = String(y) < now.slice(0, 4) ? 12 : String(y) === now.slice(0, 4) ? Number(now.slice(5, 7)) : 0;
    const out = [];
    for (let m = 12; m >= 1; m--) {
      const ym = `${y}-${pad(m)}`;
      const t = totals(list, ym);
      if (m <= lastM || t.n) out.push({ ym, m, ...t });
    }
    return out;
  }

  function renderYearList() {
    const y = Number(S.ym.slice(0, 4));
    const months = yearMonths(allTx(), y);
    const list = $('#list');
    if (!months.length) { list.innerHTML = '<p class="empty">ยังไม่มีรายการในปีนี้</p>'; return; }
    list.innerHTML = months.map(r => {
      const name = F_MLONG.format(new Date(y, r.m - 1, 1));
      const meta = r.n ? `${r.n} รายการ · รับ +${baht(r.inc)} · จ่าย −${baht(r.exp)}` : 'ไม่มีรายการ';
      return `<button type="button" class="tx mrow" data-ym="${r.ym}" aria-label="${esc(name)} คงเหลือ ${esc(moneyNet(r.net))} กดเพื่อดูรายการ"><span class="tt"><b>${esc(name)}</b><small>${esc(meta)}</small></span><span class="am ${r.net >= 0 && r.n ? 'in' : ''}">${r.n ? esc(moneyNet(r.net)) : '–'}</span></button>`;
    }).join('');
  }

  function renderList() {
    const year = isYear();
    $('#listTitle').textContent = year ? 'สรุปรายเดือน' : 'รายการ';
    $('#q').hidden = year;
    $('#chips').hidden = year;
    $('#demoNote').hidden = !showingDemo();
    const list = $('#list');
    if (!S.ready && S.tx.size === 0) {
      list.innerHTML = '<p class="empty">กำลังโหลดข้อมูล…</p>';
      $('#more').hidden = true;
      return;
    }
    if (year) { $('#more').hidden = true; renderYearList(); return; }

    const monthAll = allTx().filter(t => t.date.startsWith(S.ym));
    const present = new Set(monthAll.map(t => t.cat));
    if (S.filter !== 'all' && !present.has(S.filter)) S.filter = 'all';
    $('#chips').innerHTML = [`<button type="button" class="chip" aria-pressed="${S.filter === 'all'}" data-f="all">ทั้งหมด</button>`]
      .concat(S.cats.filter(c => present.has(c.id)).map(c =>
        `<button type="button" class="chip" aria-pressed="${S.filter === c.id}" data-f="${esc(c.id)}"><span class="dot" style="--c:${catColor(c)}"></span>${esc(c.name)}</button>`)).join('');

    const rows = filteredMonth();
    if (!rows.length) {
      list.innerHTML = `<p class="empty">${S.q || S.filter !== 'all' ? 'ไม่พบรายการที่ตรงกัน' : 'ยังไม่มีรายการในเดือนนี้ เริ่มจดจากช่องด้านบนได้เลย'}</p>`;
      $('#more').hidden = true;
      return;
    }
    const shown = rows.slice(0, S.limit);
    const dayNet = new Map();
    for (const t of rows) dayNet.set(t.date, (dayNet.get(t.date) || 0) + (t.type === 'in' ? t.amount : -t.amount));
    let html = '', lastDay = '';
    for (const t of shown) {
      if (t.date !== lastDay) {
        lastDay = t.date;
        html += `<div class="day"><span>${esc(F_DAY.format(parseISO(t.date)))}</span><b>${esc(moneyNet(dayNet.get(t.date)))}</b></div>`;
      }
      const c = catById(t.cat);
      const meta = [c.name, t.time].filter(Boolean).join(' · ');
      html += `<button type="button" class="tx" data-id="${esc(t.id)}">${icoHTML(c)}<span class="tt"><b>${esc(t.note || c.name)}</b><small>${esc(meta)}${t.src === 'import' ? '<span class="tag">Statement</span>' : ''}</small></span><span class="am ${t.type}">${esc(signed(t.amount, t.type))}</span></button>`;
    }
    list.innerHTML = html;
    $('#more').hidden = rows.length <= S.limit;
    $('#more').textContent = `แสดงเพิ่ม (อีก ${rows.length - S.limit} รายการ)`;
  }

  function renderCatBars() {
    $$('.seg button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.k === S.sumKind)));
    const sums = new Map();
    let total = 0;
    const pre = scope();
    for (const t of allTx()) {
      if (!t.date.startsWith(pre) || t.type !== S.sumKind) continue;
      sums.set(t.cat, (sums.get(t.cat) || 0) + t.amount);
      total += t.amount;
    }
    const rows = [...sums].sort((a, b) => b[1] - a[1]);
    const el = $('#catBars');
    if (!rows.length) {
      el.innerHTML = `<p class="empty">ยังไม่มี${S.sumKind === 'in' ? 'รายรับ' : 'รายจ่าย'}ใน${unit()}นี้</p>`;
      return;
    }
    const max = rows[0][1];
    el.innerHTML = rows.map(([id, v]) => {
      const c = catById(id);
      const pct = Math.round((v / total) * 100);
      return `<button type="button" class="cb" data-f="${esc(id)}" aria-label="${esc(c.name)} ${esc(baht(v))} ${pct}%${isYear() ? '' : ' กดเพื่อดูรายการ'}">
        <span class="nm"><span class="dot" style="--c:${catColor(c)}"></span>${esc(c.name)}</span>
        <span class="bar"><span style="width:${(v / max) * 100}%;background:${catColor(c)}"></span></span>
        <span class="v">${esc(baht(v))}<small>${pct}%</small></span></button>`;
    }).join('');
  }

  // ---------- column chart (SVG drawn at its own width): daily in month view, monthly in year view ----------
  let chart = null;
  function ticks(max) {
    if (max <= 0) return [0, 100];
    const raw = max / 3;
    const p = 10 ** Math.floor(Math.log10(raw));
    const step = [1, 2, 2.5, 5, 10].map(k => k * p).find(s => s >= raw);
    const out = [];
    for (let v = 0; v < max + step * 0.999; v += step) out.push(Math.round(v * 100) / 100);
    return out;
  }

  // series: [{ data, fill }] วางเป็นกลุ่มคอลัมน์ต่อช่อง
  function drawColumns(svg, n, series, xLabels, avg, avgText) {
    const W = svg.clientWidth || 320, H = 200;
    svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
    const max = Math.max(0, ...series.flatMap(s => s.data));
    const tk = ticks(max);
    const top = tk[tk.length - 1];
    const fmtTick = v => (top >= 10000 ? COMPACT.format(v) : NUM.format(v));
    const padL = Math.max(28, 8 + 7 * fmtTick(top).length), padR = 6, padT = 26, padB = 24;
    const iw = W - padL - padR, ih = H - padT - padB;
    const band = iw / n, k = series.length;
    const bw = Math.max(2, Math.min(24, (band - 4 - (k - 1) * 2) / k));
    const gw = k * bw + (k - 1) * 2;
    const yOf = v => padT + ih - (v / top) * ih;
    const yb = padT + ih;

    let g = '';
    for (const v of tk) {
      const yy = Math.round(yOf(v)) + 0.5;
      g += `<line x1="${padL}" x2="${W - padR}" y1="${yy}" y2="${yy}" stroke="${v === 0 ? 'var(--axis)' : 'var(--grid)'}" stroke-width="1"/>`;
      g += `<text x="${padL - 6}" y="${yy + 4}" text-anchor="end">${esc(fmtTick(v))}</text>`;
    }
    for (let i = 0; i < n; i++) {
      series.forEach((s, si) => {
        const v = s.data[i];
        if (!v) return;
        const h = Math.max(1, (v / top) * ih);
        const x = padL + i * band + (band - gw) / 2 + si * (bw + 2);
        const r = Math.min(4, bw / 2, h);
        g += `<path d="M${x} ${yb}V${yb - h + r}Q${x} ${yb - h} ${x + r} ${yb - h}H${x + bw - r}Q${x + bw} ${yb - h} ${x + bw} ${yb - h + r}V${yb}Z" fill="${s.fill}"/>`;
      });
    }
    for (const [i, text] of xLabels) g += `<text x="${padL + (i + 0.5) * band}" y="${H - 6}" text-anchor="middle">${esc(text)}</text>`;
    if (avg > 0) {
      const ya = Math.round(yOf(avg)) + 0.5;
      g += `<line x1="${padL}" x2="${W - padR}" y1="${ya}" y2="${ya}" stroke="var(--mut)" stroke-width="1.5" stroke-dasharray="6 4"/>`;
      g += `<line id="avgKey" x1="0" x2="20" y1="9.5" y2="9.5" stroke="var(--mut)" stroke-width="1.5" stroke-dasharray="6 4"/>`;
      g += `<text id="avgLbl" x="${W - padR}" y="14" text-anchor="end">${esc(avgText)}</text>`;
    }
    g += `<rect id="hov" x="0" y="${padT}" width="${band}" height="${ih}" fill="var(--ink)" opacity="0" pointer-events="none"/>`;
    svg.innerHTML = g;
    const lblEl = $('#avgLbl', svg), keyEl = $('#avgKey', svg);
    if (lblEl && keyEl) {
      const x0 = W - padR - lblEl.getComputedTextLength() - 8;
      keyEl.setAttribute('x1', x0 - 22);
      keyEl.setAttribute('x2', x0);
    }
    return { padL, band, n, W };
  }

  function drawChart() {
    const svg = $('#daySvg');
    const [y, m] = S.ym.split('-').map(Number);
    const year = isYear();
    const now = new Date();
    const n = year ? 12 : new Date(y, m, 0).getDate();
    const out = Array(n).fill(0), inc = Array(n).fill(0);
    const pre = scope();
    for (const t of allTx()) {
      if (!t.date.startsWith(pre)) continue;
      const i = Number(year ? t.date.slice(5, 7) : t.date.slice(8)) - 1;
      (t.type === 'out' ? out : inc)[i] += t.amount;
    }
    const total = out.reduce((a, b) => a + b, 0);
    const max = Math.max(...out);
    let elapsed = n;
    if (year && y === now.getFullYear()) elapsed = now.getMonth() + 1;
    if (!year && S.ym === todayISO().slice(0, 7)) elapsed = now.getDate();
    const avg = total / Math.max(1, elapsed);

    $('#chartTitle').textContent = year ? 'รายรับรายจ่ายรายเดือน' : 'รายจ่ายรายวัน';
    $('#legend').hidden = !year;
    const sub = $('#daySub');
    let geo, rows;
    if (year) {
      const narrow = (svg.clientWidth || 320) < 520;
      const labels = Array.from({ length: 12 }, (_, i) => [i, F_MSHORT.format(new Date(y, i, 1))]).filter(([i]) => !narrow || i % 2 === 0);
      geo = drawColumns(svg, 12, [{ data: inc, fill: 'var(--s3)' }, { data: out, fill: 'var(--s1)' }], labels, avg, `เฉลี่ยจ่าย ${baht(avg)}/เดือน`);
      sub.textContent = max > 0
        ? `จ่ายมากสุดเดือน${F_MLONG.format(new Date(y, out.indexOf(max), 1))} ${baht(max)} · เฉลี่ย ${baht(avg)} ต่อเดือน`
        : 'ยังไม่มีรายจ่ายในปีนี้';
      rows = [];
      for (let i = 0; i < 12; i++) if (out[i] || inc[i]) rows.push(`<tr><td>${esc(F_MLONG.format(new Date(y, i, 1)))}</td><td class="n">${esc(baht(inc[i]))}</td><td class="n">${esc(baht(out[i]))}</td><td class="n">${esc(moneyNet(inc[i] - out[i]))}</td></tr>`);
      $('#dayTable').innerHTML = rows.length
        ? `<table><thead><tr><th>เดือน</th><th class="n">รายรับ</th><th class="n">รายจ่าย</th><th class="n">คงเหลือ</th></tr></thead><tbody>${rows.join('')}</tbody></table>`
        : '<p class="empty">ไม่มีข้อมูล</p>';
    } else {
      const labels = [1, 5, 10, 15, 20, 25, n].filter((d, i, a) => a.indexOf(d) === i && (d === n || n - d >= 3)).map(d => [d - 1, String(d)]);
      geo = drawColumns(svg, n, [{ data: out, fill: 'var(--s1)' }], labels, avg, `เฉลี่ย ${baht(avg)}/วัน`);
      sub.textContent = max > 0
        ? `ใช้มากสุดวันที่ ${F_SHORT.format(new Date(y, m - 1, out.indexOf(max) + 1))} ${baht(max)} · เฉลี่ย ${baht(avg)} ต่อวัน`
        : 'ยังไม่มีรายจ่ายในเดือนนี้';
      rows = [];
      for (let i = 0; i < n; i++) if (out[i] || inc[i]) rows.push(`<tr><td>${esc(F_SHORT.format(new Date(y, m - 1, i + 1)))}</td><td class="n">${out[i] ? esc(baht(out[i])) : '–'}</td><td class="n">${inc[i] ? esc(baht(inc[i])) : '–'}</td></tr>`);
      $('#dayTable').innerHTML = rows.length
        ? `<table><thead><tr><th>วันที่</th><th class="n">รายจ่าย</th><th class="n">รายรับ</th></tr></thead><tbody>${rows.join('')}</tbody></table>`
        : '<p class="empty">ไม่มีข้อมูล</p>';
    }
    svg.setAttribute('aria-label', `${$('#chartTitle').textContent} ${sub.textContent}`);
    chart = { ...geo, year, out, inc, y, m };
    hideTip();
  }

  let tipIdx = -1;
  function showTip(i) {
    if (!chart || i < 0 || i >= chart.n) return hideTip();
    tipIdx = i;
    const tip = $('#tip');
    if (chart.year) {
      const d = new Date(chart.y, i, 1);
      tip.innerHTML = `<b>${esc(F_MONTH.format(d))}</b>รายรับ ${esc(baht(chart.inc[i]))}<br>รายจ่าย ${esc(baht(chart.out[i]))}<br>คงเหลือ ${esc(moneyNet(chart.inc[i] - chart.out[i]))}`;
    } else {
      const d = new Date(chart.y, chart.m - 1, i + 1);
      tip.innerHTML = `<b>${esc(F_DAY.format(d))}</b>รายจ่าย ${esc(baht(chart.out[i]))}<br>รายรับ ${esc(baht(chart.inc[i]))}`;
    }
    tip.hidden = false;
    const cx = chart.padL + (i + 0.5) * chart.band;
    const w = tip.offsetWidth;
    tip.style.left = Math.max(0, Math.min(chart.W - w, cx - w / 2)) + 'px';
    tip.style.top = '-8px';
    tip.style.transform = 'translateY(-100%)';
    const hov = $('#hov');
    if (hov) { hov.setAttribute('x', chart.padL + i * chart.band); hov.setAttribute('width', chart.band); hov.setAttribute('opacity', '0.06'); }
  }
  function hideTip() {
    tipIdx = -1;
    $('#tip').hidden = true;
    const hov = $('#hov');
    if (hov) hov.setAttribute('opacity', '0');
  }

  function renderStoreNote() {
    $('#storeNote').textContent = S.mode === 'cloud'
      ? 'ข้อมูลเก็บแบบส่วนตัวผูกกับบัญชี Claude ของคุณ คนอื่นที่เปิดหน้านี้มองไม่เห็น ดาวน์โหลดเก็บไว้เป็นไฟล์ได้ทุกเมื่อ'
      : 'ข้อมูลเก็บในเบราว์เซอร์เครื่องนี้เท่านั้น ถ้าล้างข้อมูลเบราว์เซอร์รายการจะหาย สำรองเป็นไฟล์ไว้เป็นระยะ แล้วกู้คืนบนเครื่องอื่นได้';
  }

  // ---------------- toast + confirm ----------------
  let toastTimer = 0;
  function toast(text, action, fn) {
    const el = $('#toast');
    $('#toastText').textContent = text;
    const b = $('#toastAct');
    b.hidden = !action;
    b.textContent = action || '';
    b.onclick = () => { el.hidden = true; fn && fn(); };
    el.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { el.hidden = true; }, action ? 7000 : 4000);
  }
  function ask(text, yes = 'ยืนยัน') {
    const d = $('#ask');
    $('#askText').textContent = text;
    $('#askYes').textContent = yes;
    return new Promise(res => {
      const done = v => { d.close(); res(v); };
      $('#askYes').onclick = () => done(true);
      $('#askNo').onclick = () => done(false);
      d.oncancel = () => res(false);
      d.showModal();
    });
  }

  // ---------------- form ----------------
  function parseAmount(s) {
    const parts = P.normalize(s).replace(/[฿,\s]/g, '').split('+').filter(Boolean);
    if (!parts.length || parts.some(p => !/^\d*\.?\d+$/.test(p))) return NaN;
    return Math.round(parts.reduce((a, p) => a + parseFloat(p), 0) * 100) / 100;
  }

  function resetForm() {
    S.editId = null;
    S.dateTouched = false;
    $('#amt').value = '';
    $('#note').value = '';
    $('#formErr').textContent = '';
    renderForm();
  }

  function startEdit(id) {
    const t = S.tx.get(id);
    if (!t) { toast('นี่คือรายการตัวอย่าง ลองจดรายการจริงดูได้เลย'); return; }
    S.editId = id;
    S.formCat = t.cat;
    $('#amt').value = String(t.amount);
    $('#note').value = t.note;
    $('#date').value = t.date;
    $('#formErr').textContent = '';
    renderForm();
    $('#addForm').scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'center' });
    $('#amt').focus({ preventScroll: true });
  }

  $('#addForm').addEventListener('submit', e => {
    e.preventDefault();
    const amount = parseAmount($('#amt').value);
    if (!(amount > 0)) { $('#formErr').textContent = 'ใส่จำนวนเงินก่อน เช่น 45'; $('#amt').focus(); return; }
    const c = catById(S.formCat);
    const prev = S.editId ? S.tx.get(S.editId) : null;
    const dv = $('#date').value;
    const date = /^\d{4}-\d{2}-\d{2}$/.test(dv) && (S.dateTouched || prev) ? dv : todayISO();
    const t = {
      id: prev ? prev.id : newId(),
      date,
      time: prev ? prev.time : nowHM(),
      type: c.type,
      cat: c.id,
      amount,
      note: $('#note').value.trim().slice(0, 200),
      src: prev ? prev.src : 'manual',
      ts: prev ? prev.ts : Date.now(),
    };
    if (prev && prev.ref) t.ref = prev.ref;
    if (!t.date.startsWith(scope())) S.ym = t.date.slice(0, 7);
    putTx([t]);
    toast(prev ? 'แก้ไขแล้ว' : `บันทึก${c.name} ${baht(amount)} แล้ว`);
    resetForm();
    $('#amt').focus({ preventScroll: true });
  });

  $('#addForm').addEventListener('click', e => {
    const b = e.target.closest('[data-cat]');
    if (b) {
      S.formCat = b.dataset.cat;
      LS.set(K_LAST, S.formCat);
      renderForm();
      const again = $(`[data-cat="${CSS.escape(S.formCat)}"]`, $('#addForm'));
      if (again) again.focus();
      return;
    }
    const q = e.target.closest('[data-q]');
    if (q) { $('#amt').value = q.dataset.q; $('#formErr').textContent = ''; $('#amt').focus(); }
  });
  $('#date').addEventListener('input', () => { S.dateTouched = true; });
  $('#amt').addEventListener('input', () => { $('#formErr').textContent = ''; });
  $('#cancelEdit').addEventListener('click', resetForm);
  $('#delBtn').addEventListener('click', () => {
    const t = S.tx.get(S.editId);
    if (!t) return;
    resetForm();
    delTx([t.id]);
    toast('ลบรายการแล้ว', 'เลิกทำ', () => putTx([t]));
  });

  // ---------------- list + filters ----------------
  $('#list').addEventListener('click', e => {
    const mr = e.target.closest('.mrow');
    if (mr) {
      setView('month', mr.dataset.ym);
      $('.top').scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
      return;
    }
    const b = e.target.closest('.tx');
    if (b) startEdit(b.dataset.id);
  });
  $('#chips').addEventListener('click', e => { const b = e.target.closest('[data-f]'); if (b) { S.filter = b.dataset.f; S.limit = 120; renderList(); } });
  $('#catBars').addEventListener('click', e => {
    const b = e.target.closest('[data-f]');
    if (!b || isYear()) return;
    S.filter = b.dataset.f; S.limit = 120; renderList();
    $('#chips').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  });
  $('#q').addEventListener('input', e => { S.q = e.target.value; S.limit = 120; renderList(); });
  $('#more').addEventListener('click', () => { S.limit += 200; renderList(); });
  $$('.seg button').forEach(b => b.addEventListener('click', () => { S.sumKind = b.dataset.k; renderCatBars(); }));
  $('#prevM').addEventListener('click', () => { S.ym = shiftYM(S.ym, isYear() ? -12 : -1); S.filter = 'all'; render(); });
  $('#nextM').addEventListener('click', () => { S.ym = shiftYM(S.ym, isYear() ? 12 : 1); S.filter = 'all'; render(); });
  function setView(v, ym) {
    S.view = v === 'year' ? 'year' : 'month';
    if (ym) S.ym = ym;
    S.filter = 'all';
    LS.set(K_VIEW, S.view);
    render();
  }
  $$('.viewseg button').forEach(b => b.addEventListener('click', () => setView(b.dataset.v)));

  const svg = $('#daySvg');
  const idxAt = x => (chart ? Math.floor((x - chart.padL) / chart.band) : -1);
  svg.addEventListener('pointermove', e => {
    const r = svg.getBoundingClientRect();
    showTip(idxAt(e.clientX - r.left));
  });
  svg.addEventListener('pointerleave', hideTip);
  svg.addEventListener('click', e => {
    if (!chart || !chart.year) return;
    const i = idxAt(e.clientX - svg.getBoundingClientRect().left);
    if (i >= 0 && i < 12) setView('month', `${chart.y}-${pad(i + 1)}`);
  });
  svg.addEventListener('blur', hideTip);
  svg.addEventListener('keydown', e => {
    if (!chart) return;
    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
      e.preventDefault();
      const start = tipIdx < 0 ? (e.key === 'ArrowRight' ? -1 : chart.n) : tipIdx;
      showTip(Math.max(0, Math.min(chart.n - 1, start + (e.key === 'ArrowRight' ? 1 : -1))));
    } else if (e.key === 'Escape') hideTip();
    else if (e.key === 'Enter' && chart.year && tipIdx >= 0) setView('month', `${chart.y}-${pad(tipIdx + 1)}`);
  });
  const ro = new ResizeObserver(() => drawChart());
  ro.observe(svg);

  // ---------------- import from statement ----------------
  const PDFJS = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/';
  let pdfLoad = null;
  function loadScript(src) {
    return new Promise((ok, no) => {
      const s = document.createElement('script');
      s.src = src;
      s.onload = ok;
      s.onerror = () => no(new Error('โหลดตัวอ่าน PDF ไม่ได้'));
      document.head.append(s);
    });
  }
  // โหลด pdf.js ตอนต้องใช้เท่านั้น ตัว worker โหลดเป็น <script> เพื่อให้ทำงานบนหน้าเดียวกัน
  function pdfLib() {
    pdfLoad ||= loadScript(PDFJS + 'pdf.min.js')
      .then(() => loadScript(PDFJS + 'pdf.worker.min.js'))
      .then(() => {
        const L = window.pdfjsLib;
        if (!L) throw new Error('โหลดตัวอ่าน PDF ไม่ได้');
        L.GlobalWorkerOptions.workerSrc = PDFJS + 'pdf.worker.min.js';
        return L;
      })
      .catch(e => { pdfLoad = null; throw e; });
    return pdfLoad;
  }

  async function pdfText(buf, password) {
    const L = await pdfLib();
    // isEvalSupported:false ปิดช่องโหว่ที่ PDF อันตรายใช้รันสคริปต์ได้
    const doc = await L.getDocument({ data: new Uint8Array(buf.slice(0)), password: password || undefined, isEvalSupported: false }).promise;
    const lines = [];
    for (let p = 1; p <= doc.numPages; p++) {
      const page = await doc.getPage(p);
      const tc = await page.getTextContent();
      const items = tc.items.filter(it => it.str && it.str.trim()).map(it => ({
        s: it.str, x: it.transform[4], y: it.transform[5], w: it.width, h: Math.abs(it.transform[3]) || it.height || 8,
      }));
      items.sort((a, b) => b.y - a.y || a.x - b.x);
      const rows = [];
      for (const it of items) {
        const row = rows.find(r => Math.abs(r.y - it.y) <= Math.max(2, it.h * 0.45));
        if (row) row.items.push(it); else rows.push({ y: it.y, items: [it] });
      }
      rows.sort((a, b) => b.y - a.y);
      for (const r of rows) {
        r.items.sort((a, b) => a.x - b.x);
        let s = '', end = null;
        for (const it of r.items) {
          if (end != null && it.x - end > Math.max(1.5, it.h * 0.2)) s += ' ';
          s += it.s;
          end = it.x + it.w;
        }
        lines.push(s);
      }
      page.cleanup();
    }
    doc.destroy();
    return lines.join('\n');
  }

  function decodeText(buf) {
    const u = new TextDecoder('utf-8').decode(buf);
    if (!u.includes('\uFFFD')) return u.replace(/^\uFEFF/, '');
    try { return new TextDecoder('windows-874').decode(buf); } catch { return u; }
  }

  function impMsg(text, bad) {
    const el = $('#impMsg');
    el.textContent = text;
    el.classList.toggle('bad', !!bad);
  }

  async function openPdf(password) {
    impMsg('กำลังอ่านไฟล์ PDF…');
    try {
      const text = await pdfText(S.pdf, password);
      $('#pwRow').hidden = true;
      $('#pw').value = '';
      S.pdf = null;
      startReview(text, 'PDF');
    } catch (e) {
      if (e && e.name === 'PasswordException') {
        $('#pwRow').hidden = false;
        impMsg(e.code === 2 ? 'รหัสผ่านไม่ถูกต้อง ลองใหม่อีกครั้ง' : 'ไฟล์นี้มีรหัสผ่าน ใส่รหัสแล้วกดเปิดไฟล์', e.code === 2);
        $('#pw').focus();
      } else {
        impMsg((e && e.message && /โหลด/.test(e.message)) ? 'โหลดตัวอ่าน PDF ไม่ได้ ตรวจอินเทอร์เน็ตแล้วลองใหม่ หรือคัดลอกข้อความมาวางแทน' : 'อ่านไฟล์ PDF นี้ไม่ได้ ลองคัดลอกข้อความในไฟล์มาวางแทน', true);
      }
    }
  }

  async function handleFile(f) {
    if (!f) return;
    $('#pwRow').hidden = true;
    if (f.size > 20 * 1024 * 1024) { impMsg('ไฟล์ใหญ่เกิน 20 MB', true); return; }
    const buf = await f.arrayBuffer();
    const head = new Uint8Array(buf.slice(0, 5));
    const isPdf = String.fromCharCode(...head) === '%PDF-';
    if (isPdf) { S.pdf = buf; openPdf(); return; }
    startReview(decodeText(buf), 'ไฟล์');
  }

  function startReview(text, from) {
    const rows = P.parse(text, { cats: S.cats });
    if (!rows.length) {
      impMsg(`ไม่พบรายการใน${from}นี้ ถ้าเป็น PDF ที่เป็นรูปสแกน ระบบอ่านไม่ได้ ลองคัดลอกข้อความมาวางแทน`, true);
      $('#review').hidden = true;
      return;
    }
    const refs = new Set([...S.tx.values()].map(t => t.ref).filter(Boolean));
    S.review = rows.map((r, i) => ({ ...r, i, dup: refs.has(r.ref), on: !refs.has(r.ref), manual: false }));
    impMsg(`พบ ${rows.length} รายการ เลื่อนลงไปตรวจได้เลย`);
    renderReview();
    $('#review').hidden = false;
    $('#review').scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  function catOptions(sel) {
    const grp = (type, label) => `<optgroup label="${label}">${S.cats.filter(c => c.type === type).map(c =>
      `<option value="${esc(c.id)}"${c.id === sel ? ' selected' : ''}>${esc(c.name)}</option>`).join('')}</optgroup>`;
    return grp('out', 'รายจ่าย') + grp('in', 'รายรับ');
  }

  function renderReview() {
    const R = S.review || [];
    const on = R.filter(r => r.on);
    const dups = R.filter(r => r.dup).length;
    const sumIn = on.filter(r => r.type === 'in').reduce((a, r) => a + r.amount, 0);
    const sumOut = on.filter(r => r.type === 'out').reduce((a, r) => a + r.amount, 0);
    $('#revSum').textContent = `พบ ${R.length} รายการ${dups ? ` · เคยนำเข้าแล้ว ${dups}` : ''} · เลือก ${on.length} · เข้า +${baht(sumIn)} ออก −${baht(sumOut)}`;
    $('#revGo').textContent = `นำเข้า ${on.length} รายการ`;
    $('#revGo').disabled = !on.length;
    $('#revList').innerHTML = R.map(r => {
      const tags = [];
      if (r.dup) tags.push('<span class="tag">เคยนำเข้าแล้ว</span>');
      if (r.how === 'guess') tags.push('<span class="tag">เดาว่าเป็นรายจ่าย</span>');
      const when = F_FULL.format(parseISO(r.date)) + (r.time ? ' · ' + r.time : '');
      return `<div class="rv${r.on ? '' : ' off'}" data-i="${r.i}">
        <input type="checkbox" ${r.on ? 'checked' : ''} aria-label="เลือกรายการ ${esc(r.desc || when)}">
        <div class="rvm"><b>${esc(r.desc || 'ไม่มีคำอธิบาย')}</b><small>${esc(when)}${tags.join('')}</small></div>
        <span class="am ${r.type}">${esc(signed(r.amount, r.type))}</span>
        <select aria-label="หมวดของรายการนี้">${catOptions(r.cat)}</select>
      </div>`;
    }).join('');
  }

  $('#revList').addEventListener('change', e => {
    const row = e.target.closest('.rv');
    if (!row || !S.review) return;
    const r = S.review[Number(row.dataset.i)];
    if (e.target.type === 'checkbox') { r.on = e.target.checked; renderReview(); return; }
    if (e.target.tagName === 'SELECT') {
      const c = catById(e.target.value);
      r.cat = c.id; r.type = c.type; r.manual = true;
      let n = 0;
      if (r.key && r.key.length >= 3) {
        for (const o of S.review) {
          if (o !== r && !o.manual && o.key === r.key && o.type === c.type && o.cat !== c.id) { o.cat = c.id; n++; }
        }
      }
      renderReview();
      if (n) toast(`เปลี่ยนรายการที่เหมือนกันอีก ${n} รายการด้วย`);
      const again = $(`.rv[data-i="${r.i}"] select`);
      if (again) again.focus();
    }
  });
  $('#revAll').addEventListener('click', () => {
    if (!S.review) return;
    const all = S.review.every(r => r.on);
    S.review.forEach(r => { r.on = !all; });
    renderReview();
  });
  $('#revCancel').addEventListener('click', () => { S.review = null; $('#review').hidden = true; impMsg(''); });
  $('#revGo').addEventListener('click', async () => {
    const sel = (S.review || []).filter(r => r.on);
    if (!sel.length) return;
    const now = Date.now();
    const list = sel.map((r, i) => ({
      id: newId() + i.toString(36), date: r.date, time: r.time, type: r.type, cat: r.cat, amount: r.amount,
      note: r.desc.slice(0, 200), src: 'import', ts: now + i, ref: r.ref,
    }));
    S.review = null;
    $('#review').hidden = true;
    const latest = list.map(t => t.date).sort().pop();
    S.ym = latest.slice(0, 7);
    S.filter = 'all';
    impMsg(`กำลังบันทึก ${list.length} รายการ…`);
    const failed = await putTx(list, (d, n) => impMsg(`กำลังบันทึก ${d}/${n} รายการ…`));
    impMsg(failed ? `นำเข้าได้ ${list.length - failed} จาก ${list.length} รายการ` : `นำเข้า ${list.length} รายการแล้ว`, !!failed);
    $('.cols').scrollIntoView({ behavior: 'smooth', block: 'start' });
  });

  $('#file').addEventListener('change', e => { handleFile(e.target.files[0]); e.target.value = ''; });
  const drop = $('#drop');
  drop.addEventListener('dragover', e => { e.preventDefault(); drop.classList.add('over'); });
  drop.addEventListener('dragleave', () => drop.classList.remove('over'));
  drop.addEventListener('drop', e => { e.preventDefault(); drop.classList.remove('over'); handleFile(e.dataTransfer.files[0]); });
  $('#pwGo').addEventListener('click', () => { if (S.pdf) openPdf($('#pw').value); });
  $('#pw').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); $('#pwGo').click(); } });
  $('#parseBtn').addEventListener('click', () => {
    const t = $('#paste').value;
    if (!t.trim()) { impMsg('วางข้อความก่อนแล้วกดอ่าน', true); return; }
    startReview(t, 'ข้อความ');
  });
  $('#sampleBtn').addEventListener('click', () => {
    const now = new Date();
    const yy = String((now.getFullYear() + 543) % 100).padStart(2, '0');
    const mm = pad(now.getMonth() + 1);
    const d = k => pad(Math.max(1, now.getDate() - k));
    $('#paste').value = [
      '# ข้อความตัวอย่าง ไม่ใช่ข้อมูลจริง',
      'วันที่ เวลา รายการ ถอนเงิน/ฝากเงิน ยอดคงเหลือ ช่องทาง รายละเอียด',
      `${d(6)}-${mm}-${yy} ยอดยกมา 1,250.00`,
      `${d(6)}-${mm}-${yy} 08:12 ชำระเงิน 45.00 1,205.00 K PLUS ร้านข้าวมันไก่`,
      `${d(5)}-${mm}-${yy} 19:40 ชำระเงิน 100.00 1,105.00 K PLUS GARENA ONLINE`,
      `${d(4)}-${mm}-${yy} 12:05 รับโอนเงิน 1,500.00 2,605.00 K PLUS ค่าจ้างร้านกาแฟ`,
      `${d(3)}-${mm}-${yy} 21:30 ชำระเงิน 259.00 2,346.00 K PLUS SHOPEE`,
      `${d(2)}-${mm}-${yy} 07:55 ชำระเงิน 32.00 2,314.00 K PLUS 7-ELEVEN`,
      `${d(1)}-${mm}-${yy} 13:20 โอนเงิน 80.00 2,234.00 K PLUS โอนไปเพื่อน`,
    ].join('\n');
    impMsg('ใส่ข้อความตัวอย่างแล้ว ลองกด "อ่านข้อความ" ดู');
  });

  // ---------------- export / backup ----------------
  async function download(filename, text, mime) {
    if (S.mode !== 'local' && window.claude && window.claude.use) {
      try {
        const dl = await window.claude.use('downloads');
        if (dl) { await dl.save({ filename, data: new Blob([text], { type: mime }) }); return; }
      } catch (e) {
        const code = e && e.code;
        if (code === 'declined') return;
        if (code === 'rate_limited') { toast('มีหน้าต่างบันทึกไฟล์เปิดอยู่ รอสักครู่แล้วลองใหม่'); return; }
        if (code === 'host_unavailable') { toast('แอปนี้บันทึกไฟล์ไม่ได้ ลองเปิดหน้านี้ในเบราว์เซอร์หรือคอมพิวเตอร์'); return; }
      }
    }
    const url = URL.createObjectURL(new Blob([text], { type: mime }));
    const a = document.createElement('a');
    a.href = url; a.download = filename;
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  }
  const realTx = () => [...S.tx.values()].sort((a, b) => sortTx(b, a));
  $('#expCsv').addEventListener('click', () => {
    const list = realTx();
    if (!list.length) { toast('ยังไม่มีรายการให้ดาวน์โหลด'); return; }
    const q = v => { const s = String(v ?? ''); return /[",\n\r]/.test(s) || /^[=+\-@]/.test(s) ? '"' + s.replace(/"/g, '""').replace(/^([=+\-@])/, "'$1") + '"' : s; };
    const lines = [['วันที่', 'เวลา', 'ประเภท', 'หมวด', 'จำนวนเงิน', 'โน้ต', 'ที่มา'].join(',')];
    for (const t of list) lines.push([t.date, t.time, t.type === 'in' ? 'รายรับ' : 'รายจ่าย', catById(t.cat).name, (t.type === 'in' ? '' : '-') + t.amount.toFixed(2), t.note, t.src === 'import' ? 'Statement' : 'จดเอง'].map(q).join(','));
    download(`ledger-${todayISO()}.csv`, '\uFEFF' + lines.join('\r\n'), 'text/csv;charset=utf-8');
  });
  $('#expJson').addEventListener('click', () => {
    const list = realTx();
    if (!list.length) { toast('ยังไม่มีรายการให้สำรอง'); return; }
    download(`ledger-backup-${todayISO()}.json`, JSON.stringify({ app: 'twwn-ledger', version: 1, saved: new Date().toISOString(), cats: S.cats, tx: list }, null, 1), 'application/json');
  });
  $('#restore').addEventListener('change', async e => {
    const f = e.target.files[0];
    e.target.value = '';
    if (!f) return;
    try {
      const data = JSON.parse(decodeText(await f.arrayBuffer()));
      const list = (Array.isArray(data.tx) ? data.tx : []).map(clean).filter(Boolean).filter(t => !S.tx.has(t.id));
      if (Array.isArray(data.cats) && S.catsLoaded) {
        const merged = mergeCats([...S.cats, ...data.cats.filter(c => c && !S.cats.find(x => x.id === c.id))]);
        if (merged.length !== S.cats.length) { S.cats = merged; persistCats(); }
      }
      if (!list.length) { toast('ไม่มีรายการใหม่ในไฟล์นี้'); return; }
      const failed = await putTx(list);
      toast(`กู้คืน ${list.length - failed} รายการแล้ว`);
    } catch { toast('ไฟล์นี้ไม่ใช่ไฟล์สำรองของเว็บนี้'); }
  });

  // ---------------- settings dialog ----------------
  let draft = [];
  function renderCatEdit() {
    $('#catEdit').innerHTML = draft.map((c, i) => `<div class="ce" data-i="${i}">
      <div class="inline">
        <span class="dot" style="--c:${catColor(c)}"></span>
        <input data-k="name" value="${esc(c.name)}" maxlength="30" aria-label="ชื่อหมวด">
        <span class="typ">${c.type === 'in' ? 'รายรับ' : 'รายจ่าย'}</span>
        ${P.DEFAULT_CATS.find(d => d.id === c.id) ? '' : '<button type="button" class="ghost" data-del>ลบหมวด</button>'}
      </div>
      <textarea data-k="kw" aria-label="คำสำคัญของหมวด ${esc(c.name)}" placeholder="ไม่มีคำสำคัญ">${esc(c.kw.join(', '))}</textarea>
    </div>`).join('');
  }
  function readDraft() {
    for (const el of $$('.ce', $('#catEdit'))) {
      const c = draft[Number(el.dataset.i)];
      c.name = $('[data-k=name]', el).value.trim().slice(0, 30);
      c.kw = $('[data-k=kw]', el).value.split(/[,\n]/).map(s => s.trim()).filter(Boolean).slice(0, 80);
    }
  }
  $('#btnSettings').addEventListener('click', () => {
    draft = S.cats.map(c => ({ ...c, kw: [...c.kw] }));
    renderCatEdit();
    $('#setErr').textContent = S.catsLoaded ? '' : 'กำลังโหลดหมวด รอสักครู่ก่อนบันทึก';
    $('#settings').showModal();
  });
  $('#settings').addEventListener('click', e => {
    if (e.target.closest('[data-close]') || e.target === $('#settings')) { $('#settings').close(); return; }
    const del = e.target.closest('[data-del]');
    if (del) {
      readDraft();
      const i = Number(del.closest('.ce').dataset.i);
      const c = draft[i];
      if ([...S.tx.values()].some(t => t.cat === c.id)) { $('#setErr').textContent = `ยังมีรายการในหมวด "${c.name}" แก้หมวดของรายการเหล่านั้นก่อนแล้วค่อยลบ`; return; }
      draft.splice(i, 1);
      renderCatEdit();
    }
  });
  $('#ncAdd').addEventListener('click', () => {
    readDraft();
    const name = $('#ncName').value.trim().slice(0, 30);
    if (!name) { $('#setErr').textContent = 'ตั้งชื่อหมวดก่อน'; $('#ncName').focus(); return; }
    if (draft.some(c => c.name === name)) { $('#setErr').textContent = 'มีหมวดชื่อนี้แล้ว'; return; }
    const used = new Set(draft.map(c => c.slot));
    const slot = [5, 6, 7, 8].find(s => !used.has(s)) || 0;
    draft.push({ id: 'c-' + newId(), name, type: $('#ncType').value === 'in' ? 'in' : 'out', slot, kw: [] });
    $('#ncName').value = '';
    $('#setErr').textContent = '';
    renderCatEdit();
  });
  $('#catSave').addEventListener('click', () => {
    if (!S.catsLoaded || S.mode === 'connecting') { $('#setErr').textContent = 'กำลังโหลดหมวด รอสักครู่ก่อนบันทึก'; return; }
    readDraft();
    if (draft.some(c => !c.name)) { $('#setErr').textContent = 'ทุกหมวดต้องมีชื่อ'; return; }
    S.cats = mergeCats(draft);
    persistCats();
    $('#settings').close();
    render();
    toast('บันทึกหมวดแล้ว');
  });
  $('#wipe').addEventListener('click', async () => {
    const n = S.tx.size;
    if (!n) { $('#setErr').textContent = 'ยังไม่มีรายการให้ลบ'; return; }
    $('#settings').close();
    if (!(await ask(`ลบรายการทั้งหมด ${n} รายการ? ควรสำรองเป็นไฟล์ไว้ก่อน ลบแล้วกู้คืนไม่ได้`, `ลบ ${n} รายการ`))) return;
    await delTx([...S.tx.keys()]);
    toast('ลบข้อมูลทั้งหมดแล้ว');
  });

  // ---------------- start ----------------
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && S.editId && !$('#settings').open) resetForm(); });
  if (S.mode === 'local') loadLocal();
  render();
  if (S.mode === 'connecting') connect();
}
