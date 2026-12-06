import { useEffect, useState } from 'react';
import { ShieldCheck, CalendarClock, Boxes, ReceiptIndianRupee, LogIn } from 'lucide-react';
import { api } from '../lib/api.js';
import { useAuth } from '../lib/app-state.jsx';
import { Button, Field, Input, PasswordInput, Alert, useForm } from '../components/ui.jsx';

export default function Login() {
  const { refresh } = useAuth();
  const [setupRequired, setSetupRequired] = useState(false);
  const [screen, setScreen] = useState('login');
  const f = useForm({ username: '', password: '' });
  const registration = useForm({ username: '', password: '' });
  useEffect(() => {
    api('/health').then((h) => {
      setSetupRequired(h.setupRequired);
      if (h.setupRequired) setScreen('setup');
    }).catch(() => {});
  }, []);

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
      const result = await api('/auth/register', {
        method: 'POST',
        body: v,
      });
      if (result.ok) await refresh();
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
              [ReceiptIndianRupee, 'GST invoices with CGST/SGST split, PDF download'], [ShieldCheck, 'Owner account security and a full audit trail']].map(([I, t]) => (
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
          {screen === 'login' && !setupRequired && <>
            <h2 className="text-2xl font-bold tracking-tight text-slate-900">Sign in</h2>
            <p className="mt-1 text-sm text-slate-500">Sign in to your MediShop account.</p>
            <form className="mt-6 space-y-4" onSubmit={submit}>
              {f.errors._form && <Alert tone="red">{f.errors._form}</Alert>}
              <Field label="Username" error={f.errors.username}><Input autoComplete="username" autoFocus {...f.bind('username')} /></Field>
              <Field label="Password" error={f.errors.password}><PasswordInput autoComplete="current-password" {...f.bind('password')} /></Field>
              <button type="button" className="text-sm font-medium text-brand-700 hover:text-brand-900" onClick={() => setScreen('forgot')}>Forgot password?</button>
              <Button type="submit" size="lg" icon={LogIn} className="w-full" loading={f.submitting}>Sign in</Button>
            </form>
            <p className="mt-5 text-center text-sm text-slate-600">
              Need an account? <button type="button" className="font-semibold text-brand-700 hover:text-brand-900" onClick={() => setScreen('register')}>Create one</button>
            </p>
          </>}
          {screen === 'setup' && setupRequired && <>
            <h2 className="text-2xl font-bold tracking-tight text-slate-900">Create your owner account</h2>
            <p className="mt-1 text-sm text-slate-500">This will be the owner account. Other people can register with limited access later.</p>
            <form className="mt-6 space-y-4" onSubmit={register}>
              {registration.errors._form && <Alert tone="red">{registration.errors._form}</Alert>}
              <Field label="Username" required error={registration.errors.username} hint="3–32 letters and numbers only."><Input autoComplete="username" autoFocus {...registration.bind('username')} /></Field>
              <Field label="Password" required error={registration.errors.password} hint="At least 8 characters, with a letter and a number.">
                <PasswordInput autoComplete="new-password" {...registration.bind('password')} />
              </Field>
              <Button type="submit" size="lg" className="w-full" loading={registration.submitting}>Create account</Button>
            </form>
          </>}
          {screen === 'register' && !setupRequired && <>
            <h2 className="text-2xl font-bold tracking-tight text-slate-900">Create an account</h2>
            <p className="mt-1 text-sm text-slate-500">No approval needed. New accounts can view medicines, stock and expiry information.</p>
            <form className="mt-6 space-y-4" onSubmit={register}>
              {registration.errors._form && <Alert tone="red">{registration.errors._form}</Alert>}
              <Field label="Username" required error={registration.errors.username} hint="3–32 letters and numbers only."><Input autoComplete="username" autoFocus {...registration.bind('username')} /></Field>
              <Field label="Password" required error={registration.errors.password} hint="At least 8 characters, with a letter and a number.">
                <PasswordInput autoComplete="new-password" {...registration.bind('password')} />
              </Field>
              <Button type="submit" size="lg" className="w-full" loading={registration.submitting}>Register</Button>
            </form>
            <button type="button" className="mt-5 w-full text-center text-sm font-medium text-brand-700 hover:text-brand-900" onClick={() => setScreen('login')}>Already have an account? Sign in</button>
          </>}
          {screen === 'forgot' && <>
            <h2 className="text-2xl font-bold tracking-tight text-slate-900">Forgot password?</h2>
            <p className="mt-2 text-sm leading-6 text-slate-600">There is no self-service password reset. Contact the person who manages your hosting service for help restoring access.</p>
            <Button variant="secondary" className="mt-6 w-full" onClick={() => setScreen('login')}>Back to sign in</Button>
          </>}
        </div>
      </div>
    </div>
  );
}
