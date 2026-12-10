import { useState } from "react";
import { NavLink, useLocation } from "react-router-dom";
import {
  LayoutDashboard,
  Users,
  GraduationCap,
  BookOpen,
  DollarSign,
  Settings,
  ChevronDown,
  School,
  LogOut,
  FileText,
  Receipt,
  BarChart3,
  ShieldCheck,
  UserPlus,
  Wallet,
  SlidersHorizontal,
  Bug,
  Sparkles,
  History,
  KeyRound,
  Bell,
  UserCircle,
  RefreshCw,
} from "lucide-react";
import { showNotificationsItem } from "@/lib/accountMenu";
import { useAuth } from "@/contexts/AuthContext";
import { useSchool } from "@/contexts/SchoolContext";
import { useMasterAdmin } from "@/contexts/MasterAdminContext";
import { useRole, type AppRole } from "@/hooks/use-role";
import { DASHBOARD_ROLES } from "@/lib/roleHome";

import {
  Sidebar,
  SidebarContent,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarMenuSub,
  SidebarMenuSubItem,
  SidebarMenuSubButton,
  SidebarHeader,
  useSidebar,
  SidebarTrigger,
  SidebarSeparator,
} from "@/components/ui/sidebar";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";

interface SubMenuItem {
  title: string;
  url: string;
  icon: React.ElementType;
  roles?: AppRole[];
}

interface MenuItem {
  title: string;
  url?: string;
  icon: React.ElementType;
  roles?: AppRole[];
  items?: SubMenuItem[];
}

const menuItems: MenuItem[] = [
  {
    title: "Dashboard",
    url: "/dashboard",
    icon: LayoutDashboard,
    roles: DASHBOARD_ROLES,
  },
  {
    title: "Gestão",
    icon: School,
    items: [
      { title: "Alunos",      url: "/alunos",      icon: Users,         roles: ['admin', 'financial'] },
      { title: "Professores", url: "/professores", icon: GraduationCap, roles: ['admin', 'financial'] },
      { title: "Turmas",      url: "/turmas",      icon: BookOpen,      roles: ['admin', 'financial'] },
    ],
  },
  {
    title: "Financeiro",
    icon: DollarSign,
    roles: ['admin', 'financial'],
    items: [
      { title: "Contratos",   url: "/contratos",   icon: FileText,  roles: ['admin', 'financial'] },
      { title: "Rematrícula", url: "/rematricula", icon: RefreshCw, roles: ['admin', 'financial'] },
      { title: "Mensalidades",url: "/mensalidades", icon: Receipt,   roles: ['admin', 'financial'] },
      { title: "Despesas",    url: "/despesas",    icon: Wallet,    roles: ['admin', 'financial'] },
      { title: "Serviços",    url: "/servicos",    icon: Sparkles,  roles: ['admin', 'financial'] },
      { title: "Relatórios",  url: "/relatorios",  icon: BarChart3, roles: ['admin', 'financial'] },
    ],
  },
  {
    title: "Configurações",
    icon: SlidersHorizontal,
    roles: ['admin'],
    items: [
      { title: "Geral",  url: "/configuracoes", icon: Settings, roles: ['admin'] },
      { title: "Equipe", url: "/equipe",        icon: UserPlus, roles: ['admin'] },
    ],
  },
];

