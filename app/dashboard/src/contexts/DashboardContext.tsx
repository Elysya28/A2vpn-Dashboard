import { StatisticsQueryKey } from "components/Statistics";
import { fetch } from "service/http";
import { User, UserCreate } from "types/User";
import { queryClient } from "utils/react-query";
import { getUsersPerPageLimitSize } from "utils/userPreferenceStorage";
import { create } from "zustand";
import { subscribeWithSelector } from "zustand/middleware";


export type UserGroupItem = {
  id: number;
  name: string;
  color: string;
  description: string;
  default_data_limit?: number | null;
  default_expire_days?: number | null;
  default_max_ip?: number | null;
  created_at?: string | null;
  total_users: number;
  active_users: number;
  inactive_users: number;
  used_traffic: number;
  usernames: string[];
};

export type FilterType = {
  search?: string;
  limit?: number;
  offset?: number;
  sort: string;
  status?: "active" | "disabled" | "limited" | "expired" | "on_hold";
  mode?: "xray" | "ssh";
  group_id?: number | null;
};
export type ProtocolType = "vmess" | "vless" | "trojan" | "shadowsocks" | "ssh";

export type FilterUsageType = {
  start?: string;
  end?: string;
};

export type InboundType = {
  tag: string;
  protocol: ProtocolType;
  network: string;
  tls: string;
  port?: number;
};
export type Inbounds = Map<ProtocolType, InboundType[]>;

type DashboardStateType = {
  isCreatingNewUser: boolean;
  editingUser: User | null | undefined;
  deletingUser: User | null;
  version: string | null;
  users: {
    users: User[];
    total: number;
  };
  inbounds: Inbounds;
  loading: boolean;
  filters: FilterType;
  subscribeUrl: string | null;
  QRcodeLinks: string[] | null;
  isEditingHosts: boolean;
  isEditingNodes: boolean;
  isShowingNodesUsage: boolean;
  isShowingSSHServer: boolean;
  isShowingXrayServer: boolean;
  isShowingMonitor: boolean;
  isShowingCFWorkers: boolean;
  isShowingDomain: boolean;
  isShowingBackup: boolean;
  isShowingTelegram: boolean;
  isShowingGroups: boolean;
  isShowingAdmins: boolean;
  groups: UserGroupItem[];
  fetchGroups: () => Promise<void>;
  isResetingAllUsage: boolean;
  resetUsageUser: User | null;
  revokeSubscriptionUser: User | null;
  isEditingCore: boolean;
  onCreateUser: (isOpen: boolean) => void;
  onEditingUser: (user: User | null) => void;
  onDeletingUser: (user: User | null) => void;
  onResetAllUsage: (isResetingAllUsage: boolean) => void;
  refetchUsers: () => void;
  resetAllUsage: () => Promise<void>;
  onFilterChange: (filters: Partial<FilterType>) => void;
  deleteUser: (user: User) => Promise<void>;
  createUser: (user: UserCreate) => Promise<void>;
  editUser: (user: UserCreate) => Promise<void>;
  fetchUserUsage: (user: User, query: FilterUsageType) => Promise<void>;
  setQRCode: (links: string[] | null) => void;
  setSubLink: (subscribeURL: string | null) => void;
  onEditingHosts: (isEditingHosts: boolean) => void;
  onEditingNodes: (isEditingHosts: boolean) => void;
  onShowingNodesUsage: (isShowingNodesUsage: boolean) => void;
  onShowingSSHServer: (isShowingSSHServer: boolean) => void;
  onShowingXrayServer: (isShowingXrayServer: boolean) => void;
  onShowingMonitor: (isShowingMonitor: boolean) => void;
  onShowingCFWorkers: (isShowingCFWorkers: boolean) => void;
  onShowingDomain: (isShowingDomain: boolean) => void;
  onShowingBackup: (isShowingBackup: boolean) => void;
  onShowingTelegram: (isShowingTelegram: boolean) => void;
  resetDataUsage: (user: User) => Promise<void>;
  revokeSubscription: (user: User) => Promise<void>;
  quickRenewUser: (user: User, days: number) => Promise<void>;
  openOnlyPage: (page: "users" | "ssh" | "xray" | "monitor" | "cf-workers" | "domain" | "nodes" | "nodes-usage" | "groups" | "admins" | "core" | "backup" | "telegram") => void;
};

