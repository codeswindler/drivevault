import { type ReactNode } from 'react';
import { QueryCache, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { motion } from 'framer-motion';
import { Loader2 } from 'lucide-react';
import { ErrorBoundary } from '@/components/error-boundary';
import { Toaster } from '@/components/ui/toaster';
import { TooltipProvider } from '@/components/ui/tooltip';
import { getGetMeQueryKey } from '@workspace/api-client-react';
import NotFound from '@/pages/not-found';
import Dashboard from '@/pages/dashboard';
import Customers from '@/pages/customers';
import CustomerDetail from '@/pages/customer-detail';
import Loans from '@/pages/loans';
import LoanDetail from '@/pages/loan-detail';
import Vehicles from '@/pages/vehicles';
import Payments from '@/pages/payments';
import Portal, { PortalPreview } from '@/pages/portal';
import Reports from '@/pages/reports';
import Audit from '@/pages/audit';
import Staff from '@/pages/staff';
import StaffPermissions from '@/pages/staff-permissions';
import SettingsPage from '@/pages/settings';
import Login from '@/pages/login';
import Signup from '@/pages/signup';
import Account from '@/pages/account';
import { AdminLayout, PortalLayout } from '@/components/shell';
import { AuthProvider, useAuth } from '@/lib/auth';
import { Route, Switch, useLocation, Router as WouterRouter } from 'wouter';

const queryClient: QueryClient = new QueryClient({
  defaultOptions: { queries: { staleTime: 15_000, refetchOnWindowFocus: false, retry: (count, err) => count < 2 && !isAuthError(err) } },
  queryCache: new QueryCache({
    // A 401 on any request means the session ended: re-check who is signed in, which shows the login page.
    onError: (err, query) => {
      if (isAuthError(err) && String(query.queryKey[0]) !== '/api/auth/me') {
        queryClient.invalidateQueries({ queryKey: getGetMeQueryKey() });
      }
    },
  }),
});

function isAuthError(err: unknown): boolean {
  const s = (err as { status?: number } | null)?.status;
  return s === 401;
}

function Page({ children }: { children: ReactNode }) {
  const [location] = useLocation();
  return (
    <ErrorBoundary resetKey={location}>
      <motion.div key={location} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.35, ease: [0.16, 1, 0.3, 1] }}>
        {children}
      </motion.div>
    </ErrorBoundary>
  );
}

function StaffApp() {
  const { can } = useAuth();
  return (
    <AdminLayout>
      <Page>
        <Switch>
          <Route path="/" component={Dashboard} />
          <Route path="/customers" component={Customers} />
          <Route path="/customers/:id/portal" component={PortalPreview} />
          <Route path="/customers/:id" component={CustomerDetail} />
          <Route path="/loans" component={Loans} />
          <Route path="/loans/:id" component={LoanDetail} />
          <Route path="/vehicles" component={Vehicles} />
          <Route path="/payments" component={Payments} />
          {can("reports.view") && <Route path="/reports" component={Reports} />}
          {can("audit.view") && <Route path="/audit" component={Audit} />}
          {can("staff.manage") && <Route path="/staff/:id/permissions" component={StaffPermissions} />}
          {can("staff.manage") && <Route path="/staff" component={Staff} />}
          {can("settings.manage") && <Route path="/settings" component={SettingsPage} />}
          <Route path="/account">{() => <Account />}</Route>
          <Route component={NotFound} />
        </Switch>
      </Page>
    </AdminLayout>
  );
}

function BorrowerApp() {
  return (
    <PortalLayout>
      <Page>
        <Switch>
          <Route path="/account">{() => <Account />}</Route>
          <Route component={Portal} />
        </Switch>
      </Page>
    </PortalLayout>
  );
}

function Gate() {
  const { user, loading, isStaff } = useAuth();
  if (loading) {
    return (
      <div className="min-h-[100dvh] grid place-items-center text-muted-foreground">
        <Loader2 className="h-6 w-6 animate-spin" />
      </div>
    );
  }
  if (!user) {
    return (
      <Switch>
        <Route path="/signup" component={Signup} />
        <Route component={Login} />
      </Switch>
    );
  }
  if (user.mustChangePassword) return <Account forced />;
  return isStaff ? <StaffApp /> : <BorrowerApp />;
}

function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        <AuthProvider>
          <WouterRouter base={import.meta.env.BASE_URL.replace(/\/$/, '')}>
            <Gate />
          </WouterRouter>
        </AuthProvider>
        <Toaster />
      </TooltipProvider>
    </QueryClientProvider>
  );
}

export default App;