export function AppSidebar() {
  const { signOut, profile } = useAuth();
  const { school } = useSchool();
  const { isMasterAdmin, viewingSchoolId } = useMasterAdmin();
  const { role, hasRole, roleResolved } = useRole();
  const { state } = useSidebar();
  const collapsed = state === "collapsed";
  const location = useLocation();
  const currentPath = location.pathname;
  const [openGroups, setOpenGroups] = useState<string[]>(["Gestão", "Financeiro", "Configurações", "Conta"]);

  const isActive = (path: string) => currentPath === path;
  // The shadcn Sidebar's own SidebarMenuButton/SidebarMenuSubButton classes
  // (text-sidebar-foreground at rest, hover:text-sidebar-accent-foreground on
  // hover) have equal-or-higher CSS specificity than these plain utilities
  // and come later in the compiled stylesheet, so they silently win the
  // cascade without `!`. Without it, the active item shows dark text on the
  // green background instead of primary-foreground. SidebarMenuSubButton also
  // sets `[&>svg]:text-sidebar-accent-foreground` directly on the icon — a
  // color declared right on the <svg> always beats one merely inherited from
  // the parent link, importance or not, so the icon needs its own override too.
  const getNavCls = (active: boolean) =>
    active
      ? "!bg-primary !text-primary-foreground hover:!bg-primary hover:!text-primary-foreground [&>svg]:!text-primary-foreground font-medium"
      : "hover:bg-accent hover:text-accent-foreground";

  const toggleGroup = (groupTitle: string) => {
    setOpenGroups(prev =>
      prev.includes(groupTitle)
        ? prev.filter(g => g !== groupTitle)
        : [...prev, groupTitle]
    );
  };

  // Enquanto o papel carrega, mostra tudo (evita o menu piscar); o master vendo uma escola não depende de papel.
  // Resolvido e sem papel: só a Conta. O controle de acesso de verdade é o ProtectedRoute.
  const canSee = (roles?: AppRole[]) => !roles || !roleResolved || isMasterAdmin || hasRole(...roles);

  // Master admin without a viewing school: show only "Painel Master", hide school menu
  const masterWithoutSchool = isMasterAdmin && !viewingSchoolId;

  const showNotifications = showNotificationsItem({
    role,
    isMasterAdmin,
    viewingSchoolId,
    homeSchoolId: profile?.school_id ?? null,
  });
  const accountItems = [
    ...(showNotifications ? [{ title: "Notificações", url: "/notificacoes", icon: Bell }] : []),
    { title: "Segurança da conta", url: "/seguranca", icon: KeyRound },
  ];
  const isActivePrefix = (path: string) => currentPath === path || currentPath.startsWith(`${path}/`);

  const visibleItems = masterWithoutSchool
    ? []
    : menuItems
        .filter(item => canSee(item.roles))
        .map(item => ({
          ...item,
          items: item.items?.filter(sub => canSee(sub.roles)),
        }))
        .filter(item => !item.items || item.items.length > 0);

  return (
    <Sidebar className={collapsed ? "w-16" : "w-64"} collapsible="icon">
      <SidebarHeader className="border-b border-sidebar-border p-4">
        <div className="flex items-center gap-2">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary text-primary-foreground">
            <School className="h-4 w-4" />
          </div>
          {!collapsed && (
            <div className="flex flex-col">
              <span className="text-sm font-semibold">{school?.name || 'Class Cash'}</span>
              <span className="text-xs text-muted-foreground">{profile?.full_name || 'Usuário'}</span>
            </div>
          )}
        </div>
        {collapsed && <SidebarTrigger className="ml-auto" />}
      </SidebarHeader>

      <SidebarContent className="px-2 py-4">
        <SidebarMenu>
          {isMasterAdmin && (
            <SidebarMenuItem>
              <SidebarMenuButton asChild>
                <NavLink
                  to="/master"
                  className={`flex items-center gap-2 ${getNavCls(isActive("/master"))} ${isActive("/master") ? "" : "text-amber-600"}`}
                >
                  <ShieldCheck className="h-4 w-4" />
                  {!collapsed && <span className="font-semibold">Painel Master</span>}
                </NavLink>
              </SidebarMenuButton>
            </SidebarMenuItem>
          )}
          {isMasterAdmin && (
            <SidebarMenuItem>
              <SidebarMenuButton asChild>
                <NavLink
                  to="/master/bugs"
                  className={`flex items-center gap-2 ${getNavCls(isActive("/master/bugs"))} ${isActive("/master/bugs") ? "" : "text-amber-600"}`}
                >
                  <Bug className="h-4 w-4" />
                  {!collapsed && <span className="font-semibold">Relatórios de Bug</span>}
                </NavLink>
              </SidebarMenuButton>
            </SidebarMenuItem>
          )}
          {isMasterAdmin && (
            <SidebarMenuItem>
              <SidebarMenuButton asChild>
                <NavLink
                  to="/master/historico"
                  className={`flex items-center gap-2 ${getNavCls(isActive("/master/historico"))} ${isActive("/master/historico") ? "" : "text-amber-600"}`}
                >
                  <History className="h-4 w-4" />
                  {!collapsed && <span className="font-semibold">Histórico global</span>}
                </NavLink>
              </SidebarMenuButton>
            </SidebarMenuItem>
          )}
          {visibleItems.map((item) => (
            <SidebarMenuItem key={item.title}>
              {item.items ? (
                <Collapsible
                  open={openGroups.includes(item.title)}
                  onOpenChange={() => toggleGroup(item.title)}
                >
                  <CollapsibleTrigger asChild>
                    <SidebarMenuButton className="w-full justify-between">
                      <div className="flex items-center gap-2">
                        <item.icon className="h-4 w-4" />
                        {!collapsed && <span>{item.title}</span>}
                      </div>
                      {!collapsed && (
                        <ChevronDown className={`h-4 w-4 transition-transform ${
                          openGroups.includes(item.title) ? "rotate-180" : ""
                        }`} />
                      )}
                    </SidebarMenuButton>
                  </CollapsibleTrigger>
                  {!collapsed && (
                    <CollapsibleContent>
                      <SidebarMenuSub>
                        {item.items.map((subItem) => (
                          <SidebarMenuSubItem key={subItem.title}>
                            <SidebarMenuSubButton asChild>
                              <NavLink
                                to={subItem.url}
                                className={`flex items-center gap-2 ${getNavCls(isActive(subItem.url))}`}
                              >
                                <subItem.icon className="h-4 w-4" />
                                <span>{subItem.title}</span>
                              </NavLink>
                            </SidebarMenuSubButton>
                          </SidebarMenuSubItem>
                        ))}
                      </SidebarMenuSub>
                    </CollapsibleContent>
                  )}
                </Collapsible>
              ) : (
                <SidebarMenuButton asChild>
                  <NavLink
                    to={item.url!}
                    className={`flex items-center gap-2 ${getNavCls(isActive(item.url!))}`}
                  >
                    <item.icon className="h-4 w-4" />
                    {!collapsed && <span>{item.title}</span>}
                  </NavLink>
                </SidebarMenuButton>
              )}
            </SidebarMenuItem>
          ))}
          <SidebarMenuItem key="Conta">
            <Collapsible open={openGroups.includes("Conta")} onOpenChange={() => toggleGroup("Conta")}>
              <CollapsibleTrigger asChild>
                <SidebarMenuButton className="w-full justify-between">
                  <div className="flex items-center gap-2">
                    <UserCircle className="h-4 w-4" />
                    {!collapsed && <span>Conta</span>}
                  </div>
                  {!collapsed && (
                    <ChevronDown className={`h-4 w-4 transition-transform ${openGroups.includes("Conta") ? "rotate-180" : ""}`} />
                  )}
                </SidebarMenuButton>
              </CollapsibleTrigger>
              {!collapsed && (
                <CollapsibleContent>
                  <SidebarMenuSub>
                    {accountItems.map((subItem) => (
                      <SidebarMenuSubItem key={subItem.title}>
                        <SidebarMenuSubButton asChild>
                          <NavLink
                            to={subItem.url}
                            className={`flex items-center gap-2 ${getNavCls(isActivePrefix(subItem.url))}`}
                          >
                            <subItem.icon className="h-4 w-4" />
                            <span>{subItem.title}</span>
                          </NavLink>
                        </SidebarMenuSubButton>
                      </SidebarMenuSubItem>
                    ))}
                  </SidebarMenuSub>
                </CollapsibleContent>
              )}
            </Collapsible>
          </SidebarMenuItem>
        </SidebarMenu>

        <SidebarSeparator className="mt-auto" />
        <SidebarMenu className="pt-2">
          <SidebarMenuItem>
            <SidebarMenuButton onClick={() => signOut()}>
              <LogOut className="h-4 w-4" />
              {!collapsed && <span>Sair</span>}
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarContent>
    </Sidebar>
  );
}
