import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Settings as SettingsIcon, Store, ReceiptText, ShieldCheck, CalendarClock, Lock, DatabaseBackup, ScrollText, Save, RotateCcw, Download, Upload, Plus, X, HardDriveDownload } from 'lucide-react';
import { api, download } from '../lib/api.js';
import { useAuth, useFetch, useDebounced } from '../lib/app-state.jsx';
import { dateTime, relTime } from '../lib/format.js';
import { PageHeader, Card, CardHeader, Button, Field, Input, Select, Textarea, Checkbox, Tabs, Alert, Loading, ErrorState, Table, Pagination, SearchInput, Badge, useToast, useConfirm, cx } from '../components/ui.jsx';

function Section({ title, subtitle, icon, section, value, onSaved, children, canReset = true }) {
  const toast = useToast();
  const confirm = useConfirm();
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState(null);
  const save = async () => {
    setSaving(true); setErr(null);
    try { await api(`/settings/${section}`, { method: 'PUT', body: value }); toast.success('Settings saved'); onSaved(); }
    catch (e) { setErr(e); } finally { setSaving(false); }
  };
  const reset = async () => {
    if (!(await confirm({ title: 'Restore defaults?', message: `Reset "${title}" to the default values.`, confirmLabel: 'Reset' }))) return;
    await api(`/settings/${section}/reset`, { method: 'POST' }); toast.success('Defaults restored'); onSaved();
  };
  return (
    <Card>
      <CardHeader title={title} subtitle={subtitle} icon={icon} />
      <div className="space-y-4 p-5">
        {err && <Alert tone="red">{err.message}</Alert>}
        {children(err?.details?.fields || {})}
      </div>
      <div className="flex justify-end gap-2 border-t border-slate-100 bg-slate-50/60 px-5 py-3">
        {canReset && <Button variant="ghost" icon={RotateCcw} onClick={reset}>Restore defaults</Button>}
        <Button icon={Save} onClick={save} loading={saving}>Save changes</Button>
      </div>
    </Card>
  );
}

function useSection(settings, key) {
  const [v, setV] = useState(settings[key]);
  useEffect(() => setV(settings[key]), [settings, key]);
  return [v, (patch) => setV((s) => ({ ...s, ...patch }))];
}

function ShopTab({ settings, reload }) {
  const [v, set] = useSection(settings, 'shop');
  const b = (k) => ({ value: v[k] ?? '', onChange: (e) => set({ [k]: e.target.value }) });
  return (
    <Section title="Pharmacy information" subtitle="Printed on invoices and reports" icon={Store} section="shop" value={v} onSaved={reload}>
      {(e) => (
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Shop name" required error={e.name} className="sm:col-span-2"><Input {...b('name')} /></Field>
          <Field label="Address" error={e.address} className="sm:col-span-2"><Input {...b('address')} /></Field>
          <Field label="City"><Input {...b('city')} /></Field>
          <Field label="State"><Input {...b('state')} /></Field>
          <Field label="State code (GST)" error={e.state_code} hint="e.g. 27 for Maharashtra"><Input maxLength={2} {...b('state_code')} /></Field>
          <Field label="PIN code" error={e.pincode}><Input maxLength={6} {...b('pincode')} /></Field>
          <Field label="Phone"><Input {...b('phone')} /></Field>
          <Field label="Email"><Input {...b('email')} /></Field>
          <Field label="GSTIN" error={e.gstin}><Input className="uppercase" {...b('gstin')} /></Field>
          <Field label="Drug licence no."><Input {...b('drug_license_no')} /></Field>
        </div>
      )}
    </Section>
  );
}