const fetchUsers = (query: FilterType): Promise<User[]> => {
  const params: FilterType = { ...query };
  for (const key in params) {
    const v = params[key as keyof FilterType];
    if (v === undefined || v === null || v === "") delete params[key as keyof FilterType];
  }
  useDashboard.setState({ loading: true });
  return fetch("/users", { query: params })
    .then((users) => {
      useDashboard.setState({ users });
      return users;
    })
    .finally(() => {
      useDashboard.setState({ loading: false });
    });
};

export const fetchInbounds = () => {
  return fetch("/inbounds")
    .then((inbounds: Inbounds) => {
      useDashboard.setState({
        inbounds: new Map(Object.entries(inbounds)) as Inbounds,
      });
    })
    .finally(() => {
      useDashboard.setState({ loading: false });
    });
};


type DashboardPage =
  | "users"
  | "ssh"
  | "xray"
  | "monitor"
  | "cf-workers"
  | "domain"
  | "nodes"
  | "nodes-usage"
  | "core"
  | "backup"
  | "telegram"
  | "groups"
  | "admins";

const VALID_PAGES = new Set<string>([
  "users",
  "ssh",
  "xray",
  "monitor",
  "cf-workers",
  "domain",
  "nodes",
  "nodes-usage",
  "core",
  "backup",
  "telegram",
  "groups",
  "admins",
]);

const ACTIVE_PAGE_STORAGE_KEY = "a2vpn-active-page";

const getInitialDashboardPage = (): DashboardPage => {
  try {
    const saved = sessionStorage.getItem(ACTIVE_PAGE_STORAGE_KEY);
    if (saved && VALID_PAGES.has(saved)) {
      return saved as DashboardPage;
    }
  } catch {
    // ignore storage errors
  }
  return "users";
};

const persistDashboardPage = (page: DashboardPage) => {
  try {
    if (page === "users") {
      sessionStorage.removeItem(ACTIVE_PAGE_STORAGE_KEY);
    } else {
      sessionStorage.setItem(ACTIVE_PAGE_STORAGE_KEY, page);
    }
  } catch {
    // ignore storage errors
  }
};

const initialDashboardPage = getInitialDashboardPage();

