import { createRootRoute, createRoute, createRouter, redirect } from '@tanstack/react-router';
import { AdminLayout } from './app/AdminLayout';
import { PatientsPage } from './features/patients/PatientsPage';
import { AiSettingsPage } from './features/ai-settings/AiSettingsPage';
import { NotFound } from './app/NotFound';

const rootRoute = createRootRoute({
  component: AdminLayout,
  notFoundComponent: NotFound,
});

const indexRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/',
  beforeLoad: () => {
    throw redirect({ to: '/patients' });
  },
});

const patientsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/patients',
  component: PatientsPage,
});

const aiSettingsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/ai-settings',
  component: AiSettingsPage,
});

const routeTree = rootRoute.addChildren([indexRoute, patientsRoute, aiSettingsRoute]);

export const router = createRouter({ routeTree });

declare module '@tanstack/react-router' {
  interface Register {
    router: typeof router;
  }
}