function InvoiceTaxTab({ settings, reload }) {
  const [inv, setInv] = useSection(settings, 'invoice');
  const [tax, setTax] = useSection(settings, 'tax');
  return (
    <div className="space-y-5">
      <Section title="Invoice customisation" icon={ReceiptText} section="invoice" value={inv} onSaved={reload}>
        {(e) => (
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Invoice number prefix" error={e.prefix} hint={`Invoices look like ${inv.prefix || 'INV'}/2026-27/00001 (numbering restarts each financial year)`}><Input value={inv.prefix} onChange={(x) => setInv({ prefix: x.target.value.toUpperCase() })} /></Field>
            <Field label="Footer message"><Input value={inv.footer} onChange={(x) => setInv({ footer: x.target.value })} /></Field>
            <Field label="Terms & conditions" className="sm:col-span-2"><Textarea value={inv.terms} onChange={(x) => setInv({ terms: x.target.value })} /></Field>
            <Checkbox label="Show the billing pharmacist's name on invoices" checked={inv.show_pharmacist} onChange={(c) => setInv({ show_pharmacist: c })} />
          </div>
        )}
      </Section>
      <Section title="Tax configuration (GST)" icon={ReceiptText} section="tax" value={tax} onSaved={reload}>
        {(e) => (
          <div className="grid gap-4 sm:grid-cols-2">
            <Checkbox label="Selling prices (MRP) include GST" description="Standard for Indian pharmacies. If off, GST is added on top of the price." checked={tax.prices_include_gst} onChange={(c) => setTax({ prices_include_gst: c })} />
            <Field label="Supply type" hint="Intra-state splits GST into CGST + SGST; inter-state uses IGST">
              <Select value={tax.supply_type} onChange={(x) => setTax({ supply_type: x.target.value })}><option value="intra">Intra-state (CGST + SGST)</option><option value="inter">Inter-state (IGST)</option></Select>
            </Field>
            <Field label="Default GST rate for new medicines" error={e.default_gst_rate}>
              <Select value={tax.default_gst_rate} onChange={(x) => setTax({ default_gst_rate: Number(x.target.value) })}>{[0, 5, 12, 18, 28].map((r) => <option key={r} value={r}>{r}%</option>)}</Select>
            </Field>
          </div>
        )}
      </Section>
    </div>
  );
}

function SalesRulesTab({ settings, reload }) {
  const [v, set] = useSection(settings, 'sales');
  const toggleSch = (s, on) => set({ prescription_required_schedules: on ? [...new Set([...v.prescription_required_schedules, s])] : v.prescription_required_schedules.filter((x) => x !== s) });
  return (
    <Section title="Billing rules" subtitle="Applied to every sale on the server — cannot be bypassed from the screen" icon={ShieldCheck} section="sales" value={v} onSaved={reload}>
      {(e) => (
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Maximum discount per item (%)" error={e.max_discount_percent}><Input type="number" min="0" max="100" value={v.max_discount_percent} onChange={(x) => set({ max_discount_percent: x.target.value })} /></Field>
          <Field label="Safety margin before expiry (days)" error={e.block_days_before_expiry} hint="0 = batches can be sold until the day before expiry. E.g. 30 blocks batches expiring within 30 days."><Input type="number" min="0" value={v.block_days_before_expiry} onChange={(x) => set({ block_days_before_expiry: x.target.value })} /></Field>
          <div className="sm:col-span-2">
            <p className="label">Require patient & prescribing doctor for</p>
            <div className="flex flex-wrap gap-4">{['G', 'H', 'H1', 'X'].map((s) => <Checkbox key={s} label={`Schedule ${s}`} checked={v.prescription_required_schedules.includes(s)} onChange={(c) => toggleSch(s, c)} />)}</div>
          </div>
        </div>
      )}
    </Section>
  );
}