export const useDashboard = create(
  subscribeWithSelector<DashboardStateType>((set, get) => ({
    version: null,
    editingUser: null,
    deletingUser: null,
    isCreatingNewUser: false,
    QRcodeLinks: null,
    subscribeUrl: null,
    users: {
      users: [],
      total: 0,
    },
    loading: true,
    isResetingAllUsage: false,
    isEditingHosts: false,
    isEditingNodes: initialDashboardPage === "nodes",
    isShowingNodesUsage: initialDashboardPage === "nodes-usage",
    isShowingSSHServer: initialDashboardPage === "ssh",
    isShowingXrayServer: initialDashboardPage === "xray",
    isShowingMonitor: initialDashboardPage === "monitor",
    isShowingCFWorkers: initialDashboardPage === "cf-workers",
    isShowingDomain: initialDashboardPage === "domain",
    isShowingBackup: initialDashboardPage === "backup",
    isShowingTelegram: initialDashboardPage === "telegram",
    isShowingGroups: initialDashboardPage === "groups",
    isShowingAdmins: initialDashboardPage === "admins",
    groups: [],
    fetchGroups: async () => {
      try {
        const res = (await fetch("/groups")) as { groups?: UserGroupItem[] };
        set({ groups: Array.isArray(res?.groups) ? res.groups : [] });
      } catch {
        // ignore
      }
    },
    resetUsageUser: null,
    revokeSubscriptionUser: null,
    filters: {
      username: "",
      limit: getUsersPerPageLimitSize(),
      sort: "-created_at",
    },
    inbounds: new Map(),
    isEditingCore: initialDashboardPage === "core",
    refetchUsers: () => {
      fetchUsers(get().filters);
    },
    resetAllUsage: () => {
      return fetch(`/users/reset`, { method: "POST" }).then(() => {
        get().onResetAllUsage(false);
        get().refetchUsers();
      });
    },
    onResetAllUsage: (isResetingAllUsage) => set({ isResetingAllUsage }),
    onCreateUser: (isCreatingNewUser) => set({ isCreatingNewUser }),
    onEditingUser: (editingUser) => {
      set({ editingUser });
    },
    onDeletingUser: (deletingUser) => {
      set({ deletingUser });
    },
    onFilterChange: (filters) => {
      set({
        filters: {
          ...get().filters,
          ...filters,
        },
      });
      get().refetchUsers();
    },
    setQRCode: (QRcodeLinks) => {
      set({ QRcodeLinks });
    },
    deleteUser: (user: User) => {
      set({ editingUser: null });
      return fetch(`/user/${user.username}`, { method: "DELETE" }).then(() => {
        set({ deletingUser: null });
        get().refetchUsers();
        queryClient.invalidateQueries(StatisticsQueryKey);
      });
    },
    createUser: (body: UserCreate) => {
      return fetch(`/user`, { method: "POST", body }).then(() => {
        set({ editingUser: null });
        get().refetchUsers();
        queryClient.invalidateQueries(StatisticsQueryKey);
      });
    },
    editUser: (body: UserCreate) => {
      return fetch(`/user/${body.username}`, { method: "PUT", body }).then(
        () => {
          get().onEditingUser(null);
          get().refetchUsers();
        }
      );
    },
    fetchUserUsage: (body: User, query: FilterUsageType) => {
      for (const key in query) {
        if (!query[key as keyof FilterUsageType])
          delete query[key as keyof FilterUsageType];
      }
      return fetch(`/user/${body.username}/usage`, { method: "GET", query });
    },
    onEditingHosts: (isEditingHosts: boolean) => {
      set({ isEditingHosts });
    },
    onEditingNodes: (isEditingNodes: boolean) => {
      set({ isEditingNodes });
    },
    onShowingNodesUsage: (isShowingNodesUsage: boolean) => {
      set({ isShowingNodesUsage });
    },
    onShowingSSHServer: (isShowingSSHServer: boolean) => {
      set({ isShowingSSHServer });
    },
    onShowingXrayServer: (isShowingXrayServer: boolean) => {
      set({ isShowingXrayServer });
    },
    onShowingMonitor: (isShowingMonitor: boolean) => {
      set({ isShowingMonitor });
    },
    onShowingCFWorkers: (isShowingCFWorkers: boolean) => {
      set({ isShowingCFWorkers });
    },
    onShowingDomain: (isShowingDomain: boolean) => {
      set({ isShowingDomain });
    },
    onShowingBackup: (isShowingBackup: boolean) => {
      set({ isShowingBackup });
    },
    onShowingTelegram: (isShowingTelegram: boolean) => {
      set({ isShowingTelegram });
    },
    openOnlyPage: (page) => {
      persistDashboardPage(page);
      set({
        isShowingSSHServer: page === "ssh",
        isShowingXrayServer: page === "xray",
        isShowingMonitor: page === "monitor",
        isShowingCFWorkers: page === "cf-workers",
        isShowingDomain: page === "domain",
        isEditingNodes: page === "nodes",
        isShowingNodesUsage: page === "nodes-usage",
        isEditingCore: page === "core",
        isShowingBackup: page === "backup",
        isShowingTelegram: page === "telegram",
        isShowingGroups: page === "groups",
        isShowingAdmins: page === "admins",
      });
    },
    setSubLink: (subscribeUrl) => {
      set({ subscribeUrl });
    },
    resetDataUsage: (user) => {
      return fetch(`/user/${user.username}/reset`, { method: "POST" }).then(
        () => {
          set({ resetUsageUser: null });
          get().refetchUsers();
        }
      );
    },
    revokeSubscription: (user) => {
      return fetch(`/user/${user.username}/revoke_sub`, {
        method: "POST",
      }).then((user) => {
        set({ revokeSubscriptionUser: null, editingUser: user });
        get().refetchUsers();
      });
    },
    quickRenewUser: (user: User, days: number) => {
      const addSeconds = days * 86400;
      const body: Record<string, unknown> = {};
      if (user.status === "on_hold") {
        body.on_hold_expire_duration =
          (user.on_hold_expire_duration || 0) + addSeconds;
      } else {
        const now = Math.floor(Date.now() / 1000);
        const base = Math.max(now, user.expire || 0);
        body.expire = base + addSeconds;
        if (user.status === "expired") {
          body.status = "active";
        }
      }
      return fetch(`/user/${user.username}`, {
        method: "PUT",
        body,
      }).then(() => {
        get().refetchUsers();
        queryClient.invalidateQueries(StatisticsQueryKey);
      });
    },
  }))
);
