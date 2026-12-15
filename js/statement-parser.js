/*
 * อ่านข้อความจาก Statement ธนาคาร (เช่น PDF ที่ขอจากแอป K PLUS หรือไฟล์ CSV)
 * แล้วแปลงเป็นรายการรายรับ/รายจ่าย
 *
 * ใช้ได้ทั้งในเบราว์เซอร์ (window.StatementParser) และใน Node (require) สำหรับเทสต์
 *
 * หลักการ: บรรทัดที่มีวันที่ + จำนวนเงิน = 1 รายการ
 *  - ถ้ามียอดคงเหลือ ใช้การเปลี่ยนแปลงของยอดคงเหลือบอกว่าเงินเข้าหรือออก (แม่นที่สุด)
 *  - ถ้าไม่มี ดูเครื่องหมาย +/- หรือคำในรายการ เช่น "รับโอน" = เงินเข้า, "ชำระ" = เงินออก
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.StatementParser = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // ---------- หมวดเริ่มต้น + คำสำคัญสำหรับจัดหมวดอัตโนมัติ ----------
  const DEFAULT_CATS = [
    {
      id: 'game', name: 'เติมเกม', type: 'out', slot: 1,
      kw: ['เติมเกม', 'garena', 'การีนา', 'rov', 'free fire', 'freefire', 'steam', 'playstation', 'psn',
        'nintendo', 'xbox', 'razer', 'codashop', 'seagm', 'unipin', 'termgame', 'roblox', 'genshin',
        'hoyoverse', 'valorant', 'riot games', 'pubg', 'mobile legends', 'epic games', 'google play'],
    },
    {
      id: 'food', name: 'ซื้อข้าว', type: 'out', slot: 2,
      kw: ['ข้าว', 'อาหาร', 'ก๋วยเตี๋ยว', 'ส้มตำ', 'หมูกระทะ', 'ชาบู', 'กาแฟ', 'ชานม', 'คาเฟ่', 'โรงอาหาร',
        'canteen', 'grabfood', 'grab food', 'lineman', 'line man', 'foodpanda', 'robinhood', 'shopeefood',
        'kfc', 'mcdonald', 'burger king', 'pizza', 'starbucks', 'amazon cafe', 'cafe', 'coffee', 'bakery'],
    },
    {
      id: 'work', name: 'ทำงาน', type: 'in', slot: 3,
      kw: ['เงินเดือน', 'salary', 'payroll', 'ค่าจ้าง', 'ค่าแรง', 'ค่าคอม', 'commission', 'โอที', 'ค่าล่วงเวลา',
        'โบนัส', 'bonus', 'freelance', 'ฟรีแลนซ์'],
    },
    {
      id: 'shop', name: 'ซื้อของ', type: 'out', slot: 4,
      kw: ['shopee', 'lazada', 'tiktok shop', '7-eleven', '7-11', '7 eleven', 'เซเว่น', 'lotus', 'โลตัส',
        'big c', 'bigc', 'บิ๊กซี', 'makro', 'แม็คโคร', 'tops', 'central', 'เซ็นทรัล', 'family mart',
        'familymart', 'แฟมิลี่มาร์ท', 'watsons', 'boots', 'uniqlo', 'ikea', 'homepro', 'มินิมาร์ท'],
    },
    { id: 'other-out', name: 'รายจ่ายอื่น', type: 'out', slot: 0, kw: [] },
    { id: 'other-in', name: 'รายรับอื่น', type: 'in', slot: 0, kw: [] },
  ];

  // ---------- คำบอกทิศทางเงิน ----------
  // ตรวจคำ "เงินเข้า" ก่อน เพราะ "รับโอนเงิน" มีคำว่า "โอนเงิน" อยู่ข้างใน
  const IN_TH = ['รับโอน', 'รับเงิน', 'เงินเข้า', 'ฝากเงิน', 'ฝากเช็ค', 'ดอกเบี้ย', 'คืนเงิน', 'เงินคืน'];
  const OUT_TH = ['โอนเงิน', 'โอนไป', 'ชำระ', 'จ่าย', 'ถอน', 'หักบัญชี', 'ซื้อ', 'เติมเงิน', 'ค่าธรรมเนียม'];
  const IN_EN = /\b(deposit|transfer in|received?|refund|interest|cr)\b/i;
  const OUT_EN = /\b(withdraw(al)?|payment|transfer (to|out)|debit|purchase|bill|fee|dr)\b/i;

  // คำทั่วไปที่ไม่ได้บอกว่าเป็นร้าน/คนไหน ใช้ตัดออกตอนจับกลุ่มรายการที่เหมือนกัน
  const GENERIC = ['รับโอนเงิน', 'โอนเงิน', 'ชำระเงิน', 'ถอนเงินสด', 'ถอนเงิน', 'ฝากเงินสด', 'ฝากเงิน', 'ผ่าน',
    'k plus', 'kplus', 'k+', 'qr', 'promptpay', 'พร้อมเพย์', 'จาก', 'ไป', 'เพื่อ', 'บัญชี', 'atm', 'mobile',
    'internet', 'banking', 'transfer', 'payment', 'deposit', 'withdrawal'];

  const OPENING = /ยอดยกมา|ยอดคงเหลือยกมา|beginning balance|opening balance|brought forward/i;
  const SKIP = /ยอดยกไป|carried forward|^\s*(ยอดรวม|รวม|total)/i;
  const HEADER = /หน้า\s*\d|page\s*\d|เลขที่บัญชี|ชื่อบัญชี|account\s*(no|number|name)|statement|รายการเดินบัญชี|วันที่.*รายการ|date.*(desc|detail|transaction)/i;

  // ---------- เดือนภาษาไทย/อังกฤษ ----------
  const MONTHS = [
    ['มกราคม', 'ม.ค.', 'jan'], ['กุมภาพันธ์', 'ก.พ.', 'feb'], ['มีนาคม', 'มี.ค.', 'mar'],
    ['เมษายน', 'เม.ย.', 'apr'], ['พฤษภาคม', 'พ.ค.', 'may'], ['มิถุนายน', 'มิ.ย.', 'jun'],
    ['กรกฎาคม', 'ก.ค.', 'jul'], ['สิงหาคม', 'ส.ค.', 'aug'], ['กันยายน', 'ก.ย.', 'sep'],
    ['ตุลาคม', 'ต.ค.', 'oct'], ['พฤศจิกายน', 'พ.ย.', 'nov'], ['ธันวาคม', 'ธ.ค.', 'dec'],
  ];
  const reEsc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const abbrPattern = a => a.split('.').filter(Boolean).map(reEsc).join('\\.?\\s?') + '\\.?';
  const MONTH_RES = MONTHS.map(([full, abbr, en]) =>
    new RegExp('^(?:' + reEsc(full) + '|' + abbrPattern(abbr) + '|' + en + '[a-z]*\\.?)$', 'i'));
  const MONTH_ALT = MONTHS.flatMap(([full, abbr, en]) => [reEsc(full), abbrPattern(abbr), en + '[a-z]*\\.?'])
    .sort((a, b) => b.length - a.length).join('|');

  const RE_NUM_DATE = /(?<![\d/.-])(\d{1,2})([/.-])(\d{1,2})\2(\d{4}|\d{2})(?!\d)/g;
  const RE_ISO_DATE = /(?<!\d)(\d{4})-(\d{1,2})-(\d{1,2})(?!\d)/g;
  const RE_NAME_DATE = new RegExp('(?<!\\d)(\\d{1,2})\\s*(' + MONTH_ALT + ')\\s*(\\d{4}|\\d{2})(?!\\d)', 'gi');
  const RE_TIME = /(?<![\d:])([01]?\d|2[0-3]):([0-5]\d)(?::[0-5]\d)?(?![\d:])/g;
  const RE_AMOUNT = /(?<![\d.])(?<!\d,)([+-]?)(\d{1,3}(?:,\d{3})+|\d+)\.(\d{2})(?!\d)(-(?!\d))?/g;
  const RE_INT = /(?<![\d.:/-])(?<!\d,)([+-]?)(\d{1,3}(?:,\d{3})+|\d{1,9})(?![\d.,:/])/g;

  const pad = n => String(n).padStart(2, '0');

  // ฟอนต์ไทยบางตัวใน PDF เก็บสระ/วรรณยุกต์เป็นรหัสพิเศษ (U+F700–U+F71A) แปลงกลับเป็นตัวอักษรปกติ
  const PUA = [0x0E10, 0x0E34, 0x0E35, 0x0E36, 0x0E37, 0x0E48, 0x0E49, 0x0E4A, 0x0E4B, 0x0E4C, 0x0E48, 0x0E49,
    0x0E4A, 0x0E4B, 0x0E4C, 0x0E0D, 0x0E31, 0x0E4D, 0x0E47, 0x0E48, 0x0E49, 0x0E4A, 0x0E4B, 0x0E4C, 0x0E38, 0x0E39, 0x0E3A];

  function normalize(s) {
    return String(s)
      .replace(/[\uF700-\uF71A]/g, c => String.fromCharCode(PUA[c.charCodeAt(0) - 0xF700]))
      .replace(/[\uE000-\uF8FF\u200b-\u200d\uFEFF]/g, '')
      .replace(/\u0E4D\u0E32/g, '\u0E33')
      .replace(/[๐-๙]/g, d => String('๐๑๒๓๔๕๖๗๘๙'.indexOf(d)))
      .replace(/[\u00a0\u2007\u202f]/g, ' ')
      .replace(/[\u2212\u2013]/g, '-');
  }

  // ตัดสระบน/ล่างและวรรณยุกต์ออก ใช้จับคำเมื่อข้อความจาก PDF มีวรรณยุกต์หล่นหาย
  const skeleton = s => s.replace(/[\u0E31\u0E34-\u0E3A\u0E47-\u0E4E]/g, '');

  // ปีอาจเป็น พ.ศ. หรือ ค.ศ. และอาจมี 2 หลัก: เลือกค่าที่ใกล้ปีปัจจุบันที่สุด
  function fixYear(y, nowYear) {
    y = Number(y);
    if (y >= 2400) return y - 543;
    if (y >= 1900) return y;
    const ce = 2000 + y, be = 1957 + y;
    return Math.abs(ce - nowYear) <= Math.abs(be - nowYear) ? ce : be;
  }

  function toISO(y, m, d) {
    if (m > 12 && d <= 12) [m, d] = [d, m];
    const dt = new Date(y, m - 1, d);
    if (dt.getFullYear() !== y || dt.getMonth() !== m - 1 || dt.getDate() !== d) return null;
    return `${y}-${pad(m)}-${pad(d)}`;
  }

  const blank = (s, i, len) => s.slice(0, i) + ' '.repeat(len) + s.slice(i + len);

  function scanLine(line, nowYear) {
    let s = normalize(line);
    const dates = [];
    for (const m of s.matchAll(RE_ISO_DATE)) {
      const d = toISO(+m[1], +m[2], +m[3]);
      if (d) dates.push({ i: m.index, len: m[0].length, d });
    }
    for (const m of s.matchAll(RE_NUM_DATE)) {
      const d = toISO(fixYear(m[4], nowYear), +m[3], +m[1]);
      if (d) dates.push({ i: m.index, len: m[0].length, d });
    }
    for (const m of s.matchAll(RE_NAME_DATE)) {
      const mi = MONTH_RES.findIndex(r => r.test(m[2].trim()));
      const d = mi >= 0 ? toISO(fixYear(m[3], nowYear), mi + 1, +m[1]) : null;
      if (d) dates.push({ i: m.index, len: m[0].length, d });
    }
    dates.sort((a, b) => a.i - b.i);
    let end = -1;
    const kept = [];
    for (const d of dates) {
      if (d.i < end) continue;
      kept.push(d);
      end = d.i + d.len;
      s = blank(s, d.i, d.len);
    }

    let time = '';
    for (const m of s.matchAll(RE_TIME)) {
      if (!time) time = `${pad(m[1])}:${m[2]}`;
      s = blank(s, m.index, m[0].length);
    }

    const nums = [];
    for (const m of s.matchAll(RE_AMOUNT)) {
      const v = parseFloat(m[2].replace(/,/g, '') + '.' + m[3]);
      const sign = m[1] === '-' || m[4] ? -1 : m[1] === '+' ? 1 : 0;
      nums.push({ v, sign });
      s = blank(s, m.index, m[0].length);
    }
    // ไฟล์ CSV ที่พิมพ์เองอาจไม่มีทศนิยม: ใช้ตัวเลขจำนวนเต็มเมื่อบรรทัดมีวันที่แต่ไม่มีจำนวนเงินแบบทศนิยม
    if (kept.length && !nums.length) {
      for (const m of s.matchAll(RE_INT)) {
        const v = parseFloat(m[2].replace(/,/g, ''));
        if (!(v > 0)) continue;
        nums.push({ v, sign: m[1] === '-' ? -1 : m[1] === '+' ? 1 : 0 });
        s = blank(s, m.index, m[0].length);
      }
    }

    const desc = s
      .replace(/[|;\t"]+/g, ' ')
      .replace(/(^|\s),+|,+(\s|$)/g, ' ')
      .replace(/(^|\s)(บาท|฿|THB|น\.|\/)(?=\s|$)/gi, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    return { date: kept[0] ? kept[0].d : null, time, nums, desc };
  }

  function guessDirection(text) {
    const low = text.toLowerCase();
    if (IN_TH.some(w => low.includes(w)) || IN_EN.test(low)) return 'in';
    if (OUT_TH.some(w => low.includes(w)) || OUT_EN.test(low)) return 'out';
    return null;
  }

  // ใช้จับกลุ่ม "รายการเดียวกัน" (เช่น ร้านเดียวกัน) ตอนผู้ใช้เปลี่ยนหมวดในหน้าตรวจ
  function groupKey(text) {
    let s = ' ' + normalize(text).toLowerCase().replace(/[\d.,:/#*()[\]-]+/g, ' ') + ' ';
    for (const g of GENERIC) s = s.split(g).join(' ');
    return s.replace(/\s+/g, ' ').trim();
  }

  function hash(str) {
    let h = 5381;
    for (let i = 0; i < str.length; i++) h = ((h << 5) + h + str.charCodeAt(i)) | 0;
    return (h >>> 0).toString(36);
  }

  const isAsciiWord = k => /^[a-z0-9 .&'+-]+$/.test(k);
  function kwMatch(text, bare, k) {
    k = normalize(k).trim().toLowerCase();
    if (!k) return false;
    if (!isAsciiWord(k)) {
      if (text.includes(k)) return true;
      const kb = skeleton(k);
      return kb.length >= 2 && bare.includes(kb);
    }
    const re = new RegExp('(^|[^a-z0-9])' + reEsc(k) + '($|[^a-z0-9])');
    return re.test(text);
  }

  function categorize(text, type, cats) {
    const s = normalize(text).toLowerCase();
    const bare = skeleton(s);
    for (const c of cats || DEFAULT_CATS) {
      if (c.type !== type) continue;
      if ((c.kw || []).some(k => kwMatch(s, bare, k))) return c.id;
    }
    return type === 'in' ? 'other-in' : 'other-out';
  }

  function parse(text, opts) {
    opts = opts || {};
    const nowYear = opts.nowYear || new Date().getFullYear();
    const rows = [];
    let opening = null;
    let last = null;

    for (const raw of String(text).split(/\r?\n/)) {
      const line = raw.trim();
      if (!line) continue;
      const L = scanLine(line, nowYear);
      if (OPENING.test(line)) {
        if (L.nums.length) opening = { bal: L.nums[L.nums.length - 1].v, at: rows.length };
        last = null;
        continue;
      }
      if (SKIP.test(line)) { last = null; continue; }
      if (L.date && L.nums.length) {
        const body = L.nums.length > 1 ? L.nums.slice(0, -1) : L.nums;
        const pick = body.find(n => n.v !== 0) || body[0];
        if (!(pick.v > 0)) { last = null; continue; }
        last = {
          date: L.date, time: L.time, amount: pick.v, sign: pick.sign,
          balance: L.nums.length > 1 ? L.nums[L.nums.length - 1].v : null,
          desc: L.desc, detail: '', raw: line,
        };
        rows.push(last);
        continue;
      }
      if (last && !L.nums.length && L.desc && !HEADER.test(line) && last.detail.length < 160) {
        last.detail = (last.detail + ' ' + L.desc).trim();
      }
    }

    // ดูยอดคงเหลือ: ลองทั้งแบบเรียงเก่า→ใหม่ และใหม่→เก่า แล้วเลือกแบบที่เข้ากันได้มากกว่า
    const near = (a, b) => Math.abs(a - b) < 0.005;
    const asc = [], desc = [];
    let vAsc = 0, vDesc = 0;
    rows.forEach((r, i) => {
      if (r.balance == null) return;
      const prev = i > 0 ? rows[i - 1].balance : (opening && opening.at === 0 ? opening.bal : null);
      if (prev != null) {
        const d = r.balance - prev;
        if (near(d, r.amount)) { asc[i] = 'in'; vAsc++; } else if (near(d, -r.amount)) { asc[i] = 'out'; vAsc++; }
      }
      const older = i < rows.length - 1 ? rows[i + 1].balance : (opening && opening.at === rows.length ? opening.bal : null);
      if (older != null) {
        const d = r.balance - older;
        if (near(d, r.amount)) { desc[i] = 'in'; vDesc++; } else if (near(d, -r.amount)) { desc[i] = 'out'; vDesc++; }
      }
    });
    const chain = vDesc > vAsc ? desc : asc;

    const seen = new Map();
    const cats = opts.cats || DEFAULT_CATS;
    return rows.map((r, i) => {
      const text = (r.desc + ' ' + r.detail).trim();
      let type, how;
      if (r.sign) { type = r.sign < 0 ? 'out' : 'in'; how = 'sign'; }
      else if (chain[i]) { type = chain[i]; how = 'balance'; }
      else {
        const g = guessDirection(text);
        if (g) { type = g; how = 'keyword'; } else { type = 'out'; how = 'guess'; }
      }
      const base = [r.date, r.time, r.amount.toFixed(2), type, text.toLowerCase().replace(/\s+/g, ' ')].join('|');
      const n = (seen.get(base) || 0) + 1;
      seen.set(base, n);
      return {
        date: r.date, time: r.time, amount: Math.round(r.amount * 100) / 100, type, how,
        desc: text, balance: r.balance,
        ref: 'st-' + hash(base) + (n > 1 ? '-' + n : ''),
        key: groupKey(text),
        cat: categorize(text, type, cats),
      };
    });
  }

  return { parse, categorize, groupKey, scanLine, fixYear, normalize, skeleton, DEFAULT_CATS };
});
