import { Navigate, Route, Routes } from 'react-router-dom';
import { ShieldAlert } from 'lucide-react';
import { useAuth } from './lib/app-state.jsx';
import Layout from './components/Layout.jsx';
import { Loading, EmptyState, Button } from './components/ui.jsx';
import Login from './pages/Login.jsx';
import Dashboard from './pages/Dashboard.jsx';
import Medicines from './pages/Medicines.jsx';
import MedicineDetail from './pages/MedicineDetail.jsx';
import Stock from './pages/Stock.jsx';
import Expiry from './pages/Expiry.jsx';
import Sales from './pages/Sales.jsx';
import Billing from './pages/Billing.jsx';
import Invoice from './pages/Invoice.jsx';
import Purchases from './pages/Purchases.jsx';
import PurchaseEditor from './pages/PurchaseEditor.jsx';
import PurchaseDetail from './pages/PurchaseDetail.jsx';
import Suppliers from './pages/Suppliers.jsx';
import SupplierDetail from './pages/SupplierDetail.jsx';
import Reports from './pages/Reports.jsx';
import UsersPage from './pages/Users.jsx';
import SettingsPage from './pages/Settings.jsx';
import Notifications from './pages/Notifications.jsx';

function Guard({ perms, children }) {
  const { can } = useAuth();
  if (perms && !can(...perms)) {
    return (
      <EmptyState icon={ShieldAlert} title="You don't have access to this page" action={<Button variant="secondary" onClick={() => history.back()}>Go back</Button>}>
        Your role does not include this permission. Ask an administrator if you need it.
      </EmptyState>
    );
  }
  return children;
}

export default function App() {
  const { loading, user } = useAuth();
  if (loading) return <div className="flex min-h-screen items-center justify-center"><Loading label="Starting MediShop…" /></div>;
  if (!user) return <Routes><Route path="*" element={<Login />} /></Routes>;
  const g = (perms, el) => <Guard perms={perms}>{el}</Guard>;
  return (
    <Routes>
      <Route path="/invoice/:id" element={g(['sales.view', 'sales.create'], <Invoice />)} />
      <Route element={<Layout />}>
        <Route index element={<Dashboard />} />
        <Route path="medicines" element={g(['inventory.view'], <Medicines />)} />
        <Route path="medicines/:id" element={g(['inventory.view', 'stock.view'], <MedicineDetail />)} />
        <Route path="stock" element={g(['stock.view'], <Stock />)} />
        <Route path="expiry" element={g(['expiry.view'], <Expiry />)} />
        <Route path="sales" element={g(['sales.view', 'sales.create'], <Sales />)} />
        <Route path="sales/new" element={g(['sales.create'], <Billing />)} />
        <Route path="purchases" element={g(['purchases.view'], <Purchases />)} />
        <Route path="purchases/new" element={g(['purchases.manage'], <PurchaseEditor />)} />
        <Route path="purchases/:id/edit" element={g(['purchases.manage'], <PurchaseEditor />)} />
        <Route path="purchases/:id" element={g(['purchases.view'], <PurchaseDetail />)} />
        <Route path="suppliers" element={g(['suppliers.view'], <Suppliers />)} />
        <Route path="suppliers/:id" element={g(['suppliers.view'], <SupplierDetail />)} />
        <Route path="reports" element={g(['reports.view', 'reports.financial'], <Reports />)} />
        <Route path="users" element={g(['users.manage'], <UsersPage />)} />
        <Route path="settings" element={g(['settings.manage', 'audit.view', 'backup.manage'], <SettingsPage />)} />
        <Route path="notifications" element={<Notifications />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  );
}
