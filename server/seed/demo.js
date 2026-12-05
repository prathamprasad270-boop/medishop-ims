// DEMO DATA ONLY. Runs only when DATA_MODE=demo, into the separate demo database.
// All names, brands, suppliers, GSTINs and people below are fictional.
import bcrypt from 'bcryptjs';
import { db } from '../db/index.js';
import { saveSetting } from '../lib/settings.js';
import { computeBill, moveStock } from '../lib/stock.js';
import { nextCounter, financialYear, todayStr, round2 } from '../lib/core.js';
import { config } from '../config.js';

export const DEMO_USERS = [
  { name: 'Asha Kulkarni', email: 'admin@demo.pharmacy', password: 'Admin@123', role: 'admin' },
  { name: 'Rohan Mehta', email: 'pharmacist@demo.pharmacy', password: 'Pharma@123', role: 'pharmacist' },
  { name: 'Neha Patil', email: 'staff@demo.pharmacy', password: 'Staff@123', role: 'staff' },
];

// Deterministic pseudo-random generator so every demo database looks the same.
let seed = 20261205;
const rnd = () => { seed = (seed * 1664525 + 1013904223) % 4294967296; return seed / 4294967296; };
const pick = (arr) => arr[Math.floor(rnd() * arr.length)];
const between = (a, b) => a + Math.floor(rnd() * (b - a + 1));