function AlertsTab({ settings, reload }) {
  const [exp, setExp] = useSection(settings, 'expiry');
  const [al, setAl] = useSection(settings, 'alerts');
  return (
    <div className="space-y-5">
      <Section title="Expiry alert settings" subtitle="Expiry categories shown on the Expiry page and dashboard" icon={CalendarClock} section="expiry" value={exp} onSaved={reload}>
        {(e) => (
          <div className="space-y-4">
            <div>
              <p className="label">Expiry periods (days)</p>
              <div className="flex flex-wrap items-center gap-2">
                {exp.windows.map((w, i) => (
                  <div key={i} className="flex items-center gap-1 rounded-xl bg-slate-50 p-1 ring-1 ring-slate-200">
                    <Input type="number" min="1" max="730" value={w} className="h-8 w-20" onChange={(x) => setExp({ windows: exp.windows.map((y, j) => (j === i ? Number(x.target.value) : y)) })} aria-label={`Period ${i + 1}`} />
                    <button type="button" disabled={exp.windows.length <= 1} onClick={() => setExp({ windows: exp.windows.filter((_, j) => j !== i) })} className="rounded p-1 text-slate-400 hover:text-red-600 disabled:opacity-30" aria-label="Remove period"><X className="size-4" /></button>
                  </div>
                ))}
                {exp.windows.length < 6 && <Button size="sm" variant="soft" icon={Plus} onClick={() => setExp({ windows: [...exp.windows, Math.max(...exp.windows) + 30] })}>Add period</Button>}
              </div>
              {e.windows && <p className="mt-1 text-xs text-red-600">{e.windows}</p>}
              <p className="mt-1 text-xs text-slate-400">Default 30 / 60 / 90. "Already expired" is always shown separately.</p>
            </div>
            <Field label="Create expiry notifications for batches expiring within (days)" error={e.notify_within_days} className="max-w-xs"><Input type="number" min="1" value={exp.notify_within_days} onChange={(x) => setExp({ notify_within_days: x.target.value })} /></Field>
          </div>
        )}
      </Section>
      <Section title="Stock alert thresholds" icon={CalendarClock} section="alerts" value={al} onSaved={reload}>
        {(e) => (
          <Field label="Default minimum stock for new medicines" error={e.default_min_stock} hint="Each medicine has its own minimum; this pre-fills new ones. Low-stock alerts fire at or below that level." className="max-w-sm">
            <Input type="number" min="0" value={al.default_min_stock} onChange={(x) => setAl({ default_min_stock: x.target.value })} />
          </Field>
        )}
      </Section>
    </div>
  );
}

