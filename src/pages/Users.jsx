import { useEffect, useState } from 'react';
import { Users as UsersIcon, Plus, KeyRound, Pencil, ShieldCheck } from 'lucide-react';
import { api } from '../lib/api.js';
import { useAuth, useFetch } from '../lib/app-state.jsx';
import { dateTime, relTime, ROLE_LABELS } from '../lib/format.js';
import { PageHeader, Card, Button, Table, Badge, Loading, ErrorState, Modal, Field, Input, PasswordInput, Select, Alert, useForm, useToast, Checkbox, IconButton } from '../components/ui.jsx';

const ROLE_INFO = {
  admin: 'Complete access: users, permissions, inventory, financial reports, suppliers and purchases.',
  pharmacist: 'Inventory, billing, expiry checks and authorised stock updates (configurable in Settings → Permissions).',
  staff: 'Search medicines, view stock and perform assigned inventory operations.',
};

function UserForm({ open, onClose, user, onSaved }) {
  const toast = useToast();
  const f = useForm({});
  useEffect(() => {
    if (open) { f.setValues(user ? { name: user.name, username: user.username, role: user.role, is_active: user.is_active } : { name: '', username: '', role: 'staff', password: '' }); f.setErrors({}); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, user]);
  const save = () => f.submit(async (v) => {
    if (user) await api(`/users/${user.id}`, { method: 'PUT', body: v });
    else await api('/users', { method: 'POST', body: v });
    toast.success(user ? 'User updated' : 'User created — they must set a new password at first login');
    onSaved(); onClose();
  }).catch(() => {});
  return (
    <Modal open={open} onClose={onClose} title={user ? 'Edit user' : 'Add user'} size="sm"
      footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button onClick={save} loading={f.submitting}>{user ? 'Save' : 'Create user'}</Button></>}>
      <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); save(); }}>
        {f.errors._form && <Alert tone="red">{f.errors._form}</Alert>}
        <Field label="Full name" required error={f.errors.name}><Input {...f.bind('name')} /></Field>
        <Field label="Username" required error={f.errors.username} hint="3–32 letters and numbers only."><Input autoComplete="username" {...f.bind('username')} /></Field>
        <Field label="Role" error={f.errors.role} hint={ROLE_INFO[f.values.role]}>
          <Select {...f.bind('role')}><option value="admin">Admin</option><option value="pharmacist">Pharmacist</option><option value="staff">Staff</option></Select>
        </Field>
        {!user && <Field label="Temporary password" required error={f.errors.password} hint="8+ characters with a letter and a number. The user changes it at first login."><PasswordInput autoComplete="new-password" {...f.bind('password')} /></Field>}
        {user && <Checkbox label="Account active" description={user.registration_pending ? 'Activate this account to approve the pending signup' : 'Inactive users cannot sign in'} checked={f.values.is_active} onChange={(v) => f.set('is_active', v)} />}
        <button type="submit" className="hidden" />
      </form>
    </Modal>
  );
}

function ResetPassword({ user, onClose }) {
  const toast = useToast();
  const f = useForm({ password: '' });
  useEffect(() => { f.setValues({ password: '' }); f.setErrors({}); /* eslint-disable-next-line */ }, [user]);
  const save = () => f.submit(async (v) => { await api(`/users/${user.id}/reset-password`, { method: 'POST', body: v }); toast.success('Password reset'); onClose(); }).catch(() => {});
  return (
    <Modal open={!!user} onClose={onClose} title={`Reset password for ${user?.name}`} size="sm"
      footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button onClick={save} loading={f.submitting}>Reset password</Button></>}>
      {f.errors._form && <Alert tone="red" className="mb-3">{f.errors._form}</Alert>}
      <Field label="New temporary password" error={f.errors.password} hint="They will be asked to change it at next login."><PasswordInput autoComplete="new-password" {...f.bind('password')} /></Field>
    </Modal>
  );
}

export default function UsersPage() {
  const { user: me } = useAuth();
  const { data, error, loading, reload } = useFetch('/users');
  const [form, setForm] = useState(null);
  const [reset, setReset] = useState(null);
  return (
    <div className="space-y-5">
      <PageHeader title="User Management" subtitle="Accounts and roles. Fine-tune what each role can do in Settings → Permissions." icon={UsersIcon}
        actions={<Button icon={Plus} onClick={() => setForm({})}>Add user</Button>} />
      <div className="grid gap-3 md:grid-cols-3">
        {Object.entries(ROLE_INFO).map(([r, t]) => (
          <Card key={r} className="p-4"><p className="flex items-center gap-2 text-sm font-semibold"><ShieldCheck className="size-4 text-mint-600" />{ROLE_LABELS[r]}</p><p className="mt-1 text-xs text-slate-500">{t}</p></Card>
        ))}
      </div>
      <Card>
        <ErrorState error={error} onRetry={reload} />
        {loading && !data ? <Loading /> : data && (
          <Table rows={data} columns={[
            { key: 'n', label: 'Name', render: (u) => <div><p className="font-semibold">{u.name}{u.id === me.id && <span className="ml-1 text-xs text-slate-400">(you)</span>}</p><p className="text-xs text-slate-500">@{u.username}</p></div> },
            { key: 'r', label: 'Role', render: (u) => <Badge tone={u.role === 'admin' ? 'violet' : u.role === 'pharmacist' ? 'blue' : 'slate'}>{ROLE_LABELS[u.role]}</Badge> },
            { key: 's', label: 'Status', render: (u) => (u.registration_pending ? <Badge tone="amber">Awaiting approval</Badge> : u.is_active ? <Badge tone="green">Active</Badge> : <Badge tone="red">Disabled</Badge>) },
            { key: 'p', label: 'Password', hideOn: 'md', render: (u) => (u.must_change_password ? <Badge tone="amber">Temporary</Badge> : <span className="text-xs text-slate-500">Set</span>) },
            { key: 'l', label: 'Last login', hideOn: 'sm', render: (u) => <span className="text-xs" title={u.last_login_at ? dateTime(u.last_login_at) : ''}>{u.last_login_at ? relTime(u.last_login_at) : 'Never'}</span> },
            { key: 'c', label: 'Created', hideOn: 'lg', render: (u) => <span className="text-xs">{dateTime(u.created_at)}</span> },
            { key: 'a', label: '', align: 'right', render: (u) => <div className="flex justify-end gap-1"><IconButton icon={KeyRound} label="Reset password" onClick={() => setReset(u)} /><IconButton icon={Pencil} label="Edit" onClick={() => setForm({ user: u })} /></div> },
          ]} />
        )}
      </Card>
      <UserForm open={!!form} user={form?.user} onClose={() => setForm(null)} onSaved={reload} />
      <ResetPassword user={reset} onClose={() => setReset(null)} />
    </div>
  );
}
