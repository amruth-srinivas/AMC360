import { QueryClient, QueryClientProvider, useQuery } from "@tanstack/react-query";
import { Menu } from "primereact/menu";
import type { MenuItem } from "primereact/menuitem";
import type React from "react";
import { useRef, useState } from "react";
import { BrowserRouter, Link, Navigate, Route, Routes, useLocation, useNavigate } from "react-router-dom";

import { BrandWordmark } from "./components/brand-mark";
import { DashboardPage } from "./components/dashboard-page";
import { BirthdayPrompt } from "./components/birthday-prompt";
import { InternOnboarding } from "./components/intern-onboarding";
import { InternsPage } from "./components/interns-page";
import { EditProfileDialog } from "./components/edit-profile-dialog";
import { ProjectsPage } from "./components/projects-page";
import { ProfilePage } from "./components/profile-page";
import { TrackerPage } from "./components/tracker-page";
import { CalendarPage } from "./components/calendar-page";
import { GitHubIntegrationsPage } from "./components/github-integrations-page";
import { ChatHeaderActions, ChatWorkspace } from "./features/chat/ChatWorkspace";
import { UserAvatar } from "./components/ui/avatar";
import { presenceMeta } from "./components/ui/presence";
import { ToastHost } from "./components/ui/toast";
import { AuthProvider } from "./store/auth-provider";
import { useAuth } from "./store/use-auth";
import { api } from "./lib/api";
import { cn, formatLabel } from "./lib/utils";
import {
  AdminProjectsPage,
  AdminTemplatesPage,
  AdminUsersPage,
  ApprovalsPage,
  LoginPage,
  NewReportPage,
  ProjectDetailPage,
  ReportsPage,
  TicketDetailPage,
  TicketsPage,
} from "./pages/screens";

const queryClient = new QueryClient();

type NavItem = { to: string; label: string; icon: string };

const adminItems: NavItem[] = [
  { to: "/admin/users", label: "Users", icon: "pi pi-users" },
  { to: "/interns", label: "Interns", icon: "pi pi-id-card" },
  { to: "/admin/projects", label: "Manage projects", icon: "pi pi-folder" },
  { to: "/admin/templates", label: "Templates", icon: "pi pi-file" },
  { to: "/admin/integrations", label: "Integrations", icon: "pi pi-github" },
];

function ProtectedRoute({ children }: { children: React.ReactNode }) {
  const { isAuthenticated } = useAuth();
  return isAuthenticated ? <>{children}</> : <Navigate to="/login" replace />;
}

function IntegrationRoute({ children }: { children: React.ReactNode }) {
  const { user } = useAuth();
  if (user?.role !== "admin") {
    return <Navigate to="/dashboard" replace />;
  }
  return <>{children}</>;
}

function NavDropdown({
  label,
  active,
  model,
  to,
  align = "left",
}: {
  label: string;
  active: boolean;
  model: MenuItem[];
  to?: string;
  align?: "left" | "right";
}) {
  const menu = useRef<Menu>(null);
  const wrap = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const toggle = (event: React.MouseEvent<HTMLButtonElement>) => menu.current?.toggle({ currentTarget: wrap.current, target: event.target } as unknown as React.SyntheticEvent);

  return (
    <div ref={wrap} className="app-nav-item" data-active={active || open}>
      <Menu
        model={model}
        popup
        ref={menu}
        popupAlignment={align}
        className="app-nav-menu"
        onShow={() => setOpen(true)}
        onHide={() => setOpen(false)}
      />
      {to ? (
        <Link to={to} className="app-nav-link pr-1" aria-current={active ? "page" : undefined}>
          {label}
        </Link>
      ) : null}
      <button
        type="button"
        onClick={toggle}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={to ? `${label} menu` : undefined}
        className={cn("app-nav-link", to && "pl-1 pr-2")}
      >
        {to ? null : label}
        <i className={cn("pi pi-chevron-down text-[10px] transition-transform", open && "rotate-180")} aria-hidden />
      </button>
    </div>
  );
}

function SignOutButton() {
  const { logout } = useAuth();
  return (
    <button
      type="button"
      onClick={logout}
      className="inline-flex h-9 items-center gap-1.5 rounded px-2 text-[13px] font-medium text-gray-700 transition-colors hover:bg-gray-100"
      aria-label="Sign out"
    >
      <i className="pi pi-sign-out text-[13px]" aria-hidden />
      <span className="hidden sm:inline">Sign out</span>
    </button>
  );
}

