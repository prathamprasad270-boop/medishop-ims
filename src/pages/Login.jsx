import { useEffect, useState } from 'react';
import { ShieldCheck, CalendarClock, Boxes, ReceiptIndianRupee, LogIn, FlaskConical, UserPlus } from 'lucide-react';
import { api } from '../lib/api.js';
import { useAuth } from '../lib/app-state.jsx';
import { Button, Field, Input, PasswordInput, Alert, useForm } from '../components/ui.jsx';

const DEMO = [
  ['Admin', 'admin@demo.pharmacy', 'Admin@123'],
  ['Pharmacist', 'pharmacist@demo.pharmacy', 'Pharma@123'],
  ['Staff', 'staff@demo.pharmacy', 'Staff@123'],
];

export default function Login() {
  const { refresh } = useAuth();
  const [mode, setMode] = useState(null);
  const [screen, setScreen] = useState('login');
  const [notice, setNotice] = useState('');
  const f = useForm({ email: '', password: '' });
  const registration = useForm({ name: '', email: '', password: '', confirm: '' });
  useEffect(() => { api('/health').then((h) => setMode(h.mode)).catch(() => {}); }, []);

  const submit = (e) => {
    e?.preventDefault();
    f.submit(async (v) => {
      await api('/auth/login', { method: 'POST', body: v });
      await refresh();
    }).catch(() => {});
  };

  const register = (e) => {
    e?.preventDefault();
    registration.submit(async (v) => {
      if (v.password !== v.confirm) {
        const error = new Error('Passwords do not match');
        error.details = { fields: { confirm: 'Passwords do not match' } };
        throw error;
      }
      const result = await api('/auth/register', {
        method: 'POST',
        body: { name: v.name, email: v.email, password: v.password },
      });
      f.setValues({ email: v.email, password: '' });
      registration.setValues({ name: '', email: '', password: '', confirm: '' });
      setNotice(result.message);
      setScreen('login');
    }).catch(() => {});
  };

  return (
    <div className="grid min-h-screen lg:grid-cols-[1.05fr_1fr]">
      <div className="relative hidden overflow-hidden bg-brand-900 p-12 text-white lg:flex lg:flex-col">
        <div className="absolute -right-24 -top-24 size-96 rounded-full bg-brand-700/50" />
        <div className="absolute -bottom-32 -left-16 size-96 rounded-full bg-mint-500/15" />
        <div className="relative flex items-center gap-3">
          <span className="flex size-11 items-center justify-center rounded-2xl bg-white/10 ring-1 ring-white/20">
            <svg viewBox="0 0 32 32" className="size-7"><path d="M13 6h6v7h7v6h-7v7h-6v-7H6v-6h7z" fill="#fff" /><circle cx="24.5" cy="24.5" r="4.5" fill="#34d399" /></svg>
          </span>
          <span className="text-lg font-bold">MediShop IMS</span>
        </div>
        <div className="relative mt-auto max-w-md">
          <h1 className="text-3xl font-bold leading-tight">Every strip, every batch, every expiry — accounted for.</h1>
          <p className="mt-3 text-brand-100/80">Replace registers and spreadsheets with batch-aware inventory, GST billing and automatic expiry tracking.</p>
          <ul className="mt-8 space-y-3 text-sm">
            {[[Boxes, 'Real-time stock with earliest-expiry-first deduction'], [CalendarClock, 'Expiry alerts at 30 / 60 / 90 days, expired stock blocked from sale'],
              [ReceiptIndianRupee, 'GST invoices with CGST/SGST split, PDF download'], [ShieldCheck, 'Role-based access and a full audit trail']].map(([I, t]) => (
              <li key={t} className="flex items-center gap-3"><span className="flex size-8 items-center justify-center rounded-lg bg-white/10"><I className="size-4 text-mint-200" /></span>{t}</li>
            ))}
          </ul>
        </div>
      </div>

      <div className="flex items-center justify-center p-6 sm:p-10">
        <div className="w-full max-w-sm">
          <div className="mb-8 lg:hidden">
            <span className="text-lg font-bold text-brand-800">MediShop IMS</span>
          </div>
          {screen === 'login' && <>
            <h2 className="text-2xl font-bold tracking-tight text-slate-900">Sign in</h2>
            <p className="mt-1 text-sm text-slate-500">Use your account or register for administrator approval.</p>
            <form className="mt-6 space-y-4" onSubmit={submit}>
              {notice && <Alert tone="green">{notice}</Alert>}
              {f.errors._form && <Alert tone="red">{f.errors._form}</Alert>}
              <Field label="Email" error={f.errors.email}><Input type="email" autoComplete="username" autoFocus {...f.bind('email')} /></Field>
              <Field label="Password" error={f.errors.password}><PasswordInput autoComplete="current-password" {...f.bind('password')} /></Field>
              <div className="flex items-center justify-between text-sm">
                <button type="button" className="font-medium text-brand-700 hover:text-brand-900" onClick={() => { setNotice(''); setScreen('forgot'); }}>Forgot password?</button>
                <button type="button" className="font-medium text-brand-700 hover:text-brand-900" onClick={() => { setNotice(''); setScreen('register'); }}>Create account</button>
              </div>
              <Button type="submit" size="lg" icon={LogIn} className="w-full" loading={f.submitting}>Sign in</Button>
            </form>
          </>}
          {screen === 'register' && <>
            <h2 className="text-2xl font-bold tracking-tight text-slate-900">Create an account</h2>
            <p className="mt-1 text-sm text-slate-500">New accounts are Staff accounts and require administrator approval.</p>
            <form className="mt-6 space-y-4" onSubmit={register}>
              {registration.errors._form && <Alert tone="red">{registration.errors._form}</Alert>}
              <Field label="Full name" required error={registration.errors.name}><Input autoComplete="name" autoFocus {...registration.bind('name')} /></Field>
              <Field label="Email" required error={registration.errors.email}><Input type="email" autoComplete="email" {...registration.bind('email')} /></Field>
              <Field label="Password" required error={registration.errors.password} hint="At least 8 characters, with a letter and a number.">
                <PasswordInput autoComplete="new-password" {...registration.bind('password')} />
              </Field>
              <Field label="Confirm password" required error={registration.errors.confirm}>
                <PasswordInput autoComplete="new-password" {...registration.bind('confirm')} />
              </Field>
              <Button type="submit" size="lg" icon={UserPlus} className="w-full" loading={registration.submitting}>Request account</Button>
              <p className="text-center text-sm text-slate-500">Already registered? <button type="button" className="font-medium text-brand-700 hover:text-brand-900" onClick={() => setScreen('login')}>Sign in</button></p>
            </form>
          </>}
          {screen === 'forgot' && <>
            <h2 className="text-2xl font-bold tracking-tight text-slate-900">Forgot password?</h2>
            <p className="mt-2 text-sm leading-6 text-slate-600">Password resets are handled by your pharmacy administrator. Contact them to request a temporary password. An admin can reset it from <span className="font-semibold">User Management → Reset password</span>; you’ll be asked to change it after signing in.</p>
            <Button variant="secondary" className="mt-6 w-full" onClick={() => setScreen('login')}>Back to sign in</Button>
          </>}
          {screen === 'login' && mode === 'demo' && (
            <div className="mt-8 rounded-xl border border-amber-200 bg-amber-50 p-4">
              <p className="flex items-center gap-1.5 text-xs font-semibold text-amber-900"><FlaskConical className="size-3.5" />Demo mode — sample accounts</p>
              <div className="mt-2 grid gap-1.5">
                {DEMO.map(([role, email, pw]) => (
                  <button key={email} type="button" onClick={() => f.setValues({ email, password: pw })}
                    className="flex items-center justify-between rounded-lg bg-white px-3 py-2 text-left text-xs ring-1 ring-amber-200 hover:ring-amber-400">
                    <span className="font-semibold text-slate-700">{role}</span><span className="text-slate-500">{email}</span>
                  </button>
                ))}
              </div>
              <p className="mt-2 text-[11px] text-amber-800">Click an account to fill the form, then sign in.</p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
