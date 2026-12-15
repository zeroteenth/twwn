// รันด้วย: node --test
const test = require('node:test');
const assert = require('node:assert/strict');
const P = require('../js/statement-parser.js');

const NOW = { nowYear: 2026 };

test('อ่าน statement แบบเรียงเก่าไปใหม่ ใช้ยอดคงเหลือบอกเงินเข้า/ออก', () => {
  const text = [
    'รายการเดินบัญชี หน้า 1/2',
    'วันที่ เวลา รายการ ถอนเงิน/ฝากเงิน ยอดคงเหลือ ช่องทาง รายละเอียด',
    '01-12-69 ยอดยกมา 1,250.00',
    '01-12-69 08:12 ชำระเงิน 45.00 1,205.00 K PLUS',
    'ร้านข้าวมันไก่',
    '02-12-69 19:40 ชำระเงิน 100.00 1,105.00 K PLUS GARENA ONLINE',
    '03-12-69 12:05 รับโอนเงิน 1,500.00 2,605.00 K PLUS จาก X1234 ค่าจ้าง',
    'หน้า 2/2',
    '04-12-69 21:30 โอนเงิน 259.00 2,346.00 K PLUS SHOPEE',
  ].join('\n');
  const rows = P.parse(text, NOW);
  assert.equal(rows.length, 4);
  assert.deepEqual(rows.map(r => [r.date, r.time, r.amount, r.type, r.how, r.cat]), [
    ['2026-12-01', '08:12', 45, 'out', 'balance', 'food'],
    ['2026-12-02', '19:40', 100, 'out', 'balance', 'game'],
    ['2026-12-03', '12:05', 1500, 'in', 'balance', 'work'],
    ['2026-12-04', '21:30', 259, 'out', 'balance', 'shop'],
  ]);
  assert.match(rows[0].desc, /ร้านข้าวมันไก่/, 'บรรทัดรายละเอียดถัดไปต่อท้ายรายการ');
});

test('statement แบบเรียงใหม่ไปเก่า และยอดยกมาอยู่ท้าย', () => {
  const rows = P.parse([
    '07-12-2026 ชำระเงิน 50.00 950.00',
    '06-12-2026 รับโอน 500.00 1,000.00',
    '05-12-2026 ชำระเงิน 100.00 500.00',
    'ยอดยกมา 600.00',
  ].join('\n'), NOW);
  assert.deepEqual(rows.map(r => [r.amount, r.type, r.how]), [[50, 'out', 'balance'], [500, 'in', 'balance'], [100, 'out', 'balance']]);
});

test('รายการเปลี่ยนทิศตามยอดคงเหลือ แม้คำบรรยายจะเดาไม่ได้', () => {
  const rows = P.parse('10/12/2026 XYZ 300.00 1,300.00\n11/12/2026 ABC 200.00 1,100.00', NOW);
  assert.equal(rows[1].type, 'out');
  assert.equal(rows[1].how, 'balance');
  assert.equal(rows[0].how === 'balance' || rows[0].how === 'guess', true);
});

test('CSV ที่พิมพ์เอง: จำนวนเต็ม เครื่องหมาย และคอมมาในเครื่องหมายคำพูด', () => {
  const rows = P.parse('15/12/2026,ข้าวกะเพรา,45\n16/12/2026,เงินเดือน,+12000\n17/12/2026,"Shopee","-1,299.50"', NOW);
  assert.deepEqual(rows.map(r => [r.date, r.amount, r.type, r.cat]), [
    ['2026-12-15', 45, 'out', 'food'],
    ['2026-12-16', 12000, 'in', 'work'],
    ['2026-12-17', 1299.5, 'out', 'shop'],
  ]);
});

test('วันที่หลายรูปแบบ: ชื่อเดือนไทย ปี พ.ศ. 2 และ 4 หลัก ISO และเลขไทย', () => {
  const d = t => P.scanLine(t, 2026).date;
  assert.equal(d('18 ธ.ค. 69 ชานม 35.00'), '2026-12-18');
  assert.equal(d('5 มกราคม 2569 ข้าว 40.00'), '2026-01-05');
  assert.equal(d('2026-03-09 coffee 60.00'), '2026-03-09');
  assert.equal(d('๐๑/๐๒/๒๕๖๙ ข้าว ๔๐.๐๐'), '2026-02-01');
  assert.equal(d('03-12-24 x 1.00'), '2024-12-03');
  assert.equal(P.fixYear('67', 2026), 2024);
  assert.equal(P.fixYear('26', 2026), 2026);
});

test('เวลาไม่ถูกนับเป็นจำนวนเงิน และเลขบัญชีไม่ถูกนับ', () => {
  const L = P.scanLine('01-12-69 08:12 น. โอนเงิน X1234 32.00 2,314.00', 2026);
  assert.equal(L.time, '08:12');
  assert.deepEqual(L.nums.map(n => n.v), [32, 2314]);
});

test('ข้อความจาก PDF ที่วรรณยุกต์เป็นรหัสพิเศษ ยังจัดหมวดได้', () => {
  assert.equal(P.normalize('ชําระเงิน ราน ขาว'), 'ชำระเงิน ร้าน ข้าว');
  assert.equal(P.categorize('ชำระเงิน รานขาวแกง', 'out'), 'food');
  assert.equal(P.categorize('จาก X5678 คาจาง', 'in'), 'work');
});

test('คำภาษาอังกฤษต้องตรงทั้งคำ ไม่จับคำที่ซ่อนอยู่ในคำอื่น', () => {
  assert.equal(P.categorize('payment approved', 'out'), 'other-out', '"rov" ใน approved ไม่ใช่ ROV');
  assert.equal(P.categorize('เติม ROV', 'out'), 'game');
  assert.equal(P.categorize('7-ELEVEN สาขา 123', 'out'), 'shop');
});

test('รหัสอ้างอิงคงที่ทุกครั้งที่อ่าน และรายการซ้ำกันในไฟล์เดียวได้รหัสต่างกัน', () => {
  const t = '05-12-69 07:55 ชำระเงิน 32.00 2,314.00 7-ELEVEN\n05-12-69 07:55 ชำระเงิน 32.00 2,282.00 7-ELEVEN';
  const a = P.parse(t, NOW), b = P.parse(t, NOW);
  assert.deepEqual(a.map(r => r.ref), b.map(r => r.ref));
  assert.notEqual(a[0].ref, a[1].ref);
});

test('ใช้หมวดที่ผู้ใช้ตั้งเองในการจัดหมวด', () => {
  const cats = [...P.DEFAULT_CATS, { id: 'c-bus', name: 'ค่าเดินทาง', type: 'out', slot: 5, kw: ['bts', 'mrt', 'วินมอไซค์'] }];
  const rows = P.parse('01/12/2026 BTS SKYTRAIN -44.00', { ...NOW, cats });
  assert.equal(rows[0].cat, 'c-bus');
});
