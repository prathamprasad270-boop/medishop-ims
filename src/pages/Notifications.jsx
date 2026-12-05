import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Bell, CheckCheck, X } from 'lucide-react';
import { api } from '../lib/api.js';
import { useFetch } from '../lib/app-state.jsx';
import { dateTime, relTime } from '../lib/format.js';
import { PageHeader, Card, Button, Tabs, Loading, EmptyState, Badge, cx, IconButton } from '../components/ui.jsx';
import { SEVERITY_ICON, SEVERITY_TONE } from '../components/Layout.jsx';

const TYPE_LABEL = { low_stock: 'Low stock', out_of_stock: 'Out of stock', expiring: 'Upcoming expiry', expired: 'Expired batch', purchase: 'Purchase', inventory: 'Inventory update' };

export default function Notifications() {
  const [filter, setFilter] = useState('open');
  const [type, setType] = useState('');
  const { data, reload } = useFetch('/notifications', { filter }, { topics: ['notifications', 'inventory', 'purchases'] });
  const rows = (data?.rows || []).filter((n) => !type || n.type === type);
  const counts = {};
  (data?.rows || []).forEach((n) => { counts[n.type] = (counts[n.type] || 0) + 1; });
  const act = async (path) => { await api(path, { method: 'POST' }); reload(); };
  return (
    <div className="space-y-5">
      <PageHeader title="Notification center" subtitle="Stock and expiry alerts clear themselves automatically once the issue is resolved" icon={Bell}
        actions={<Button variant="secondary" icon={CheckCheck} onClick={() => act('/notifications/read-all')}>Mark all read</Button>} />
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <Tabs value={filter} onChange={setFilter} tabs={[{ key: 'open', label: 'Open', count: data?.counts.open }, { key: 'unread', label: 'Unread', count: data?.counts.unread }, { key: 'all', label: 'All (incl. resolved)' }]} />
        <div className="flex flex-wrap gap-1">
          <button onClick={() => setType('')} className={cx('rounded-full px-2.5 py-1 text-xs font-medium', !type ? 'bg-brand-700 text-white' : 'bg-white text-slate-600 ring-1 ring-slate-200')}>All types</button>
          {Object.entries(TYPE_LABEL).map(([k, v]) => counts[k] ? (
            <button key={k} onClick={() => setType(k)} className={cx('rounded-full px-2.5 py-1 text-xs font-medium', type === k ? 'bg-brand-700 text-white' : 'bg-white text-slate-600 ring-1 ring-slate-200')}>{v} · {counts[k]}</button>
          ) : null)}
        </div>
      </div>
      <Card>
        {!data ? <Loading /> : (
          <div className="divide-y divide-slate-100">
            {rows.map((n) => {
              const Icon = SEVERITY_ICON[n.severity];
              return (
                <div key={n.id} className={cx('flex gap-3 px-5 py-3.5', !n.is_read && !n.resolved_at && 'bg-brand-50/40', n.resolved_at && 'opacity-60')}>
                  <span className={cx('flex size-9 shrink-0 items-center justify-center rounded-xl', SEVERITY_TONE[n.severity])}><Icon className="size-4" /></span>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="text-sm font-semibold text-slate-800">{n.title}</p>
                      <Badge tone={n.severity === 'critical' ? 'red' : n.severity === 'warning' ? 'amber' : 'blue'}>{TYPE_LABEL[n.type] || n.type}</Badge>
                      {n.resolved_at && <Badge tone="green">Resolved</Badge>}
                    </div>
                    <p className="text-sm text-slate-600">{n.message}</p>
                    <p className="mt-0.5 text-xs text-slate-400" title={dateTime(n.created_at)}>{relTime(n.created_at)}{n.link && <> · <Link to={n.link} className="link" onClick={() => !n.is_read && act(`/notifications/${n.id}/read`)}>Open</Link></>}</p>
                  </div>
                  <div className="flex items-start gap-1">
                    {!n.is_read && !n.resolved_at && <IconButton icon={CheckCheck} label="Mark read" onClick={() => act(`/notifications/${n.id}/read`)} />}
                    {!n.alert_key && !n.resolved_at && <IconButton icon={X} label="Dismiss" onClick={() => act(`/notifications/${n.id}/dismiss`)} />}
                  </div>
                </div>
              );
            })}
            {!rows.length && <EmptyState icon={Bell} title="No notifications here" />}
          </div>
        )}
      </Card>
    </div>
  );
}
