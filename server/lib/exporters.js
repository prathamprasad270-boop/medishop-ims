// PDF (pdfkit) and Excel (exceljs) generation for invoices and reports.
import PDFDocument from 'pdfkit';
import ExcelJS from 'exceljs';
import { config } from '../config.js';

const inr = new Intl.NumberFormat('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const money = (n) => inr.format(Number(n || 0));
export function fmtDate(d) {
  if (!d) return '';
  const s = typeof d === 'string' ? d.slice(0, 10) : new Intl.DateTimeFormat('en-CA', { timeZone: config.timezone }).format(d);
  const [y, m, dd] = s.split('-');
  return `${dd}-${m}-${y}`;
}
export function fmtDateTime(d) {
  if (!d) return '';
  return new Intl.DateTimeFormat('en-IN', { timeZone: config.timezone, day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }).format(new Date(d));
}
function fmtMonth(d) {
  const [y, m] = String(d).slice(0, 7).split('-');
  return new Date(Number(y), Number(m) - 1, 1).toLocaleString('en-IN', { month: 'short', year: 'numeric' });
}
export function fmtCell(v, type) {
  if (v === null || v === undefined || v === '') return '';
  switch (type) {
    case 'money': return money(v);
    case 'int': return String(v);
    case 'signed': return v > 0 ? `+${v}` : String(v);
    case 'percent': return `${Number(v).toFixed(Number(v) % 1 ? 2 : 0)}%`;
    case 'date': return fmtDate(v);
    case 'month': return fmtMonth(v);
    case 'datetime': return fmtDateTime(v);
    default: return String(v);
  }
}
const isNum = (t) => ['money', 'int', 'signed', 'percent'].includes(t);

const BLUE = '#1d4ed8';
const GREY = '#64748b';

// ---------------- Invoice PDF ----------------
export function invoicePdf(stream, sale, s) {
  const doc = new PDFDocument({ size: 'A4', margin: 36, info: { Title: `Invoice ${sale.invoice_no}` } });
  doc.pipe(stream);
  const W = doc.page.width - 72;
  const shop = s.shop;

  doc.fillColor(BLUE).fontSize(18).font('Helvetica-Bold').text(shop.name || 'Medical Store', 36, 36);
  doc.fillColor('#111').fontSize(9).font('Helvetica');
  const addr = [shop.address, [shop.city, shop.state, shop.pincode].filter(Boolean).join(', ')].filter(Boolean).join('\n');
  if (addr) doc.text(addr);
  const contact = [shop.phone && `Ph: ${shop.phone}`, shop.email].filter(Boolean).join('  |  ');
  if (contact) doc.text(contact);
  const ids = [shop.gstin && `GSTIN: ${shop.gstin}`, shop.drug_license_no && `DL No: ${shop.drug_license_no}`].filter(Boolean).join('  |  ');
  if (ids) doc.text(ids);

  doc.font('Helvetica-Bold').fontSize(13).text(sale.status === 'cancelled' ? 'TAX INVOICE (CANCELLED)' : 'TAX INVOICE', 36, 36, { width: W, align: 'right' });
  doc.font('Helvetica').fontSize(9)
    .text(`Invoice No: ${sale.invoice_no}`, { width: W, align: 'right' })
    .text(`Date: ${fmtDateTime(sale.created_at)}`, { width: W, align: 'right' })
    .text(`Payment: ${sale.payment_method.toUpperCase()}`, { width: W, align: 'right' });

  let y = Math.max(doc.y, 110) + 10;
  doc.moveTo(36, y).lineTo(36 + W, y).strokeColor('#cbd5e1').stroke();
  y += 8;
  doc.fontSize(9).fillColor('#111');
  doc.text(`Patient / Customer: ${sale.customer_name || 'Walk-in customer'}${sale.customer_phone ? '  (' + sale.customer_phone + ')' : ''}`, 36, y);
  if (sale.doctor_name) doc.text(`Prescribed by: ${sale.doctor_name}${sale.prescription_ref ? '   Rx ref: ' + sale.prescription_ref : ''}`);
  y = doc.y + 10;

  const cols = [
    { k: 'n', l: '#', w: 18 }, { k: 'medicine_name', l: 'Medicine', w: 150 }, { k: 'hsn_code', l: 'HSN', w: 42 },
    { k: 'batch_no', l: 'Batch', w: 58 }, { k: 'expiry_date', l: 'Expiry', w: 50 }, { k: 'quantity', l: 'Qty', w: 28, r: 1 },
    { k: 'unit_price', l: 'MRP', w: 46, r: 1 }, { k: 'discount_amount', l: 'Disc', w: 40, r: 1 }, { k: 'gst_rate', l: 'GST%', w: 32, r: 1 },
    { k: 'line_total', l: 'Amount', w: 59, r: 1 },
  ];
  const drawRow = (vals, yy, bold) => {
    let x = 36;
    doc.font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(8.5);
    cols.forEach((c) => {
      doc.text(vals[c.k] ?? '', x + 2, yy, { width: c.w - 4, align: c.r ? 'right' : 'left', lineBreak: false, ellipsis: true });
      x += c.w;
    });
  };
  doc.rect(36, y - 3, W, 16).fill('#eff6ff');
  doc.fillColor('#111');
  drawRow(Object.fromEntries(cols.map((c) => [c.k, c.l])), y, true);
  y += 16;
  sale.items.forEach((it, i) => {
    if (y > doc.page.height - 200) { doc.addPage(); y = 40; }
    drawRow({
      n: String(i + 1), medicine_name: it.medicine_name + (it.schedule && it.schedule !== 'OTC' ? ` [${it.schedule}]` : ''),
      hsn_code: it.hsn_code || '', batch_no: it.batch_no, expiry_date: fmtDate(it.expiry_date).slice(3),
      quantity: String(it.quantity), unit_price: money(it.unit_price), discount_amount: Number(it.discount_amount) ? money(it.discount_amount) : '-',
      gst_rate: String(Number(it.gst_rate)), line_total: money(it.line_total),
    }, y);
    y += 15;
  });
  doc.moveTo(36, y).lineTo(36 + W, y).strokeColor('#cbd5e1').stroke();
  y += 8;

  const tl = [
    ['Gross amount', money(sale.subtotal)],
    ['Discount', `- ${money(sale.discount_total)}`],
    ['Taxable value', money(sale.taxable_total)],
    ...(Number(sale.igst_total) > 0 ? [['IGST', money(sale.igst_total)]] : [['CGST', money(sale.cgst_total)], ['SGST', money(sale.sgst_total)]]),
    ['Round off', money(sale.round_off)],
  ];
  const tx = 36 + W - 220;
  doc.font('Helvetica').fontSize(9);
  tl.forEach(([a, b]) => { doc.text(a, tx, y, { width: 120 }); doc.text(b, tx + 120, y, { width: 100, align: 'right' }); y += 14; });
  doc.rect(tx - 6, y - 2, 226, 20).fill(BLUE);
  doc.fillColor('#fff').font('Helvetica-Bold').fontSize(11).text('NET PAYABLE', tx, y + 3, { width: 120 }).text(`Rs. ${money(sale.grand_total)}`, tx + 100, y + 3, { width: 120, align: 'right' });
  doc.fillColor(GREY).font('Helvetica').fontSize(8)
    .text(sale.prices_include_gst ? 'Prices are MRP inclusive of GST; tax shown is the included component.' : 'GST is charged on top of listed prices.', 36, y + 3, { width: tx - 50 });
  y += 36;
  doc.fillColor('#111').fontSize(8.5);
  if (s.invoice.terms) doc.text(`Terms: ${s.invoice.terms}`, 36, y, { width: W });
  if (s.invoice.show_pharmacist && sale.user_name) doc.moveDown(0.5).text(`Billed by: ${sale.user_name}`);
  if (sale.status === 'cancelled') doc.moveDown(0.5).fillColor('#b91c1c').text(`Cancelled: ${sale.cancel_reason || ''}`);
  if (s.invoice.footer) doc.moveDown(1).fillColor(BLUE).font('Helvetica-Bold').text(s.invoice.footer, { width: W, align: 'center' });
  doc.fillColor(GREY).font('Helvetica').fontSize(7).text('This is a computer-generated invoice.', 36, doc.page.height - 50, { width: W, align: 'center' });
  doc.end();
}

// ---------------- Report PDF ----------------
export function reportPdf(stream, report, shop) {
  const doc = new PDFDocument({ size: 'A4', layout: 'landscape', margin: 30, bufferPages: true, info: { Title: report.title } });
  doc.pipe(stream);
  const W = doc.page.width - 60;
  doc.fillColor(BLUE).font('Helvetica-Bold').fontSize(15).text(report.title, 30, 30);
  doc.fillColor(GREY).font('Helvetica').fontSize(9)
    .text(`${shop.name || ''}${report.from ? `   |   Period: ${fmtDate(report.from)} to ${fmtDate(report.to)}` : ''}   |   Generated ${fmtDateTime(new Date())}`);
  if (report.note) doc.fontSize(8).text(report.note);
  doc.moveDown(0.6);
  if (report.summary?.length) {
    doc.fillColor('#111').fontSize(9).font('Helvetica-Bold')
      .text(report.summary.map((x) => `${x.label}: ${x.type === 'money' ? 'Rs. ' : ''}${fmtCell(x.value, x.type)}`).join('     '));
    doc.moveDown(0.6);
  }
  const weights = report.columns.map((c) => (isNum(c.type) ? 1 : c.type === 'datetime' ? 1.4 : ['date', 'month'].includes(c.type) ? 1 : 1.8));
  const tw = weights.reduce((a, b) => a + b, 0);
  const widths = weights.map((w) => (w / tw) * W);
  let y = doc.y;
  const header = () => {
    doc.rect(30, y - 3, W, 16).fill('#eff6ff');
    doc.fillColor('#111').font('Helvetica-Bold').fontSize(8);
    let x = 30;
    report.columns.forEach((c, i) => { doc.text(c.label, x + 2, y, { width: widths[i] - 4, align: isNum(c.type) ? 'right' : 'left', lineBreak: false, ellipsis: true }); x += widths[i]; });
    y += 16;
  };
  header();
  doc.font('Helvetica').fontSize(8);
  report.rows.forEach((row, ri) => {
    if (y > doc.page.height - 45) { doc.addPage(); y = 30; header(); doc.font('Helvetica').fontSize(8); }
    if (ri % 2) doc.rect(30, y - 2, W, 14).fill('#f8fafc');
    doc.fillColor('#111');
    let x = 30;
    report.columns.forEach((c, i) => { doc.text(fmtCell(row[c.key], c.type), x + 2, y, { width: widths[i] - 4, align: isNum(c.type) ? 'right' : 'left', lineBreak: false, ellipsis: true }); x += widths[i]; });
    y += 14;
  });
  if (!report.rows.length) doc.fillColor(GREY).text('No records for the selected period.', 30, y + 4);
  const range = doc.bufferedPageRange();
  for (let i = 0; i < range.count; i++) {
    doc.switchToPage(i);
    doc.fillColor(GREY).fontSize(7).text(`Page ${i + 1} of ${range.count}`, 30, doc.page.height - 22, { width: W, align: 'right', lineBreak: false });
  }
  doc.end();
}

// ---------------- Report Excel ----------------
export async function reportXlsx(res, report, shop) {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'MediShop IMS';
  const ws = wb.addWorksheet(report.title.slice(0, 31));
  ws.addRow([report.title]).font = { bold: true, size: 14, color: { argb: 'FF1D4ED8' } };
  ws.addRow([`${shop.name || ''}${report.from ? `  |  ${fmtDate(report.from)} to ${fmtDate(report.to)}` : ''}  |  Generated ${fmtDateTime(new Date())}`]).font = { color: { argb: 'FF64748B' } };
  if (report.note) ws.addRow([report.note]).font = { italic: true, color: { argb: 'FF64748B' } };
  ws.addRow([]);
  const head = ws.addRow(report.columns.map((c) => c.label));
  head.font = { bold: true };
  head.eachCell((cell) => { cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFEFF6FF' } }; cell.border = { bottom: { style: 'thin', color: { argb: 'FF93C5FD' } } }; });
  for (const row of report.rows) {
    ws.addRow(report.columns.map((c) => {
      const v = row[c.key];
      if (v === null || v === undefined) return null;
      if (isNum(c.type)) return Number(v);
      if (c.type === 'date') return fmtDate(v);
      if (c.type === 'month') return fmtCell(v, 'month');
      if (c.type === 'datetime') return fmtDateTime(v);
      return String(v);
    }));
  }
  report.columns.forEach((c, i) => {
    const col = ws.getColumn(i + 1);
    col.width = isNum(c.type) ? 14 : c.type === 'datetime' ? 20 : 22;
    if (c.type === 'money') col.numFmt = '#,##,##0.00';
    if (c.type === 'percent') col.numFmt = '0.00"%"';
  });
  if (report.summary?.length) {
    ws.addRow([]);
    for (const s of report.summary) {
      const r = ws.addRow([s.label, Number(s.value)]);
      r.getCell(1).font = { bold: true };
      if (s.type === 'money') r.getCell(2).numFmt = '#,##,##0.00';
    }
  }
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', `attachment; filename="${report.type}-${report.from || 'current'}.xlsx"`);
  await wb.xlsx.write(res);
  res.end();
}