function UserMenu({ onEditProfile }: { onEditProfile: () => void }) {
  const { user } = useAuth();
  const menu = useRef<Menu>(null);
  if (!user) return null;
  const presence = presenceMeta(user.status_presence);
  const links = [
    { label: "LinkedIn", url: user.linkedin_url, icon: "pi pi-linkedin" },
    { label: "GitHub", url: user.github_url, icon: "pi pi-github" },
    { label: "Website", url: user.website_url, icon: "pi pi-globe" },
  ].filter((link) => link.url);

  const model: MenuItem[] = [
    {
      template: () => (
        <div className="px-2.5 py-2">
          <p className="truncate text-[13px] font-semibold text-gray-900">{user.name}</p>
          <p className="truncate text-xs text-gray-500">{user.email}</p>
          <p className="mt-1.5 flex items-center gap-1.5 text-xs text-gray-600">
            <span className={cn("h-2 w-2 shrink-0 rounded-full", presence.dotClass)} />
            <span className="truncate">
              {presence.label}
              {user.status_message?.trim() ? ` · ${user.status_message}` : ""}
            </span>
          </p>
        </div>
      ),
    },
    { separator: true },
    ...links.map((link) => ({ label: link.label, icon: link.icon, url: link.url!, target: "_blank" })),
    ...(links.length ? [{ separator: true }] : []),
    { label: "Edit profile", icon: "pi pi-user-edit", command: onEditProfile },
  ];

  return (
    <>
      <Menu model={model} popup ref={menu} popupAlignment="right" style={{ width: 250 }} />
      <button
        type="button"
        onClick={(event) => menu.current?.toggle(event)}
        aria-haspopup="menu"
        aria-label="Account menu"
        className="flex items-center gap-2.5 rounded px-1.5 py-1 transition-colors hover:bg-gray-100"
      >
        <span className="hidden min-w-0 max-w-[200px] text-right xl:block">
          <span className="block truncate text-[13px] font-medium leading-tight text-gray-900">{user.name}</span>
          <span className="block truncate text-[11.5px] leading-tight text-gray-500">
            {user.status_message?.trim() || user.designation || formatLabel(user.role)}
          </span>
        </span>
        <UserAvatar name={user.name} userId={user.id} hasAvatar={user.has_avatar} size="md" presence={user.status_presence} showPresence />
      </button>
    </>
  );
}

