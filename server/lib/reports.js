// Report definitions. Every report returns { title, columns, rows, summary } so it can be shown
// in the UI and exported to PDF or Excel by the same code.
import { db } from '../db/index.js';
import { round2, badRequest } from './core.js';
import { STOCK_CTE, STOCK_STATUS } from '../routes/medicines.js';

const C = (key, label, type = 'text') => ({ key, label, type });
const sumOf = (rows, k) => round2(rows.reduce((s, r) => s + Number(r[k] || 0), 0));

function salesByPeriod(unit, title) {
  return async ({ from, to }) => {
    const rows = await db.many(
      `SELECT date_trunc('${unit}', s.created_at)::date AS period,
         COUNT(*)::int AS invoices,
         COALESCE(SUM((SELECT SUM(quantity) FROM sale_items si WHERE si.sale_id = s.id)),0)::int AS units,
         SUM(s.subtotal)::numeric(14,2) AS gross, SUM(s.discount_total)::numeric(14,2) AS discount,
         SUM(s.taxable_total)::numeric(14,2) AS taxable, SUM(s.tax_total)::numeric(14,2) AS tax,
         SUM(s.grand_total)::numeric(14,2) AS net,
         SUM(s.grand_total) FILTER (WHERE payment_method='cash')::numeric(14,2) AS cash,
         SUM(s.grand_total) FILTER (WHERE payment_method='upi')::numeric(14,2) AS upi,
         SUM(s.grand_total) FILTER (WHERE payment_method='card')::numeric(14,2) AS card
       FROM sales s WHERE s.status = 'completed' AND s.created_at >= $1::date AND s.created_at < $2::date + 1
       GROUP BY 1 ORDER BY 1`, [from, to]);
    const label = unit === 'day' ? 'Date' : unit === 'week' ? 'Week starting' : 'Month';
    return {
      title,
      columns: [C('period', label, unit === 'month' ? 'month' : 'date'), C('invoices', 'Invoices', 'int'), C('units', 'Units', 'int'),
        C('gross', 'Gross', 'money'), C('discount', 'Discount', 'money'), C('taxable', 'Taxable', 'money'), C('tax', 'GST', 'money'),
        C('cash', 'Cash', 'money'), C('upi', 'UPI', 'money'), C('card', 'Card', 'money'), C('net', 'Net sales', 'money')],
      rows,
      summary: [
        { label: 'Invoices', value: rows.reduce((s, r) => s + r.invoices, 0), type: 'int' },
        { label: 'Net sales', value: sumOf(rows, 'net'), type: 'money' },
        { label: 'GST collected', value: sumOf(rows, 'tax'), type: 'money' },
        { label: 'Discounts given', value: sumOf(rows, 'discount'), type: 'money' },
      ],
    };
  };
}