function PermissionsTab({ settings, catalog, reload }) {
  const [v, setV] = useState(settings.permissions);
  useEffect(() => setV(settings.permissions), [settings]);
  const toggle = (role, p, on) => setV((s) => ({ ...s, [role]: on ? [...new Set([...s[role], p])] : s[role].filter((x) => x !== p) }));
  return (
    <Section title="Role permissions" subtitle="Admins always have every permission. Changes apply immediately to signed-in users." icon={Lock} section="permissions" value={v} onSaved={reload}>
      {() => (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead><tr className="border-b border-slate-200"><th className="th">Permission</th><th className="th text-center">Admin</th><th className="th text-center">Pharmacist</th><th className="th text-center">Staff</th></tr></thead>
            <tbody className="divide-y divide-slate-100">
              {Object.entries(catalog).map(([p, label]) => (
                <tr key={p}>
                  <td className="td"><p className="font-medium text-slate-700">{label}</p><p className="font-mono text-[11px] text-slate-400">{p}</p></td>
                  <td className="td text-center"><input type="checkbox" checked disabled className="size-4 accent-brand-700" aria-label={`Admin: ${label}`} /></td>
                  {['pharmacist', 'staff'].map((r) => (
                    <td key={r} className="td text-center"><input type="checkbox" className="size-4 accent-brand-700" checked={v[r].includes(p)} onChange={(e) => toggle(r, p, e.target.checked)} aria-label={`${r}: ${label}`} /></td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Section>
  );
}

function BackupTab({ settings, reload, canSettings }) {
  const toast = useToast();
  const confirm = useConfirm();
  const { data, reload: reloadFiles } = useFetch('/backup');
  const [cfg, setCfg] = useSection(settings, 'backup');
  const [file, setFile] = useState(null);
  const [busy, setBusy] = useState(false);
  const runNow = async () => { setBusy(true); try { const r = await api('/backup/run', { method: 'POST' }); toast.success(`Backup saved: ${r.file}`); reloadFiles(); } catch (e) { toast.error(e.message); } finally { setBusy(false); } };
  const restore = async () => {
    const typed = await confirm({ title: 'Restore from backup?', message: 'ALL current data (medicines, stock, sales, users, settings) will be replaced with the backup. A safety copy of the current data is saved first. Type RESTORE to continue.', input: 'Type RESTORE', inputRequired: true, confirmLabel: 'Restore', danger: true });
    if (typed !== 'RESTORE') { if (typed) toast.error('Restore cancelled — you must type RESTORE'); return; }
    const fd = new FormData(); fd.append('file', file); fd.append('confirm', 'RESTORE');
    setBusy(true);
    try { const r = await api('/backup/restore', { method: 'POST', body: fd }); toast.success(`Restored. Safety copy: ${r.safety_copy}`); setTimeout(() => window.location.reload(), 1200); }
    catch (e) { toast.error(e.message); } finally { setBusy(false); }
  };
  return (
    <div className="space-y-5">
      <Card>
        <CardHeader title="Backup now" subtitle="A backup contains every table, including user accounts (password hashes). Store it securely." icon={DatabaseBackup} />
        <div className="flex flex-wrap items-center gap-2 p-5">
          <Button icon={Download} onClick={() => download('/backup/download').catch((e) => toast.error(e.message))}>Download full backup</Button>
          <Button variant="secondary" icon={HardDriveDownload} onClick={runNow} loading={busy}>Save backup on server</Button>
          <p className="text-xs text-slate-500">Last backup: {data?.last_backup ? `${dateTime(data.last_backup)} (${relTime(data.last_backup)})` : 'never'} · folder <span className="font-mono">{data?.directory}</span></p>
        </div>
        {data?.files?.length > 0 && (
          <div className="border-t border-slate-100">
            <Table rows={data.files} rowKey="name" dense columns={[
              { key: 'n', label: 'File', render: (f) => <span className="font-mono text-xs">{f.name}</span> },
              { key: 's', label: 'Size', align: 'right', render: (f) => `${(f.size / 1024).toFixed(0)} KB` },
              { key: 'c', label: 'Created', render: (f) => <span className="text-xs">{dateTime(f.created_at)}</span> },
              { key: 'a', label: '', align: 'right', render: (f) => <Button size="sm" variant="ghost" icon={Download} onClick={() => download(`/backup/files/${encodeURIComponent(f.name)}`).catch((e) => toast.error(e.message))}>Download</Button> },
            ]} />
          </div>
        )}
      </Card>
      {canSettings && (
        <Section title="Automatic backups" subtitle="Runs in the background while the server is running; old files are pruned" icon={DatabaseBackup} section="backup" value={cfg} onSaved={reload}>
          {(e) => (
            <div className="grid gap-4 sm:grid-cols-3">
              <Checkbox label="Enable automatic backups" checked={cfg.auto_enabled} onChange={(c) => setCfg({ auto_enabled: c })} />
              <Field label="Every (hours)" error={e.interval_hours}><Input type="number" min="1" value={cfg.interval_hours} onChange={(x) => setCfg({ interval_hours: x.target.value })} /></Field>
              <Field label="Keep last (files)" error={e.retention}><Input type="number" min="1" value={cfg.retention} onChange={(x) => setCfg({ retention: x.target.value })} /></Field>
            </div>
          )}
        </Section>
      )}
      <Card>
        <CardHeader title="Restore" subtitle="Replace all data with a backup file" icon={Upload} />
        <div className="space-y-3 p-5">
          <Alert tone="red">Restoring overwrites everything. A safety copy of the current data is saved automatically before restoring.</Alert>
          <div className="flex flex-wrap items-center gap-2">
            <input type="file" accept="application/json,.json" onChange={(e) => setFile(e.target.files?.[0] || null)} className="text-sm file:mr-3 file:rounded-lg file:border-0 file:bg-brand-50 file:px-3 file:py-2 file:text-sm file:font-semibold file:text-brand-700" />
            <Button variant="danger" icon={Upload} disabled={!file} loading={busy} onClick={restore}>Restore backup</Button>
          </div>
        </div>
      </Card>
    </div>
  );
}

function AuditTab() {
  const [q, setQ] = useState('');
  const dq = useDebounced(q);
  const [entity, setEntity] = useState('');
  const [page, setPage] = useState(1);
  useEffect(() => setPage(1), [dq, entity]);
  const { data, error, loading } = useFetch('/audit', { q: dq, entity, page });
  return (
    <Card>
      <CardHeader title="Audit log" subtitle="Who changed what, and when — for every important inventory, sales and admin operation" icon={ScrollText} />
      <div className="flex flex-col gap-2 border-b border-slate-100 p-4 sm:flex-row">
        <SearchInput value={q} onChange={setQ} placeholder="Search action, user or details" className="sm:max-w-sm sm:flex-1" />
        <Select value={entity} onChange={(e) => setEntity(e.target.value)} className="sm:w-48" aria-label="Entity">
          <option value="">All records</option>{['medicine', 'batch', 'sale', 'purchase', 'supplier', 'user', 'settings', 'backup', 'auth'].map((x) => <option key={x}>{x}</option>)}
        </Select>
      </div>
      <ErrorState error={error} />
      {loading && !data ? <Loading /> : data && <>
        <Table rows={data.rows} dense columns={[
          { key: 'w', label: 'When', render: (r) => <span className="whitespace-nowrap text-xs">{dateTime(r.created_at)}</span> },
          { key: 'u', label: 'User', render: (r) => <span className="text-xs font-medium">{r.user_name}</span> },
          { key: 'a', label: 'Action', render: (r) => <Badge tone={r.action.includes('delete') || r.action.includes('cancel') || r.action.includes('failed') ? 'red' : r.action === 'create' ? 'green' : 'blue'}>{r.action.replace(/_/g, ' ')}</Badge> },
          { key: 'e', label: 'Record', render: (r) => <span className="text-xs">{r.entity}{r.entity_id ? ` #${r.entity_id}` : ''}</span> },
          { key: 'd', label: 'Details', hideOn: 'md', render: (r) => <code className="line-clamp-2 max-w-xl break-all text-[11px] text-slate-500">{r.details ? JSON.stringify(r.details) : ''}</code> },
          { key: 'ip', label: 'IP', hideOn: 'xl', render: (r) => <span className="font-mono text-[11px] text-slate-400">{r.ip}</span> },
        ]} />
        <Pagination page={data.page} pageSize={data.pageSize} total={data.total} onChange={setPage} />
      </>}
    </Card>
  );
}

export default function SettingsPage() {
  const { can } = useAuth();
  const [params, setParams] = useSearchParams();
  const canSettings = can('settings.manage');
  const { data, error, loading, reload } = useFetch('/settings', null, { enabled: canSettings, topics: ['settings'] });
  const tabs = [
    canSettings && { key: 'shop', label: 'Pharmacy', icon: Store },
    canSettings && { key: 'invoice', label: 'Invoice & GST', icon: ReceiptText },
    canSettings && { key: 'sales', label: 'Billing rules', icon: ShieldCheck },
    canSettings && { key: 'alerts', label: 'Alerts & expiry', icon: CalendarClock },
    canSettings && can('users.manage') && { key: 'permissions', label: 'User permissions', icon: Lock },
    can('backup.manage') && { key: 'backup', label: 'Backup & restore', icon: DatabaseBackup },
    can('audit.view') && { key: 'audit', label: 'Audit log', icon: ScrollText },
  ].filter(Boolean);
  const tab = tabs.some((t) => t.key === params.get('tab')) ? params.get('tab') : tabs[0]?.key;
  const needsSettings = !['audit'].includes(tab) && canSettings;
  return (
    <div className="space-y-5">
      <PageHeader title="Settings" subtitle="Shop details, tax, alerts, permissions and data protection" icon={SettingsIcon} />
      <Tabs value={tab} onChange={(k) => setParams({ tab: k })} tabs={tabs} className={cx('w-full sm:w-fit')} />
      {needsSettings && error && <ErrorState error={error} onRetry={reload} />}
      {needsSettings && loading && !data ? <Loading /> : (
        <>
          {tab === 'shop' && data && <ShopTab settings={data.settings} reload={reload} />}
          {tab === 'invoice' && data && <InvoiceTaxTab settings={data.settings} reload={reload} />}
          {tab === 'sales' && data && <SalesRulesTab settings={data.settings} reload={reload} />}
          {tab === 'alerts' && data && <AlertsTab settings={data.settings} reload={reload} />}
          {tab === 'permissions' && data && <PermissionsTab settings={data.settings} catalog={data.permissions} reload={reload} />}
          {tab === 'backup' && <BackupTab settings={data?.settings || { backup: {} }} reload={reload} canSettings={canSettings} />}
          {tab === 'audit' && <AuditTab />}
        </>
      )}
    </div>
  );
}