function AppLayout() {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const { user } = useAuth();
  const [profileOpen, setProfileOpen] = useState(false);

  const isProjectWorkspace = /^\/projects\/\d+/.test(pathname);
  const isChat = pathname.startsWith("/chat");
  const canCreateProject = user?.role === "admin" || user?.role === "team_lead";
  const isIntern = user?.role === "intern";
  const onProjects = pathname.startsWith("/projects");
  const interns = useQuery({
    queryKey: ["interns"],
    queryFn: () => api.get<Array<{ id: number }>>("/interns"),
    enabled: Boolean(user && user.role !== "intern"),
  });
  const showInterns = user?.role !== "admin" && Boolean(interns.data?.length);

  const link = (to: string, label: string) => (
    <span className="app-nav-item" data-active={pathname.startsWith(to)}>
      <Link to={to} className="app-nav-link" aria-current={pathname.startsWith(to) ? "page" : undefined}>
        {label}
      </Link>
    </span>
  );

  return (
    <div className="flex min-h-screen flex-col font-sans text-gray-800">
      <header className="sticky top-0 z-30 border-b border-[var(--ui-border)] bg-white shadow-[0_1px_2px_rgba(16,24,40,0.04)]">
        <div className="flex flex-wrap items-center gap-x-5 px-4 sm:h-14 sm:flex-nowrap lg:px-6">
          <Link to="/dashboard" className="flex h-12 shrink-0 items-center sm:h-auto" aria-label="Chronos home">
            <BrandWordmark size="md" />
          </Link>

          <nav aria-label="Main" className="order-last -mx-4 flex w-[calc(100%+2rem)] items-center gap-1 border-t border-gray-100 px-3 py-1.5 sm:order-none sm:mx-0 sm:w-auto sm:min-w-0 sm:flex-1 sm:border-0 sm:p-0">
            {link("/dashboard", "Dashboard")}
            {canCreateProject ? (
              <NavDropdown
                label="Projects"
                to="/projects"
                active={onProjects}
                model={[{ label: "Add project", icon: "pi pi-plus", command: () => navigate("/projects?create=1") }]}
              />
            ) : (
              link("/projects", "Projects")
            )}
            {showInterns ? (
              <NavDropdown
                label="Tracker"
                to="/tracker"
                active={pathname.startsWith("/tracker") || pathname.startsWith("/interns")}
                model={[
                  {
                    label: "Task tracker",
                    icon: "pi pi-check-square",
                    className: pathname.startsWith("/tracker") ? "app-nav-menu-active" : undefined,
                    command: () => navigate("/tracker"),
                  },
                  {
                    label: "Intern tracker",
                    icon: "pi pi-id-card",
                    className: pathname.startsWith("/interns") ? "app-nav-menu-active" : undefined,
                    command: () => navigate("/interns"),
                  },
                ]}
              />
            ) : (
              link("/tracker", "Tracker")
            )}
            {link("/profile", "Profile")}
            {isIntern ? null : link("/calendar", "Calendar")}
            {user?.role === "admin" ? (
              <div className="ml-auto">
                <NavDropdown
                  label="Admin"
                  align="right"
                  active={pathname.startsWith("/admin") || pathname.startsWith("/interns")}
                  model={adminItems.map((item) => ({
                    label: item.label,
                    icon: item.icon,
                    className: pathname.startsWith(item.to) ? "app-nav-menu-active" : undefined,
                    command: () => navigate(item.to),
                  }))}
                />
              </div>
            ) : null}
          </nav>

          <div className="ml-auto flex shrink-0 items-center gap-3 sm:ml-0">
            <span className="hidden h-6 w-px bg-gray-200 sm:block" />
            <ChatHeaderActions />
            <UserMenu onEditProfile={() => setProfileOpen(true)} />
            <SignOutButton />
          </div>
        </div>
      </header>

      <EditProfileDialog open={profileOpen} onOpenChange={setProfileOpen} />
      <BirthdayPrompt />
      <InternOnboarding />

        <main className={cn("w-full min-w-0 flex-1", isProjectWorkspace || isChat ? "flex min-h-0 flex-col" : "px-4 py-5 lg:px-6 lg:py-6")}>
          <div className={cn("w-full", isProjectWorkspace || isChat ? "flex min-h-0 flex-1 flex-col" : "mx-auto max-w-[1600px]")}>
            <Routes>
              <Route path="/dashboard" element={<DashboardPage />} />
              <Route path="/tracker" element={<TrackerPage />} />
              <Route path="/profile" element={<ProfilePage />} />
              <Route path="/chat" element={<ChatWorkspace />} />
              <Route path="/chat/message/:messageId" element={<ChatWorkspace />} />
              <Route path="/projects" element={<ProjectsPage />} />
              <Route path="/projects/:id" element={<ProjectDetailPage />} />
              <Route path="/projects/:id/releases" element={isIntern ? <Navigate to="/projects" replace /> : <ProjectDetailPage />} />
              <Route path="/projects/:id/releases/:releaseId" element={isIntern ? <Navigate to="/projects" replace /> : <ProjectDetailPage />} />
              <Route path="/reports" element={isIntern ? <Navigate to="/dashboard" replace /> : <ReportsPage />} />
              <Route path="/reports/new" element={isIntern ? <Navigate to="/dashboard" replace /> : <NewReportPage />} />
              <Route path="/tickets" element={isIntern ? <Navigate to="/dashboard" replace /> : <TicketsPage />} />
              <Route path="/tickets/:id" element={isIntern ? <Navigate to="/dashboard" replace /> : <TicketDetailPage />} />
              <Route path="/calendar" element={isIntern ? <Navigate to="/dashboard" replace /> : <CalendarPage />} />
              <Route path="/interns" element={isIntern ? <Navigate to="/dashboard" replace /> : <InternsPage />} />
              <Route path="/approvals" element={isIntern ? <Navigate to="/dashboard" replace /> : <ApprovalsPage />} />
              <Route path="/admin/users" element={isIntern ? <Navigate to="/dashboard" replace /> : <AdminUsersPage />} />
              <Route path="/admin/projects" element={isIntern ? <Navigate to="/dashboard" replace /> : <AdminProjectsPage />} />
              <Route path="/admin/templates" element={isIntern ? <Navigate to="/dashboard" replace /> : <AdminTemplatesPage />} />
              <Route
                path="/admin/integrations"
                element={
                  <IntegrationRoute>
                    <GitHubIntegrationsPage />
                  </IntegrationRoute>
                }
              />
              <Route path="*" element={<Navigate to="/dashboard" replace />} />
            </Routes>
          </div>
        </main>
    </div>
  );
}

function RootRouter() {
  const { isAuthenticated } = useAuth();
  return (
    <Routes>
      <Route path="/login" element={isAuthenticated ? <Navigate to="/dashboard" replace /> : <LoginPage />} />
      <Route
        path="/*"
        element={
          <ProtectedRoute>
            <AppLayout />
          </ProtectedRoute>
        }
      />
    </Routes>
  );
}

export default function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <BrowserRouter>
          <RootRouter />
        </BrowserRouter>
        <ToastHost />
      </AuthProvider>
    </QueryClientProvider>
  );
}
