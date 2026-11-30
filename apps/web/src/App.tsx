import type { Capability } from '@pm-desk/types';
import { Navigate, Route, Routes, useLocation } from 'react-router-dom';

import { AppShell } from './components/AppShell';
import { FullPageSpinner } from './components/Spinner';
import { useAuth } from './lib/auth';
import { AccountPage } from './pages/AccountPage';
import { ChangePasswordPage } from './pages/ChangePasswordPage';
import { ClientsPage } from './pages/ClientsPage';
import { ProjectDetailPage } from './pages/ProjectDetailPage';
import { ProjectFormPage } from './pages/ProjectFormPage';
import { BudgetPage } from './pages/BudgetPage';
import { MaintenancePage } from './pages/MaintenancePage';
import { ProjectsPage } from './pages/ProjectsPage';
import { TicketsPage } from './pages/TicketsPage';
import { DashboardPage } from './pages/DashboardPage';
import { LoginPage } from './pages/LoginPage';
import { PeoplePage } from './pages/PeoplePage';
import { TeamsPage } from './pages/TeamsPage';

/**
 * Three gates, in order: signed in at all, password no longer temporary, then
 * the capability the route needs. The API enforces all three independently —
 * this only decides what to render.
 */
function Guard({
  capability,
  children,
}: {
  capability?: Capability;
  children: JSX.Element;
}) {
  const { status, user, can } = useAuth();
  const location = useLocation();

  if (status === 'loading') return <FullPageSpinner />;
  // Remember where they were headed, so signing in finishes the journey
  // instead of dumping everyone on the dashboard.
  if (status === 'anonymous' || !user) {
    return <Navigate to="/login" replace state={{ from: location }} />;
  }
  if (user.mustChangePassword) return <Navigate to="/set-password" replace />;
  if (capability && !can(capability)) return <Navigate to="/" replace />;

  return children;
}

export default function App() {
  const { status, user } = useAuth();
  const location = useLocation();

  if (status === 'loading') return <FullPageSpinner />;

  const intended = (location.state as { from?: { pathname: string } } | null)?.from?.pathname;

  return (
    <Routes>
      <Route
        path="/login"
        element={
          status === 'authenticated' ? (
            <Navigate to={intended && intended !== '/login' ? intended : '/'} replace />
          ) : (
            <LoginPage />
          )
        }
      />
      <Route
        path="/set-password"
        element={
          status !== 'authenticated' ? (
            <Navigate to="/login" replace />
          ) : user?.mustChangePassword ? (
            <ChangePasswordPage />
          ) : (
            <Navigate to="/" replace />
          )
        }
      />

      <Route
        element={
          <Guard>
            <AppShell />
          </Guard>
        }
      >
        <Route path="/" element={<DashboardPage />} />
        <Route
          path="/projects"
          element={
            <Guard capability="project.read.own">
              <ProjectsPage />
            </Guard>
          }
        />
        {/* Before the :id route, or "new" is read as a project id. */}
        <Route
          path="/projects/new"
          element={
            <Guard capability="project.create">
              <ProjectFormPage />
            </Guard>
          }
        />
        <Route
          path="/projects/:id"
          element={
            <Guard capability="project.read.own">
              <ProjectDetailPage />
            </Guard>
          }
        />
        <Route
          path="/projects/:id/edit"
          element={
            <Guard capability="project.update">
              <ProjectFormPage />
            </Guard>
          }
        />
        <Route
          path="/tickets"
          element={
            <Guard capability="ticket.read">
              <TicketsPage />
            </Guard>
          }
        />
        <Route
          path="/tickets/:id"
          element={
            <Guard capability="ticket.read">
              <TicketsPage />
            </Guard>
          }
        />
        <Route
          path="/budget"
          element={
            <Guard capability="budget.view">
              <BudgetPage />
            </Guard>
          }
        />
        <Route
          path="/maintenance"
          element={
            <Guard capability="amc.read">
              <MaintenancePage />
            </Guard>
          }
        />
        <Route
          path="/clients"
          element={
            <Guard capability="client.read">
              <ClientsPage />
            </Guard>
          }
        />
        <Route
          path="/people"
          element={
            <Guard capability="user.read">
              <PeoplePage />
            </Guard>
          }
        />
        <Route
          path="/teams"
          element={
            <Guard capability="team.read">
              <TeamsPage />
            </Guard>
          }
        />
        <Route
          path="/account"
          element={
            <Guard>
              <AccountPage />
            </Guard>
          }
        />
      </Route>

      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