function addDays(dateStr, n) {
  const d = new Date(`${dateStr}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

const SUPPLIERS = [
  ['Shree Ganesh Pharma Distributors', 'Mahesh Joshi', '+91 98220 11223', 'orders@shreeganesh-demo.in', 'Shop 4, Market Yard, Pune 411037', '27AAKFS1234A1Z5', 'MH-PZ1-20B-11223', 'Analgesics, antibiotics, general tablets'],
  ['Medilink Healthcare Agencies', 'Farah Shaikh', '+91 99700 44556', 'sales@medilink-demo.in', '12 Laxmi Road, Pune 411030', '27AABCM5678B1Z2', 'MH-PZ1-20B-44556', 'Cardiac and diabetic range'],
  ['Arogya Surgicals & Pharma', 'Vikram Rao', '+91 90110 77889', 'vikram@arogya-demo.in', 'Plot 8, Bhosari MIDC, Pune 411026', '27AAFCA9012C1Z8', 'MH-PZ1-20B-77889', 'First aid, surgical, dermatology'],
  ['Sai Krupa Medical Agencies', 'Pooja Deshmukh', '+91 98900 33221', 'saikrupa.agency@demo.in', '22 Kothrud Depot Rd, Pune 411038', '27AAHFS3456D1Z1', 'MH-PZ1-20B-33221', 'Vitamins, supplements, pediatric syrups'],
  ['Deccan Life Distributors', 'Anil Pawar', '+91 97300 55667', 'deccanlife@demo.in', '5 Hadapsar Industrial Estate, Pune 411013', '27AADCD7890E1Z4', 'MH-PZ1-20B-55667', 'Respiratory, antiallergic, ophthalmic'],
  ['Konkan Pharma Traders', 'Suresh Naik', '+91 94220 99001', 'konkan.traders@demo.in', 'Station Road, Ratnagiri 415612', '27AAGFK2345F1Z7', 'MH-RT1-20B-99001', 'Gastro and general medicines'],
];

// [name, generic, brand, category, manufacturer, form, strength, pack, schedule, hsn, gst, purchase, mrp, minStock, location, supplierIdx, profile]
// profile: normal | low | out | expired | near | new
const MEDS = [
  ['Paracare 500 Tablet', 'Paracetamol', 'Paracare', 'Analgesics & Antipyretics', 'Aarogya Labs', 'Tablet', '500 mg', 'Strip of 15', 'OTC', '30049099', 12, 18.5, 30, 50, 'Rack A1', 0, 'normal'],
  ['Paracare 650 Tablet', 'Paracetamol', 'Paracare', 'Analgesics & Antipyretics', 'Aarogya Labs', 'Tablet', '650 mg', 'Strip of 15', 'OTC', '30049099', 12, 21, 34, 40, 'Rack A1', 0, 'normal'],
  ['Ibunova 400 Tablet', 'Ibuprofen', 'Ibunova', 'Analgesics & Antipyretics', 'Medivista Pharma', 'Tablet', '400 mg', 'Strip of 10', 'OTC', '30049099', 12, 14, 24, 30, 'Rack A1', 0, 'near'],
  ['Dicloshield 50 Tablet', 'Diclofenac Sodium', 'Dicloshield', 'Analgesics & Antipyretics', 'Nirmal Healthcare', 'Tablet', '50 mg', 'Strip of 10', 'H', '30049099', 12, 12, 22, 25, 'Rack A2', 0, 'normal'],
  ['Amoxivon 500 Capsule', 'Amoxicillin', 'Amoxivon', 'Antibiotics', 'Kavach Biotech', 'Capsule', '500 mg', 'Strip of 10', 'H', '30041010', 12, 58, 95, 30, 'Rack B1', 0, 'normal'],
  ['Azikem 500 Tablet', 'Azithromycin', 'Azikem', 'Antibiotics', 'Kavach Biotech', 'Tablet', '500 mg', 'Strip of 3', 'H', '30042019', 12, 62, 110, 25, 'Rack B1', 0, 'low'],
  ['Cefoxa 200 Tablet', 'Cefixime', 'Cefoxa', 'Antibiotics', 'Shubh Remedies', 'Tablet', '200 mg', 'Strip of 10', 'H', '30042019', 12, 82, 140, 20, 'Rack B1', 0, 'normal'],
  ['Cipromed 500 Tablet', 'Ciprofloxacin', 'Cipromed', 'Antibiotics', 'Trinetra Life Sciences', 'Tablet', '500 mg', 'Strip of 10', 'H', '30042019', 12, 38, 68, 20, 'Rack B2', 5, 'expired'],
  ['Doxicure 100 Capsule', 'Doxycycline', 'Doxicure', 'Antibiotics', 'Trinetra Life Sciences', 'Capsule', '100 mg', 'Strip of 10', 'H', '30042019', 12, 30, 52, 15, 'Rack B2', 5, 'normal'],
  ['Glimora M1 Tablet', 'Glimepiride + Metformin', 'Glimora', 'Antidiabetic', 'Medivista Pharma', 'Tablet', '1 mg/500 mg', 'Strip of 15', 'H', '30049099', 12, 72, 120, 30, 'Rack C1', 1, 'normal'],
  ['Metfora 500 SR Tablet', 'Metformin', 'Metfora', 'Antidiabetic', 'Medivista Pharma', 'Tablet', '500 mg', 'Strip of 15', 'H', '30049099', 12, 24, 42, 40, 'Rack C1', 1, 'normal'],
  ['Sitagem 100 Tablet', 'Sitagliptin', 'Sitagem', 'Antidiabetic', 'Shubh Remedies', 'Tablet', '100 mg', 'Strip of 10', 'H', '30049099', 12, 115, 189, 15, 'Rack C1', 1, 'near'],
  ['Insuvia Pen 100 IU', 'Insulin Glargine', 'Insuvia', 'Antidiabetic', 'Kavach Biotech', 'Injection', '100 IU/ml', '3 ml pen', 'H', '30043110', 5, 520, 780, 5, 'Fridge 1', 1, 'low'],
  ['Amlocard 5 Tablet', 'Amlodipine', 'Amlocard', 'Cardiovascular', 'Nirmal Healthcare', 'Tablet', '5 mg', 'Strip of 15', 'H', '30049099', 12, 22, 38, 40, 'Rack C2', 1, 'normal'],
  ['Telmicor 40 Tablet', 'Telmisartan', 'Telmicor', 'Cardiovascular', 'Nirmal Healthcare', 'Tablet', '40 mg', 'Strip of 15', 'H', '30049099', 12, 48, 82, 30, 'Rack C2', 1, 'normal'],
  ['Atorlip 10 Tablet', 'Atorvastatin', 'Atorlip', 'Cardiovascular', 'Aarogya Labs', 'Tablet', '10 mg', 'Strip of 15', 'H', '30049099', 12, 55, 96, 30, 'Rack C2', 1, 'normal'],
  ['Clopidex 75 Tablet', 'Clopidogrel', 'Clopidex', 'Cardiovascular', 'Aarogya Labs', 'Tablet', '75 mg', 'Strip of 10', 'H', '30049099', 12, 44, 78, 20, 'Rack C3', 1, 'out'],
  ['Metoprin 25 Tablet', 'Metoprolol Succinate', 'Metoprin', 'Cardiovascular', 'Trinetra Life Sciences', 'Tablet', '25 mg', 'Strip of 10', 'H', '30049099', 12, 36, 64, 20, 'Rack C3', 1, 'normal'],
  ['Pantorise 40 Tablet', 'Pantoprazole', 'Pantorise', 'Gastrointestinal', 'Shubh Remedies', 'Tablet', '40 mg', 'Strip of 15', 'H', '30049099', 12, 48, 85, 40, 'Rack D1', 5, 'normal'],
  ['Omezo 20 Capsule', 'Omeprazole', 'Omezo', 'Gastrointestinal', 'Shubh Remedies', 'Capsule', '20 mg', 'Strip of 15', 'OTC', '30049099', 12, 30, 52, 30, 'Rack D1', 5, 'normal'],
  ['Ondaset 4 MD Tablet', 'Ondansetron', 'Ondaset', 'Gastrointestinal', 'Medivista Pharma', 'Tablet', '4 mg', 'Strip of 10', 'H', '30049099', 12, 32, 58, 20, 'Rack D1', 5, 'near'],
  ['Digestol Antacid Syrup', 'Aluminium Hydroxide + Magnesium Hydroxide', 'Digestol', 'Gastrointestinal', 'Nirmal Healthcare', 'Syrup', '200 ml', 'Bottle', 'OTC', '30049099', 12, 62, 105, 15, 'Rack D2', 5, 'normal'],
  ['ORS Revive Sachet', 'Oral Rehydration Salts', 'Revive', 'Gastrointestinal', 'Aarogya Labs', 'Powder', '21.8 g', 'Sachet', 'OTC', '30049099', 12, 12, 21, 60, 'Counter', 5, 'normal'],
  ['Cetrizon 10 Tablet', 'Cetirizine', 'Cetrizon', 'Antiallergic', 'Trinetra Life Sciences', 'Tablet', '10 mg', 'Strip of 10', 'OTC', '30049099', 12, 10, 19, 40, 'Rack E1', 4, 'normal'],
  ['Levocet M Tablet', 'Levocetirizine + Montelukast', 'Levocet', 'Antiallergic', 'Trinetra Life Sciences', 'Tablet', '5 mg/10 mg', 'Strip of 10', 'H', '30049099', 12, 68, 118, 25, 'Rack E1', 4, 'normal'],
  ['Fexoril 120 Tablet', 'Fexofenadine', 'Fexoril', 'Antiallergic', 'Medivista Pharma', 'Tablet', '120 mg', 'Strip of 10', 'OTC', '30049099', 12, 72, 125, 20, 'Rack E1', 4, 'expired'],
  ['Salbair Inhaler', 'Salbutamol', 'Salbair', 'Respiratory', 'Kavach Biotech', 'Inhaler', '100 mcg', '200 doses', 'H', '30049099', 12, 95, 160, 10, 'Rack E2', 4, 'normal'],
  ['Coughex DX Syrup', 'Dextromethorphan', 'Coughex', 'Respiratory', 'Nirmal Healthcare', 'Syrup', '100 ml', 'Bottle', 'OTC', '30049099', 12, 58, 98, 20, 'Rack E2', 4, 'near'],
  ['Budecort Respules', 'Budesonide', 'Budecort', 'Respiratory', 'Kavach Biotech', 'Respules', '0.5 mg', 'Pack of 5', 'H', '30049099', 12, 90, 152, 10, 'Rack E2', 4, 'low'],
  ['Vitazen D3 60K Capsule', 'Cholecalciferol', 'Vitazen', 'Vitamins & Supplements', 'Aarogya Labs', 'Capsule', '60000 IU', 'Strip of 4', 'OTC', '30045020', 12, 68, 115, 25, 'Rack F1', 3, 'normal'],
  ['B-Plex Forte Tablet', 'Vitamin B Complex', 'B-Plex', 'Vitamins & Supplements', 'Aarogya Labs', 'Tablet', '-', 'Strip of 15', 'OTC', '30045020', 12, 22, 38, 30, 'Rack F1', 3, 'normal'],
  ['Calcinova 500 Tablet', 'Calcium Carbonate + Vitamin D3', 'Calcinova', 'Vitamins & Supplements', 'Shubh Remedies', 'Tablet', '500 mg', 'Strip of 15', 'OTC', '30045020', 12, 60, 102, 30, 'Rack F1', 3, 'normal'],
  ['Ferrovit XT Tablet', 'Ferrous Ascorbate + Folic Acid', 'Ferrovit', 'Vitamins & Supplements', 'Shubh Remedies', 'Tablet', '100 mg/1.5 mg', 'Strip of 10', 'OTC', '30045020', 12, 88, 148, 20, 'Rack F2', 3, 'normal'],
  ['Zincovit Kids Syrup', 'Multivitamin + Zinc', 'Zincovit', 'Vitamins & Supplements', 'Nirmal Healthcare', 'Syrup', '200 ml', 'Bottle', 'OTC', '30045020', 12, 70, 118, 15, 'Rack F2', 3, 'normal'],
  ['Clotrisol Cream', 'Clotrimazole', 'Clotrisol', 'Dermatology', 'Medivista Pharma', 'Cream', '1% w/w', '15 g tube', 'OTC', '30049099', 12, 42, 72, 15, 'Rack G1', 2, 'normal'],
  ['Mupiheal Ointment', 'Mupirocin', 'Mupiheal', 'Dermatology', 'Kavach Biotech', 'Ointment', '2% w/w', '5 g tube', 'H', '30049099', 12, 68, 115, 10, 'Rack G1', 2, 'normal'],
  ['Calamo Lotion', 'Calamine', 'Calamo', 'Dermatology', 'Nirmal Healthcare', 'Lotion', '100 ml', 'Bottle', 'OTC', '30049099', 12, 55, 92, 10, 'Rack G1', 2, 'new'],
  ['Lubrieye Eye Drops', 'Carboxymethylcellulose', 'Lubrieye', 'Ophthalmic', 'Trinetra Life Sciences', 'Eye drops', '0.5% w/v', '10 ml', 'OTC', '30049099', 12, 82, 138, 10, 'Rack G2', 4, 'normal'],
  ['Moxiclear Eye Drops', 'Moxifloxacin', 'Moxiclear', 'Ophthalmic', 'Trinetra Life Sciences', 'Eye drops', '0.5% w/v', '5 ml', 'H', '30042019', 12, 70, 120, 10, 'Rack G2', 4, 'normal'],
  ['Antisep Solution 100 ml', 'Chloroxylenol', 'Antisep', 'First Aid', 'Aarogya Labs', 'Solution', '4.8% w/v', 'Bottle', 'OTC', '38089400', 18, 38, 62, 15, 'Rack H1', 2, 'normal'],
  ['Crepe Bandage 10 cm', 'Cotton crepe bandage', 'FlexiWrap', 'First Aid', 'Arogya Surgicals', 'Bandage', '10 cm x 4 m', 'Piece', 'OTC', '30059090', 12, 48, 85, 10, 'Rack H1', 2, 'normal'],
  ['Alprazen 0.25 Tablet', 'Alprazolam', 'Alprazen', 'Neurology & Psychiatry', 'Shubh Remedies', 'Tablet', '0.25 mg', 'Strip of 10', 'H1', '30049099', 12, 18, 32, 10, 'Locked cabinet', 5, 'normal'],
  ['Tramacip 50 Capsule', 'Tramadol', 'Tramacip', 'Neurology & Psychiatry', 'Medivista Pharma', 'Capsule', '50 mg', 'Strip of 10', 'H1', '30049099', 12, 42, 74, 10, 'Locked cabinet', 5, 'normal'],
];

export async function seedDemo() {
  const today = todayStr(config.timezone);
  console.log('[seed] Creating demo data (fictional sample records)...');
  const t0 = Date.now();

  for (const u of DEMO_USERS) {
    await db.query('INSERT INTO users (name, email, password_hash, role) VALUES ($1,$2,$3,$4)', [u.name, u.email, await bcrypt.hash(u.password, 10), u.role]);
  }
  const userIds = (await db.many('SELECT id, role FROM users ORDER BY id')).map((u) => u.id);
  const [adminId, pharmId] = userIds;

  await saveSetting(db.query, 'shop', {
    name: 'Sanjeevani Medical Store (DEMO)', address: '14, Shivaji Nagar Main Road', city: 'Pune', state: 'Maharashtra', state_code: '27',
    pincode: '411005', phone: '+91 20 2553 0000', email: 'hello@sanjeevani-demo.in', gstin: '27AAMFS0000A1Z9', drug_license_no: 'MH-PZ1-20B-000000 (demo)',
  }, adminId);

  const supIds = [];
  for (const [i, s] of SUPPLIERS.entries()) {
    const n = await nextCounter(db.query, 'supplier');
    const row = await db.one(
      `INSERT INTO suppliers (code, name, contact_person, phone, email, address, gstin, drug_license_no, products_supplied, created_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9, now() - ($10 || ' days')::interval) RETURNING id`,
      [`SUP-${String(n).padStart(3, '0')}`, ...s, 200 - i * 5]);
    supIds.push(row.id);
  }

  // Medicines (created_at spread out; the "new" one is recent)
  const meds = [];
  for (const [i, m] of MEDS.entries()) {
    const [name, generic, brand, category, mfr, form, strength, pack, schedule, hsn, gst, pp, mrp, min, loc, si, profile] = m;
    const n = await nextCounter(db.query, 'medicine');
    const age = profile === 'new' ? 0 : 190 - i * 2;
    const row = await db.one(
      `INSERT INTO medicines (code, name, generic_name, brand_name, category, manufacturer, dosage_form, strength, pack_size, schedule, hsn_code, gst_rate,
         purchase_price, selling_price, min_stock, supplier_id, barcode, storage_location, description, created_by, created_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20, now() - ($21 || ' days')::interval - interval '3 hours') RETURNING id`,
      [`MED-${String(n).padStart(4, '0')}`, name, generic, brand, category, mfr, form, strength, pack, schedule, hsn, gst, pp, mrp, min, supIds[si],
        `89012345${String(1000 + i).padStart(5, '0')}`, loc, `${generic} ${strength} ${form.toLowerCase()}. Demo record.`, adminId, age]);
    meds.push({ id: row.id, name, pp, mrp, gst, min, si, profile, i });
  }

  // ---- Purchases: build batches per medicine with expiry profiles, grouped into supplier invoices ----
  const batchPlans = [];
  for (const m of meds) {
    if (m.profile === 'new') continue;
    const code = `${m.name.replace(/[^A-Z]/g, '').slice(0, 3) || 'BT'}`;
    const plans = [];
    if (m.profile === 'expired') {
      plans.push({ exp: addDays(today, -between(5, 40)), qty: between(15, 35), age: 170 });
      plans.push({ exp: addDays(today, between(300, 600)), qty: between(200, 300), age: 40 });
    } else if (m.profile === 'out') {
      plans.push({ exp: addDays(today, -between(10, 25)), qty: 0, age: 175, soldOut: true });
    } else if (m.profile === 'near') {
      plans.push({ exp: addDays(today, between(8, 85)), qty: between(150, 220), age: 160 });
      plans.push({ exp: addDays(today, between(400, 700)), qty: between(100, 180), age: 30 });
    } else if (m.profile === 'low') {
      plans.push({ exp: addDays(today, between(200, 500)), qty: Math.max(2, Math.floor(m.min * 0.6)), age: 60 });
    } else {
      plans.push({ exp: addDays(today, between(120, 360)), qty: between(200, 340), age: between(90, 170) });
      if (rnd() > 0.45) plans.push({ exp: addDays(today, between(380, 720)), qty: between(100, 240), age: between(5, 60) });
    }
    plans.forEach((p, k) => batchPlans.push({ ...p, med: m, batch_no: `${code}${String(240 + m.i * 7 + k).padStart(4, '0')}${String.fromCharCode(65 + k)}` }));
  }
  // Group by supplier + age bucket into invoices
  const groups = new Map();
  for (const b of batchPlans) {
    const key = `${b.med.si}|${Math.floor(b.age / 15)}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(b);
  }
  let invNo = 4100;
  for (const items of [...groups.values()].sort((a, b) => b[0].age - a[0].age)) {
    const age = items[0].age;
    const invDate = addDays(today, -age);
    const supplierId = supIds[items[0].med.si];
    await db.tx(async (q) => {
      const n = await nextCounter(q, 'purchase');
      const purchaseNo = `PUR-${String(n).padStart(5, '0')}`;
      let subtotal = 0, tax = 0;
      const lines = items.map((b) => {
        const qty = b.soldOut ? 20 : b.qty;
        const base = round2(qty * b.med.pp); const t = round2((base * b.med.gst) / 100);
        subtotal += base; tax += t;
        return { ...b, qty, line_total: round2(base + t) };
      });
      const ts = `${invDate}T11:30:00+05:30`;
      const p = (await q(
        `INSERT INTO purchases (purchase_no, supplier_id, supplier_invoice_no, invoice_date, status, subtotal, tax_total, total, created_by, verified_by, verified_at, created_at)
         VALUES ($1,$2,$3,$4,'completed',$5,$6,$7,$8,$8,$9,$9) RETURNING id`,
        [purchaseNo, supplierId, `INV-${invNo++}`, invDate, round2(subtotal), round2(tax), round2(subtotal + tax), adminId, ts])).rows[0];
      for (const l of lines) {
        const mfg = addDays(l.exp, -720);
        const b = (await q(
          `INSERT INTO batches (medicine_id, batch_no, mfg_date, expiry_date, purchase_price, selling_price, quantity, supplier_id, created_at)
           VALUES ($1,$2,$3,$4,$5,$6,0,$7,$8) RETURNING id`, [l.med.id, l.batch_no, mfg, l.exp, l.med.pp, l.med.mrp, supplierId, ts])).rows[0];
        await q(
          `INSERT INTO purchase_items (purchase_id, medicine_id, batch_no, mfg_date, expiry_date, quantity, purchase_price, selling_price, gst_rate, line_total, batch_id)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`, [p.id, l.med.id, l.batch_no, mfg, l.exp, l.qty, l.med.pp, l.med.mrp, l.med.gst, l.line_total, b.id]);
        await moveStock(q, { batchId: b.id, delta: l.qty, type: 'purchase', reason: `Purchase ${purchaseNo}`, refType: 'purchase', refId: p.id, userId: adminId });
        if (l.soldOut) {
          // Simulate a batch that was fully sold before it expired
          await moveStock(q, { batchId: b.id, delta: -l.qty, type: 'adjustment_out', reason: 'Demo: sold before system go-live', userId: adminId });
        }
      }
      await q(`UPDATE stock_movements SET created_at = $2 WHERE reference_type = 'purchase' AND reference_id = $1`, [p.id, ts]);
    });
  }

  // Two pending purchases awaiting verification
  for (const [k, si] of [[0, 0], [1, 3]]) {
    const supplierMeds = meds.filter((m) => m.si === si && m.profile !== 'new').slice(0, 3);
    await db.tx(async (q) => {
      const n = await nextCounter(q, 'purchase');
      let subtotal = 0, tax = 0;
      const lines = supplierMeds.map((m, j) => {
        const qty = 50 + j * 25; const base = round2(qty * m.pp); const t = round2((base * m.gst) / 100);
        subtotal += base; tax += t;
        return { m, qty, line_total: round2(base + t), batch_no: `NEW${k}${j}${String(m.i).padStart(3, '0')}`, exp: addDays(today, 540 + j * 30) };
      });
      const p = (await q(
        `INSERT INTO purchases (purchase_no, supplier_id, supplier_invoice_no, invoice_date, status, subtotal, tax_total, total, notes, created_by, created_at)
         VALUES ($1,$2,$3,$4,'pending',$5,$6,$7,$8,$9, now() - interval '2 hours') RETURNING id`,
        [`PUR-${String(n).padStart(5, '0')}`, supIds[si], `INV-${invNo++}`, addDays(today, -k), round2(subtotal), round2(tax), round2(subtotal + tax),
          'Goods received, awaiting quantity check.', pharmId])).rows[0];
      for (const l of lines) {
        await q(
          `INSERT INTO purchase_items (purchase_id, medicine_id, batch_no, mfg_date, expiry_date, quantity, purchase_price, selling_price, gst_rate, line_total)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`, [p.id, l.m.id, l.batch_no, addDays(l.exp, -720), l.exp, l.qty, l.m.pp, l.m.mrp, l.m.gst, l.line_total]);
      }
    });
  }

  // ---- Sales over the last 90 days (uses the real billing engine: FEFO, GST, discounts) ----
  const sellable = meds.filter((m) => ['normal', 'near', 'expired'].includes(m.profile));
  const customers = ['Ramesh Gupta', 'Sunita Jadhav', 'Imran Khan', 'Kavita Iyer', 'Prakash Shinde', 'Meera Nair', 'Arjun Bhosale', 'Lata More'];
  const doctors = ['Dr. S. Kale', 'Dr. A. Fernandes', 'Dr. P. Wagh', 'Dr. R. Banerjee'];
  const fy = financialYear(config.timezone);
  const nowIst = new Intl.DateTimeFormat('en-GB', { timeZone: config.timezone, hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date());
  const [nowH, nowM] = nowIst.split(':').map(Number);
  const nowMinutes = nowH * 60 + nowM;
  let saleCount = 0;
  for (let d = 90; d >= 0; d--) {
    const day = addDays(today, -d);
    const growth = 1 + (90 - d) / 120;
    let count = Math.round(between(3, 7) * growth);
    if (d === 0) count = Math.min(count, Math.max(1, Math.floor((nowMinutes - 9 * 60) / 50)));
    for (let k = 0; k < count; k++) {
      let minutes = 9 * 60 + between(0, 12 * 60);
      if (d === 0) minutes = 9 * 60 + Math.floor(((nowMinutes - 9 * 60 - 10) * (k + 1)) / (count + 1));
      if (minutes < 0 || (d === 0 && minutes >= nowMinutes - 1)) continue;
      const ts = `${day}T${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}:00+05:30`;
      const lines = between(1, 4);
      const items = [];
      for (let j = 0; j < lines; j++) {
        const m = pick(sellable);
        if (!items.some((x) => x.medicine_id === m.id)) items.push({ medicine_id: m.id, quantity: between(1, 3), discount_percent: rnd() > 0.8 ? 5 : 0 });
      }
      if (rnd() > 0.93) {
        const rx = pick(meds.filter((m) => m.profile === 'normal' && MEDS[m.i][8] === 'H1'));
        if (rx) items.push({ medicine_id: rx.id, quantity: 1 });
      }
      await db.tx(async (q) => {
        const bill = await computeBill(q, { items }, { lock: true });
        if (!bill.lines.length) return;
        const seq = await nextCounter(q, `invoice:${fy}`);
        const invoiceNo = `INV/${fy}/${String(seq).padStart(5, '0')}`;
        const t = bill.totals;
        const withRx = bill.needs_prescription || rnd() > 0.7;
        const pay = pick(['cash', 'cash', 'upi', 'upi', 'upi', 'card']);
        const user = rnd() > 0.3 ? pharmId : adminId;
        const s = (await q(
          `INSERT INTO sales (invoice_no, customer_name, customer_phone, doctor_name, prescription_ref, subtotal, discount_total, taxable_total, cgst_total, sgst_total,
             igst_total, tax_total, round_off, grand_total, payment_method, prices_include_gst, user_id, created_at)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18) RETURNING id`,
          [invoiceNo, withRx ? pick(customers) : null, withRx ? `98${between(10000000, 99999999)}` : null, bill.needs_prescription ? pick(doctors) : null,
            bill.needs_prescription ? `RX-${between(1000, 9999)}` : null, t.subtotal, t.discount_total, t.taxable_total, t.cgst_total, t.sgst_total, t.igst_total,
            t.tax_total, t.round_off, t.grand_total, pay, bill.prices_include_gst, user, ts])).rows[0];
        for (const l of bill.lines) {
          await q(
            `INSERT INTO sale_items (sale_id, medicine_id, batch_id, medicine_name, batch_no, expiry_date, hsn_code, schedule, quantity, unit_price, unit_cost,
               discount_percent, discount_amount, gst_rate, taxable_value, tax_amount, line_total)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17)`,
            [s.id, l.medicine_id, l.batch_id, l.medicine_name, l.batch_no, l.expiry_date, l.hsn_code, l.schedule, l.quantity, l.unit_price, l.unit_cost,
              l.discount_percent, l.discount_amount, l.gst_rate, l.taxable_value, l.tax_amount, l.line_total]);
          await moveStock(q, { batchId: l.batch_id, delta: -l.quantity, type: 'sale', reason: `Sale ${invoiceNo}`, refType: 'sale', refId: s.id, userId: user });
        }
        await q(`UPDATE stock_movements SET created_at = $2 WHERE reference_type = 'sale' AND reference_id = $1`, [s.id, ts]);
        saleCount++;
      });
    }
  }

  // A cancelled sale, a damaged-stock write-off and a stock count correction, for history views
  await db.tx(async (q) => {
    const s = (await q(`SELECT id, invoice_no FROM sales WHERE created_at < CURRENT_DATE - 3 ORDER BY created_at DESC LIMIT 1`)).rows[0];
    if (s) {
      for (const it of (await q('SELECT * FROM sale_items WHERE sale_id = $1', [s.id])).rows) {
        await moveStock(q, { batchId: it.batch_id, delta: it.quantity, type: 'sale_return', reason: `Cancelled ${s.invoice_no}: customer returned unopened`, refType: 'sale', refId: s.id, userId: adminId });
      }
      await q(`UPDATE sales SET status = 'cancelled', cancel_reason = 'Customer returned unopened pack' WHERE id = $1`, [s.id]);
    }
    const b = (await q(`SELECT b.id FROM batches b JOIN medicines m ON m.id = b.medicine_id WHERE m.name LIKE 'Digestol%' AND b.quantity > 5 LIMIT 1`)).rows[0];
    if (b) await moveStock(q, { batchId: b.id, delta: -2, type: 'damaged', reason: 'Damaged stock: bottles broken during unpacking', refType: 'writeoff', userId: pharmId });
    const c = (await q(`SELECT b.id FROM batches b JOIN medicines m ON m.id = b.medicine_id WHERE m.name LIKE 'ORS%' AND b.quantity > 5 LIMIT 1`)).rows[0];
    if (c) await moveStock(q, { batchId: c.id, delta: -3, type: 'adjustment_out', reason: 'Physical stock count correction', refType: 'adjustment', userId: adminId });
  });

  await db.query(`INSERT INTO audit_logs (user_id, user_name, action, entity, details) VALUES ($1, 'system', 'seed', 'demo', $2)`,
    [adminId, JSON.stringify({ medicines: meds.length, suppliers: supIds.length, sales: saleCount })]);
  console.log(`[seed] Demo data ready: ${meds.length} medicines, ${supIds.length} suppliers, ${saleCount} sales (${((Date.now() - t0) / 1000).toFixed(1)}s)`);
}