export const REPORTS = {
  'sales-daily': { label: 'Daily sales', group: 'Sales', financial: true, dated: true, run: salesByPeriod('day', 'Daily sales report') },
  'sales-weekly': { label: 'Weekly sales', group: 'Sales', financial: true, dated: true, run: salesByPeriod('week', 'Weekly sales report') },
  'sales-monthly': { label: 'Monthly sales', group: 'Sales', financial: true, dated: true, run: salesByPeriod('month', 'Monthly sales report') },
  'sales-register': {
    label: 'Sales register (invoices)', group: 'Sales', financial: true, dated: true,
    async run({ from, to }) {
      const rows = await db.many(
        `SELECT s.created_at, s.invoice_no, COALESCE(s.customer_name,'Walk-in') AS customer, s.payment_method, s.status,
           s.taxable_total, s.tax_total, s.discount_total, s.grand_total, u.name AS billed_by
         FROM sales s LEFT JOIN users u ON u.id = s.user_id
         WHERE s.created_at >= $1::date AND s.created_at < $2::date + 1 ORDER BY s.created_at`, [from, to]);
      const done = rows.filter((r) => r.status === 'completed');
      return {
        title: 'Sales register',
        columns: [C('created_at', 'Date & time', 'datetime'), C('invoice_no', 'Invoice'), C('customer', 'Customer'), C('payment_method', 'Payment'),
          C('status', 'Status'), C('taxable_total', 'Taxable', 'money'), C('tax_total', 'GST', 'money'), C('discount_total', 'Discount', 'money'),
          C('grand_total', 'Total', 'money'), C('billed_by', 'Billed by')],
        rows,
        summary: [
          { label: 'Completed invoices', value: done.length, type: 'int' },
          { label: 'Cancelled', value: rows.length - done.length, type: 'int' },
          { label: 'Net sales', value: sumOf(done, 'grand_total'), type: 'money' },
        ],
      };
    },
  },
  profit: {
    label: 'Sales & profit summary', group: 'Sales', financial: true, dated: true,
    async run({ from, to }) {
      const rows = await db.many(
        `SELECT si.medicine_name, m.category, SUM(si.quantity)::int AS units,
           SUM(si.taxable_value)::numeric(14,2) AS revenue, SUM(si.quantity * si.unit_cost)::numeric(14,2) AS cost,
           (SUM(si.taxable_value) - SUM(si.quantity * si.unit_cost))::numeric(14,2) AS profit
         FROM sale_items si JOIN sales s ON s.id = si.sale_id JOIN medicines m ON m.id = si.medicine_id
         WHERE s.status = 'completed' AND s.created_at >= $1::date AND s.created_at < $2::date + 1
         GROUP BY si.medicine_name, m.category ORDER BY profit DESC`, [from, to]);
      rows.forEach((r) => { r.margin = r.revenue > 0 ? round2((r.profit / r.revenue) * 100) : 0; });
      const revenue = sumOf(rows, 'revenue'), profit = sumOf(rows, 'profit');
      return {
        title: 'Sales and profit summary',
        note: 'Revenue is the taxable value (excluding GST, after discounts). Cost is the purchase price of the batch each unit was sold from.',
        columns: [C('medicine_name', 'Medicine'), C('category', 'Category'), C('units', 'Units sold', 'int'), C('revenue', 'Revenue', 'money'),
          C('cost', 'Cost', 'money'), C('profit', 'Gross profit', 'money'), C('margin', 'Margin %', 'percent')],
        rows,
        summary: [
          { label: 'Revenue (ex-GST)', value: revenue, type: 'money' },
          { label: 'Cost of goods', value: sumOf(rows, 'cost'), type: 'money' },
          { label: 'Gross profit', value: profit, type: 'money' },
          { label: 'Margin', value: revenue ? round2((profit / revenue) * 100) : 0, type: 'percent' },
        ],
      };
    },
  },
  gst: {
    label: 'GST summary (by rate)', group: 'Sales', financial: true, dated: true,
    async run({ from, to }) {
      const rows = await db.many(
        `SELECT si.gst_rate, COUNT(DISTINCT s.id)::int AS invoices, SUM(si.taxable_value)::numeric(14,2) AS taxable,
           SUM(si.tax_amount)::numeric(14,2) AS tax, SUM(si.line_total)::numeric(14,2) AS total
         FROM sale_items si JOIN sales s ON s.id = si.sale_id
         WHERE s.status = 'completed' AND s.created_at >= $1::date AND s.created_at < $2::date + 1
         GROUP BY si.gst_rate ORDER BY si.gst_rate`, [from, to]);
      rows.forEach((r) => { r.cgst = round2(r.tax / 2); r.sgst = round2(r.tax - r.cgst); });
      return {
        title: 'GST summary (outward supplies)',
        columns: [C('gst_rate', 'GST rate', 'percent'), C('invoices', 'Invoices', 'int'), C('taxable', 'Taxable value', 'money'),
          C('cgst', 'CGST', 'money'), C('sgst', 'SGST', 'money'), C('tax', 'Total GST', 'money'), C('total', 'Invoice value', 'money')],
        rows,
        summary: [
          { label: 'Taxable value', value: sumOf(rows, 'taxable'), type: 'money' },
          { label: 'Total GST', value: sumOf(rows, 'tax'), type: 'money' },
        ],
      };
    },
  },
  'schedule-register': {
    label: 'Schedule H/H1/X register', group: 'Sales', financial: false, dated: true,
    async run({ from, to }) {
      const rows = await db.many(
        `SELECT s.created_at, s.invoice_no, si.medicine_name, si.schedule, si.batch_no, si.quantity,
           s.customer_name, s.doctor_name, s.prescription_ref
         FROM sale_items si JOIN sales s ON s.id = si.sale_id
         WHERE si.schedule IN ('H','H1','X') AND s.status = 'completed' AND s.created_at >= $1::date AND s.created_at < $2::date + 1
         ORDER BY s.created_at`, [from, to]);
      return {
        title: 'Scheduled drugs register',
        note: 'Record of Schedule H, H1 and X medicines dispensed, with prescriber details, for statutory record-keeping.',
        columns: [C('created_at', 'Date', 'datetime'), C('invoice_no', 'Invoice'), C('medicine_name', 'Medicine'), C('schedule', 'Sch.'),
          C('batch_no', 'Batch'), C('quantity', 'Qty', 'int'), C('customer_name', 'Patient'), C('doctor_name', 'Doctor'), C('prescription_ref', 'Rx ref')],
        rows,
        summary: [{ label: 'Entries', value: rows.length, type: 'int' }],
      };
    },
  },
  stock: {
    label: 'Medicine stock', group: 'Inventory', financial: false, dated: false,
    async run() {
      const rows = await db.many(`WITH ${STOCK_CTE}
        SELECT m.code, m.name, m.category, m.manufacturer, COALESCE(s.available,0) AS available, m.min_stock,
          COALESCE(s.expired_qty,0) AS expired_qty, s.next_expiry, COALESCE(s.stock_value,0) AS stock_value, ${STOCK_STATUS} AS status
        FROM medicines m LEFT JOIN stock s ON s.medicine_id = m.id WHERE m.is_active ORDER BY m.name`);
      return {
        title: 'Medicine stock report',
        columns: [C('code', 'ID'), C('name', 'Medicine'), C('category', 'Category'), C('manufacturer', 'Manufacturer'), C('available', 'Available', 'int'),
          C('min_stock', 'Min', 'int'), C('expired_qty', 'Expired qty', 'int'), C('next_expiry', 'Next expiry', 'date'),
          C('stock_value', 'Value (cost)', 'money'), C('status', 'Status')],
        rows,
        summary: [
          { label: 'Medicines', value: rows.length, type: 'int' },
          { label: 'Units available', value: rows.reduce((s, r) => s + r.available, 0), type: 'int' },
          { label: 'Stock value (cost)', value: sumOf(rows, 'stock_value'), type: 'money' },
        ],
      };
    },
  },
  'low-stock': {
    label: 'Low stock & out of stock', group: 'Inventory', financial: false, dated: false,
    async run() {
      const rows = await db.many(`WITH ${STOCK_CTE}
        SELECT m.code, m.name, m.category, COALESCE(s.available,0) AS available, m.min_stock,
          GREATEST(m.min_stock * 2 - COALESCE(s.available,0), 0) AS suggested_order, sup.name AS supplier, sup.phone AS supplier_phone, ${STOCK_STATUS} AS status
        FROM medicines m LEFT JOIN stock s ON s.medicine_id = m.id LEFT JOIN suppliers sup ON sup.id = m.supplier_id
        WHERE m.is_active AND ${STOCK_STATUS} IN ('low','out') ORDER BY COALESCE(s.available,0), m.name`);
      return {
        title: 'Low stock report',
        note: 'Suggested order brings stock up to twice the minimum level.',
        columns: [C('code', 'ID'), C('name', 'Medicine'), C('category', 'Category'), C('available', 'Available', 'int'), C('min_stock', 'Minimum', 'int'),
          C('suggested_order', 'Suggested order', 'int'), C('supplier', 'Supplier'), C('supplier_phone', 'Supplier phone'), C('status', 'Status')],
        rows,
        summary: [
          { label: 'Out of stock', value: rows.filter((r) => r.status === 'out').length, type: 'int' },
          { label: 'Low stock', value: rows.filter((r) => r.status === 'low').length, type: 'int' },
        ],
      };
    },
  },
  expiry: {
    label: 'Expiry report', group: 'Inventory', financial: false, dated: true, dateLabel: 'Expiry date between',
    async run({ from, to, includeExpired = true }) {
      const rows = await db.many(
        `SELECT m.code, m.name, b.batch_no, b.expiry_date, (b.expiry_date - CURRENT_DATE)::int AS days_left, b.quantity,
           (b.quantity * b.purchase_price)::numeric(14,2) AS value, sup.name AS supplier, m.storage_location
         FROM batches b JOIN medicines m ON m.id = b.medicine_id LEFT JOIN suppliers sup ON sup.id = b.supplier_id
         WHERE b.quantity > 0 AND ((b.expiry_date BETWEEN $1::date AND $2::date) ${includeExpired ? 'OR b.expiry_date <= CURRENT_DATE' : ''})
         ORDER BY b.expiry_date, m.name`, [from, to]);
      rows.forEach((r) => { r.state = r.days_left <= 0 ? 'Expired' : `${r.days_left} days`; });
      return {
        title: 'Expiry report',
        note: 'Includes all expired batches still in stock plus batches expiring in the selected range.',
        columns: [C('code', 'ID'), C('name', 'Medicine'), C('batch_no', 'Batch'), C('expiry_date', 'Expiry', 'date'), C('state', 'Status'),
          C('quantity', 'Qty', 'int'), C('value', 'Value (cost)', 'money'), C('supplier', 'Supplier'), C('storage_location', 'Location')],
        rows,
        summary: [
          { label: 'Batches', value: rows.length, type: 'int' },
          { label: 'Expired value', value: sumOf(rows.filter((r) => r.days_left <= 0), 'value'), type: 'money' },
          { label: 'At-risk value', value: sumOf(rows.filter((r) => r.days_left > 0), 'value'), type: 'money' },
        ],
      };
    },
  },
  writeoffs: {
    label: 'Expired & damaged write-offs', group: 'Inventory', financial: false, dated: true,
    async run({ from, to }) {
      const rows = await db.many(
        `SELECT sm.created_at, m.name, b.batch_no, b.expiry_date, sm.type, -sm.quantity AS quantity,
           (-sm.quantity * sm.unit_cost)::numeric(14,2) AS value, sm.reason, u.name AS recorded_by
         FROM stock_movements sm JOIN medicines m ON m.id = sm.medicine_id JOIN batches b ON b.id = sm.batch_id LEFT JOIN users u ON u.id = sm.user_id
         WHERE sm.type IN ('expired','damaged') AND sm.created_at >= $1::date AND sm.created_at < $2::date + 1 ORDER BY sm.created_at`, [from, to]);
      return {
        title: 'Write-off report',
        columns: [C('created_at', 'Date', 'datetime'), C('name', 'Medicine'), C('batch_no', 'Batch'), C('expiry_date', 'Expiry', 'date'), C('type', 'Type'),
          C('quantity', 'Qty', 'int'), C('value', 'Loss (cost)', 'money'), C('reason', 'Reason'), C('recorded_by', 'Recorded by')],
        rows,
        summary: [{ label: 'Units written off', value: rows.reduce((s, r) => s + r.quantity, 0), type: 'int' }, { label: 'Loss value', value: sumOf(rows, 'value'), type: 'money' }],
      };
    },
  },
  movements: {
    label: 'Stock movement ledger', group: 'Inventory', financial: false, dated: true,
    async run({ from, to }) {
      const rows = await db.many(
        `SELECT sm.created_at, m.name, b.batch_no, sm.type, sm.quantity, sm.balance_after, sm.reason, u.name AS user_name
         FROM stock_movements sm JOIN medicines m ON m.id = sm.medicine_id JOIN batches b ON b.id = sm.batch_id LEFT JOIN users u ON u.id = sm.user_id
         WHERE sm.created_at >= $1::date AND sm.created_at < $2::date + 1 ORDER BY sm.created_at, sm.id`, [from, to]);
      return {
        title: 'Stock movement ledger',
        columns: [C('created_at', 'Date', 'datetime'), C('name', 'Medicine'), C('batch_no', 'Batch'), C('type', 'Type'), C('quantity', 'Change', 'signed'),
          C('balance_after', 'Batch balance', 'int'), C('reason', 'Reason'), C('user_name', 'User')],
        rows,
        summary: [
          { label: 'Units in', value: rows.filter((r) => r.quantity > 0).reduce((s, r) => s + r.quantity, 0), type: 'int' },
          { label: 'Units out', value: -rows.filter((r) => r.quantity < 0).reduce((s, r) => s + r.quantity, 0), type: 'int' },
        ],
      };
    },
  },
  purchases: {
    label: 'Purchase report', group: 'Purchases', financial: true, dated: true,
    async run({ from, to }) {
      const rows = await db.many(
        `SELECT p.invoice_date, p.purchase_no, p.supplier_invoice_no, s.name AS supplier, p.status,
           (SELECT COUNT(*)::int FROM purchase_items pi WHERE pi.purchase_id = p.id) AS items, p.subtotal, p.tax_total, p.total
         FROM purchases p JOIN suppliers s ON s.id = p.supplier_id
         WHERE p.invoice_date BETWEEN $1::date AND $2::date ORDER BY p.invoice_date, p.id`, [from, to]);
      const done = rows.filter((r) => r.status === 'completed');
      return {
        title: 'Purchase report',
        columns: [C('invoice_date', 'Invoice date', 'date'), C('purchase_no', 'Purchase #'), C('supplier_invoice_no', 'Supplier invoice'), C('supplier', 'Supplier'),
          C('status', 'Status'), C('items', 'Items', 'int'), C('subtotal', 'Subtotal', 'money'), C('tax_total', 'GST', 'money'), C('total', 'Total', 'money')],
        rows,
        summary: [
          { label: 'Completed purchases', value: done.length, type: 'int' },
          { label: 'Pending', value: rows.filter((r) => r.status === 'pending').length, type: 'int' },
          { label: 'Purchase value (completed)', value: sumOf(done, 'total'), type: 'money' },
          { label: 'Input GST', value: sumOf(done, 'tax_total'), type: 'money' },
        ],
      };
    },
  },
  suppliers: {
    label: 'Supplier report', group: 'Purchases', financial: true, dated: true,
    async run({ from, to }) {
      const rows = await db.many(
        `SELECT s.code, s.name, s.contact_person, s.phone, s.gstin,
           COUNT(p.id) FILTER (WHERE p.status='completed')::int AS purchases,
           COALESCE(SUM(p.total) FILTER (WHERE p.status='completed'),0)::numeric(14,2) AS value,
           COUNT(p.id) FILTER (WHERE p.status='pending')::int AS pending,
           MAX(p.invoice_date) FILTER (WHERE p.status='completed') AS last_purchase
         FROM suppliers s LEFT JOIN purchases p ON p.supplier_id = s.id AND p.invoice_date BETWEEN $1::date AND $2::date
         WHERE s.is_active GROUP BY s.id ORDER BY value DESC, s.name`, [from, to]);
      return {
        title: 'Supplier report',
        columns: [C('code', 'ID'), C('name', 'Supplier'), C('contact_person', 'Contact'), C('phone', 'Phone'), C('gstin', 'GSTIN'),
          C('purchases', 'Purchases', 'int'), C('pending', 'Pending', 'int'), C('value', 'Purchase value', 'money'), C('last_purchase', 'Last purchase', 'date')],
        rows,
        summary: [{ label: 'Suppliers', value: rows.length, type: 'int' }, { label: 'Total purchased', value: sumOf(rows, 'value'), type: 'money' }],
      };
    },
  },
};

export async function runReport(type, params) {
  const def = REPORTS[type];
  if (!def) throw badRequest('Unknown report');
  const out = await def.run(params);
  return { type, ...out, from: def.dated ? params.from : null, to: def.dated ? params.to : null };
}
