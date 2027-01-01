import {
  Alert,
  AlertIcon,
  Box,
  Button,
  Checkbox,
  Collapse,
  Flex,
  FormControl,
  FormErrorMessage,
  Grid,
  GridItem,
  Heading,
  HStack,
  Modal,
  ModalBody,
  ModalContent,
  ModalOverlay,
  Popover,
  PopoverBody,
  PopoverContent,
  PopoverTrigger,
  Select,
  SimpleGrid,
  Spinner,
  Text,
  Textarea,
  Tooltip,
  useColorMode,
  useDisclosure,
  useToast,
  VStack,
} from "@chakra-ui/react";
import { ApexOptions } from "apexcharts";
import { zodResolver } from "@hookform/resolvers/zod";
import classNames from "classnames";
import { shadowsocksMethods, XTLSFlows } from "constants/Proxies";
import { resetStrategy } from "constants/UserSettings";
import {
  FilterUsageType,
  InboundType,
  ProtocolType,
  useDashboard,
} from "contexts/DashboardContext";
import dayjs from "dayjs";
import React, { FC, useEffect, useMemo, useState } from "react";
import ReactApexChart from "react-apexcharts";
import ReactDatePicker from "react-datepicker";
import { Controller, FormProvider, useForm, useWatch } from "react-hook-form";
import { useTranslation } from "react-i18next";
import { fetch } from "service/http";
import {
  ProxyKeys,
  ProxyType,
  User,
  UserCreate,
  UserInbounds,
} from "types/User";
import { formatBytes } from "utils/formatByte";
import { z } from "zod";
import { MaterialIcon } from "./MaterialIcon";
import { UsageFilter } from "./UsageFilter";

const safeFormatBytes = (val: number) => {
  if (!Number.isFinite(val) || val < 1) return "0 B";
  return String(formatBytes(val));
};

const formatBucketLabel = (ts: string, granularity: "hour" | "day") => {
  const d = new Date(granularity === "day" ? `${ts}T00:00:00Z` : ts);
  if (Number.isNaN(d.getTime())) return ts;
  if (granularity === "hour") {
    return d.toLocaleString("id-ID", {
      day: "2-digit",
      month: "short",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    });
  }
  return d.toLocaleDateString("id-ID", {
    day: "2-digit",
    month: "short",
  });
};

const darkSelectSx = {
  ".chakra-ui-dark &": {
    colorScheme: "dark",
  },
  ".chakra-ui-dark & option": {
    background: "#1B1F2A",
    color: "#E4E7F5",
  },
};

export type UserDialogProps = {};

type AccountMode = "xray" | "ssh";
type XrayProtocol = "vmess" | "vless" | "trojan" | "shadowsocks";

const XRAY_PROTOCOLS: {
  key: XrayProtocol;
  label: string;
  subtitle: string;
  icon: string;
}[] = [
  { key: "vmess", label: "Vmess", subtitle: "Fast & Secure", icon: "bolt" },
  {
    key: "vless",
    label: "Vless",
    subtitle: "Lightweight & Fast",
    icon: "rocket_launch",
  },
  {
    key: "trojan",
    label: "Trojan",
    subtitle: "TLS Encrypted",
    icon: "shield",
  },
  {
    key: "shadowsocks",
    label: "Shadowsocks",
    subtitle: "Fast & Lightweight",
    icon: "lock",
  },
];

export type FormType = Pick<UserCreate, keyof UserCreate> & {
  selected_proxies: ProxyKeys;
};

const isBcryptHash = (s?: string) =>
  Boolean(s && (s.startsWith("$2b$") || s.startsWith("$2a$")));

const getEnabledXrayProtocols = (): XrayProtocol[] => {
  const map = useDashboard.getState().inbounds;
  return XRAY_PROTOCOLS.map((p) => p.key).filter(
    (k) => (map.get(k)?.length ?? 0) > 0
  );
};

const getDefaultXrayProtocols = (): XrayProtocol[] => {
  const enabled = getEnabledXrayProtocols();
  if (enabled.includes("vmess")) return ["vmess"];
  return enabled.length > 0 ? [enabled[0]] : [];
};

const formatUser = (user: User): FormType => {
  const rawSshPass = user.proxies?.ssh?.password || "";
  const formatted: FormType = {
    ...user,
    xray_max_ip: user.xray_max_ip ?? null,
    data_limit: user.data_limit
      ? Number((user.data_limit / 1073741824).toFixed(5))
      : user.data_limit,
    on_hold_expire_duration: user.on_hold_expire_duration
      ? Number(user.on_hold_expire_duration / (24 * 60 * 60))
      : user.on_hold_expire_duration,
    selected_proxies: Object.keys(user.proxies) as ProxyKeys,
    proxies: {
      vless: { id: "", flow: "", ...(user.proxies.vless || {}) },
      vmess: { id: "", ...(user.proxies.vmess || {}) },
      trojan: { password: "", ...(user.proxies.trojan || {}) },
      shadowsocks: {
        password: "",
        method: "chacha20-ietf-poly1305",
        ...(user.proxies.shadowsocks || {}),
      },
      ssh: {
        max_ip: user.proxies.ssh?.max_ip ?? 2,
        password: isBcryptHash(rawSshPass) ? "" : rawSshPass,
      },
    },
  };
  return formatted;
};

const getDefaultValues = (): FormType => {
  const inboundsMap = useDashboard.getState().inbounds;
  const defaultInbounds = Object.fromEntries(inboundsMap);
  const inbounds: UserInbounds = {};
  for (const key in defaultInbounds) {
    inbounds[key] = defaultInbounds[key].map((i) => i.tag);
  }
  const defaultXray = getDefaultXrayProtocols();
  return {
    selected_proxies: (defaultXray.length > 0
      ? defaultXray
      : ["ssh"]) as ProxyKeys,
    data_limit: null,
    expire: null,
    username: "",
    data_limit_reset_strategy: "no_reset",
    status: "active",
    on_hold_expire_duration: null,
    note: "",
    xray_max_ip: 2,
    inbounds,
    proxies: {
      vless: { id: "", flow: "" },
      vmess: { id: "" },
      trojan: { password: "" },
      shadowsocks: { password: "", method: "chacha20-ietf-poly1305" },
      ssh: { password: "", max_ip: 2 },
    },
  };
};

const mergeProxies = (
  proxyKeys: ProxyKeys,
  proxyType: ProxyType | undefined
): ProxyType => {
  const proxies: ProxyType = proxyKeys.reduce(
    (ac, a) => ({ ...ac, [a]: {} }),
    {}
  );
  if (!proxyType) return proxies;
  proxyKeys.forEach((proxy) => {
    if (proxyType[proxy]) {
      proxies[proxy] = proxyType[proxy];
    }
  });
  return proxies;
};

const buildInboundsForProxies = (
  proxyKeys: ProxyKeys,
  currentInbounds: UserInbounds
): UserInbounds => {
  const inboundsMap = useDashboard.getState().inbounds;
  const result: UserInbounds = {};
  proxyKeys.forEach((p) => {
    const existing = currentInbounds?.[p];
    if (existing && existing.length > 0) {
      result[p] = existing;
    } else {
      const allTags = inboundsMap.get(p)?.map((i) => i.tag) || [];
      if (allTags.length > 0) {
        result[p] = allTags;
      }
    }
  });
  return result;
};

const baseSchema = {
  username: z.string().min(1, { message: "Required" }),
  selected_proxies: z.array(z.string()).refine((value) => value.length > 0, {
    message: "userDialog.selectOneProtocol",
  }),
  note: z.string().nullable(),
  xray_max_ip: z
    .union([z.number(), z.string(), z.null(), z.undefined()])
    .transform((v) => {
      if (v === "" || v === null || v === undefined) return null;
      const n = Math.floor(Number(v));
      return Number.isFinite(n) && n > 0 ? n : null;
    }),
  proxies: z
    .record(z.string(), z.record(z.string(), z.any()))
    .transform((ins) => {
      const copy: Record<string, Record<string, any>> = JSON.parse(
        JSON.stringify(ins || {})
      );
      const deleteIfEmpty = (obj: any, key: string) => {
        if (obj && (obj[key] === "" || obj[key] === null)) {
          delete obj[key];
        }
      };
      deleteIfEmpty(copy.vmess, "id");
      deleteIfEmpty(copy.vless, "id");
      if (copy.trojan && typeof copy.trojan.password === "string") {
        copy.trojan.password = copy.trojan.password.trim();
      }
      deleteIfEmpty(copy.trojan, "password");
      deleteIfEmpty(copy.shadowsocks, "password");
      deleteIfEmpty(copy.shadowsocks, "method");
      deleteIfEmpty(copy.ssh, "password");
      if (copy.ssh) {
        const m = Number(copy.ssh.max_ip);
        copy.ssh.max_ip = Number.isFinite(m) && m >= 1 ? Math.floor(m) : 2;
      }
      return copy;
    }),
  data_limit: z
    .string()
    .min(0)
    .or(z.number())
    .nullable()
    .transform((str) => {
      if (str !== null && str !== "" && Number(str) > 0) {
        return Number((parseFloat(String(str)) * 1073741824).toFixed(5));
      }
      return 0;
    }),
  expire: z.number().nullable(),
  data_limit_reset_strategy: z.string(),
  inbounds: z.record(z.string(), z.array(z.string())).transform((ins) => {
    const copy = { ...(ins || {}) };
    Object.keys(copy).forEach((protocol) => {
      if (Array.isArray(copy[protocol]) && !copy[protocol]?.length)
        delete copy[protocol];
    });
    return copy;
  }),
};

const schema = z.discriminatedUnion("status", [
  z.object({
    status: z.literal("active"),
    on_hold_expire_duration: z.any().optional().transform(() => null),
    ...baseSchema,
  }),
  z.object({
    status: z.literal("disabled"),
    on_hold_expire_duration: z.any().optional().transform(() => null),
    ...baseSchema,
  }),
  z.object({
    status: z.literal("limited"),
    on_hold_expire_duration: z.any().optional().transform(() => null),
    ...baseSchema,
  }),
  z.object({
    status: z.literal("expired"),
    on_hold_expire_duration: z.any().optional().transform(() => null),
    ...baseSchema,
  }),
  z.object({
    status: z.literal("on_hold"),
    on_hold_expire_duration: z.coerce
      .number()
      .min(0.1, "Required")
      .transform((d) => d * (24 * 60 * 60)),
    ...baseSchema,
  }),
]);

const randomAlphaNum = (len: number): string => {
  const chars =
    "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
  let out = "";
  for (let i = 0; i < len; i++) {
    out += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return out;
};

const daysToExpireUnix = (days: number): number => {
  return Math.floor(
    dayjs()
      .add(days, "day")
      .set("hour", 23)
      .set("minute", 59)
      .set("second", 59)
      .utc()
      .valueOf() / 1000
  );
};

const dateToExpireUnix = (date: Date): number => {
  return Math.floor(
    dayjs(date)
      .set("hour", 23)
      .set("minute", 59)
      .set("second", 59)
      .utc()
      .valueOf() / 1000
  );
};

// ---------------------------------------------------------------------------
// Hybrid Days + Calendar Expiry Field
// ---------------------------------------------------------------------------
const HybridExpiryInput: FC<{
  value: number | null;
  onChange: (val: number | null) => void;
  disabled?: boolean;
}> = ({ value, onChange, disabled }) => {
  const { isOpen, onOpen, onClose } = useDisclosure();
  const [focused, setFocused] = useState(false);
  const [draft, setDraft] = useState("");

  const computedDays = useMemo(() => {
    if (!value) return null;
    const target = dayjs(value * 1000);
    const diffHours = target.diff(dayjs(), "hour");
    return Math.max(0, Math.ceil(diffHours / 24));
  }, [value]);

  const displaySummary = useMemo(() => {
    if (!value) return "";
    const target = dayjs(value * 1000);
    const dateLabel = target.format("DD MMM YYYY");
    if (target.isBefore(dayjs())) {
      return `Expired (${dateLabel})`;
    }
    const d = computedDays ?? 0;
    return `${d} ${d === 1 ? "Day" : "Days"} · ${dateLabel}`;
  }, [value, computedDays]);

  const handleFocus = () => {
    setFocused(true);
    setDraft(computedDays !== null && computedDays > 0 ? String(computedDays) : "");
  };

  const handleBlur = () => {
    setFocused(false);
  };

  const handleTextChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const raw = e.target.value;
    setDraft(raw);
    const trimmed = raw.trim();
    if (!trimmed) {
      onChange(null);
      return;
    }
    const match = trimmed.match(/^(\d+)(?:\s*d(?:ays?)?)?$/i);
    if (match) {
      const days = parseInt(match[1], 10);
      if (days <= 0) {
        onChange(null);
      } else if (days <= 36500) {
        onChange(daysToExpireUnix(days));
      }
    }
  };

  const selectedDate = value ? dayjs(value * 1000).toDate() : undefined;

  return (
    <Popover
      isOpen={isOpen}
      onClose={onClose}
      placement="bottom-end"
      autoFocus={false}
      isLazy
    >
      <Flex
        alignItems="stretch"
        h="40px"
        borderRadius="8px"
        bg="#F8FAFC"
        border="1px solid #D5DAE6"
        overflow="hidden"
        transition="all 120ms ease-out"
        _focusWithin={{
          borderColor: "#5865F2",
          boxShadow: "0 0 0 1px #5865F2",
        }}
        _dark={{
          bg: "#171B26",
          borderColor: "#32384A",
          _focusWithin: {
            borderColor: "#BEC2FF",
            boxShadow: "0 0 0 1px #BEC2FF",
          },
        }}
      >
        <Box
          as="input"
          type="text"
          disabled={disabled}
          value={focused ? draft : displaySummary}
          onFocus={handleFocus}
          onBlur={handleBlur}
          onChange={handleTextChange}
          placeholder="Never expires (e.g. 30)"
          w="full"
          bg="transparent"
          border={0}
          px={3}
          fontSize="14px"
          color="#141824"
          _placeholder={{ color: "#6E748A" }}
          _focus={{ outline: "none" }}
          _dark={{
            color: "#DFE2F1",
            _placeholder: { color: "#8F8FA0" },
          }}
          className="tabular-nums"
        />

        {Boolean(value) && !disabled && (
          <Box
            as="button"
            type="button"
            aria-label="Clear expiry date"
            onClick={() => {
              setDraft("");
              onChange(null);
            }}
            px={1.5}
            display="inline-flex"
            alignItems="center"
            color="#8F8FA0"
            _hover={{ color: "#DFE2F1" }}
          >
            <MaterialIcon name="close" size={16} />
          </Box>
        )}

        <PopoverTrigger>
          <Box
            as="button"
            type="button"
            disabled={disabled}
            aria-label="Open calendar"
            onClick={() => (isOpen ? onClose() : onOpen())}
            px={2.5}
            display="inline-flex"
            alignItems="center"
            justifyContent="center"
            borderLeft="1px solid #D5DAE6"
            bg="#EEF1F8"
            color="#4A5065"
            transition="all 120ms ease-out"
            _hover={{ color: "#141824", bg: "#E2E7F2" }}
            _dark={{
              borderColor: "#32384A",
              bg: "#262A35",
              color: "#C6C5D7",
              _hover: { color: "#DFE2F1", bg: "#353945" },
            }}
          >
            <MaterialIcon name="calendar_today" size={17} />
          </Box>
        </PopoverTrigger>
      </Flex>

      <PopoverContent
        w="auto"
        minW="270px"
        bg="#FFFFFF"
        borderColor="#D5DAE6"
        _dark={{ bg: "#1B1F2A", borderColor: "#32384A" }}
        boxShadow="0 16px 40px rgba(0,0,0,0.5)"
        zIndex={99999}
      >
        <PopoverBody p={3}>
          <VStack spacing={2.5} align="stretch">
            <HStack spacing={1.5} justifyContent="space-between">
              {[7, 14, 30, 60, 90].map((d) => (
                <Box
                  key={d}
                  as="button"
                  type="button"
                  onClick={() => {
                    onChange(daysToExpireUnix(d));
                    setDraft(String(d));
                    onClose();
                  }}
                  flex="1"
                  py={1}
                  fontSize="11px"
                  fontWeight="600"
                  borderRadius="6px"
                  bg="#EEF1F8"
                  color="#343D9B"
                  _hover={{ bg: "#5865F2", color: "#FFFFFF" }}
                  _dark={{
                    bg: "#262A35",
                    color: "#BEC2FF",
                    _hover: { bg: "#5865F2", color: "#FFFDFF" },
                  }}
                >
                  {d}d
                </Box>
              ))}
            </HStack>

            <Box className="datepicker-panel" mx="auto">
              <ReactDatePicker
                inline
                minDate={new Date()}
                selected={selectedDate}
                onChange={(date: Date | null) => {
                  if (date) {
                    onChange(dateToExpireUnix(date));
                  } else {
                    onChange(null);
                  }
                  onClose();
                }}
              />
            </Box>
          </VStack>
        </PopoverBody>
      </PopoverContent>
    </Popover>
  );
};

// ---------------------------------------------------------------------------
// Custom Pill Switch (matches HTML mockup peer-checked switch)
// ---------------------------------------------------------------------------
const PillSwitch: FC<{
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
  ariaLabel: string;
}> = ({ checked, onChange, disabled, ariaLabel }) => (
  <Box
    as="button"
    type="button"
    role="switch"
    aria-checked={checked}
    aria-label={ariaLabel}
    disabled={disabled}
    onClick={() => !disabled && onChange(!checked)}
    position="relative"
    display="inline-flex"
    alignItems="center"
    w="44px"
    h="24px"
    borderRadius="full"
    bg={checked ? "#5865F2" : "#D5DAE6"}
    border="1px solid"
    borderColor={checked ? "#5865F2" : "#C5CBD8"}
    transition="all 140ms ease-out"
    cursor={disabled ? "not-allowed" : "pointer"}
    opacity={disabled ? 0.6 : 1}
    _dark={{
      bg: checked ? "#5865F2" : "#313540",
      borderColor: checked ? "#5865F2" : "#454B5E",
    }}
  >
    <Box
      as="span"
      w="16px"
      h="16px"
      borderRadius="full"
      bg="#FFFFFF"
      _dark={{ bg: "#DFE2F1" }}
      transform={checked ? "translateX(22px)" : "translateX(3px)"}
      transition="transform 140ms ease-out"
      boxShadow="0 1px 2px rgba(0,0,0,0.25)"
    />
  </Box>
);

const fieldLabelProps = {
  fontSize: "12px",
  lineHeight: "16px",
  letterSpacing: "0.4px",
  fontWeight: "600",
  color: "#4A5065",
  _dark: { color: "#C6C5D7" },
};

const monoInputProps = {
  w: "full",
  h: "40px",
  borderRadius: "8px",
  px: 3,
  fontSize: "14px",
  fontFamily: "mono",
  bg: "#F8FAFC",
  border: "1px solid #D5DAE6",
  color: "#141824",
  transition: "all 120ms ease-out",
  _placeholder: { color: "#6E748A" },
  _focus: {
    outline: "none",
    borderColor: "#5865F2",
    boxShadow: "0 0 0 1px #5865F2",
  },
  _disabled: {
    opacity: 0.65,
    cursor: "not-allowed",
  },
  _dark: {
    bg: "#171B26",
    borderColor: "#32384A",
    color: "#DFE2F1",
    _placeholder: { color: "#8F8FA0" },
    _focus: {
      outline: "none",
      borderColor: "#BEC2FF",
      boxShadow: "0 0 0 1px #BEC2FF",
    },
  },
};

// ---------------------------------------------------------------------------
// Main UserDialog Component
// ---------------------------------------------------------------------------
export const UserDialog: FC<UserDialogProps> = () => {
  const {
    editingUser,
    isCreatingNewUser,
    onCreateUser,
    editUser,
    fetchUserUsage,
    onEditingUser,
    createUser,
    onDeletingUser,
    inbounds: inboundsMap,
  } = useDashboard();

  const isEditing = Boolean(editingUser);
  const isOpen = isCreatingNewUser || isEditing;
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const toast = useToast();
  const { t, i18n } = useTranslation();
  const { colorMode } = useColorMode();

  const [activeMode, setActiveMode] = useState<AccountMode>("xray");
  const [savedXrayProxies, setSavedXrayProxies] = useState<XrayProtocol[]>([]);
  const [expandedProto, setExpandedProto] = useState<XrayProtocol | null>(null);
  const [showNote, setShowNote] = useState(false);
  const [usageVisible, setUsageVisible] = useState(false);
  const [randomSpin, setRandomSpin] = useState(false);
  const [randomPassSpin, setRandomPassSpin] = useState(false);
  const [randomTrojanPassSpin, setRandomTrojanPassSpin] = useState(false);

  const form = useForm<FormType>({
    defaultValues: getDefaultValues(),
    resolver: zodResolver(schema),
  });

  const [dataLimit, userStatus, selectedProxies, watchedInbounds, watchedNote] =
    useWatch({
      control: form.control,
      name: [
        "data_limit",
        "status",
        "selected_proxies",
        "inbounds",
        "note",
      ],
    });

  const isDark = colorMode === "dark";
  const isEn = (i18n.language || "id").toLowerCase().startsWith("en");
  const L = (idText: string, enText: string) => (isEn ? enText : idText);
  const [usageLoading, setUsageLoading] = useState(false);
  const [userUsageRows, setUserUsageRows] = useState<
    { node_name: string; used_traffic: number }[]
  >([]);
  const [userTimeseries, setUserTimeseries] = useState<{
    granularity: "hour" | "day";
    points: { timestamp: string; used_traffic: number }[];
  }>({ granularity: "day", points: [] });
  const [usageFilter, setUsageFilter] = useState("1m");

  const fetchUsageWithFilter = (query: FilterUsageType) => {
    if (!editingUser) return;
    setUsageLoading(true);
    Promise.all([
      fetchUserUsage(editingUser, query).catch(() => ({ usages: [] })),
      fetch<{
        granularity: "hour" | "day";
        points: { timestamp: string; used_traffic: number }[];
      }>(`/user/${encodeURIComponent(editingUser.username)}/usage/timeseries`, {
        query,
      }).catch(() => ({ granularity: "day" as const, points: [] })),
    ])
      .then(([data, ts]: [any, any]) => {
        const list: { node_name: string; used_traffic: number }[] = [];
        if (data?.usages) {
          for (const key in data.usages) {
            const entry = data.usages[key];
            list.push({
              node_name: entry.node_name || `Node ${key}`,
              used_traffic: Number(entry.used_traffic || 0),
            });
          }
        }
        list.sort((a, b) => b.used_traffic - a.used_traffic);
        setUserUsageRows(list);
        setUserTimeseries(ts || { granularity: "day", points: [] });
      })
      .finally(() => {
        setUsageLoading(false);
      });
  };

  const userChartCategories = useMemo(
    () =>
      userTimeseries.points.map((p) =>
        formatBucketLabel(p.timestamp, userTimeseries.granularity)
      ),
    [userTimeseries]
  );

  const userChartSeries = useMemo(
    () => [
      {
        name: "Traffic",
        data: userTimeseries.points.map((p) => p.used_traffic),
      },
    ],
    [userTimeseries]
  );

  const userChartOptions: ApexOptions = useMemo(
    () => ({
      chart: {
        type: "area",
        toolbar: { show: false },
        zoom: { enabled: false },
        background: "transparent",
        fontFamily: "inherit",
      },
      theme: { mode: isDark ? "dark" : "light" },
      colors: ["#5865F2"],
      stroke: { curve: "straight", width: 2.5 },
      fill: {
        type: "gradient",
        gradient: {
          shadeIntensity: 1,
          opacityFrom: isDark ? 0.32 : 0.24,
          opacityTo: 0.02,
          stops: [0, 95, 100],
        },
      },
      dataLabels: { enabled: false },
      markers: {
        size: userTimeseries.points.length <= 15 ? 3.5 : 0,
        strokeWidth: 2,
        hover: { size: 5 },
      },
      grid: {
        borderColor: isDark ? "#282D3D" : "#E2E6F0",
        strokeDashArray: 4,
        padding: { left: 6, right: 10 },
      },
      xaxis: {
        type: "category",
        categories: userChartCategories,
        axisBorder: { show: false },
        axisTicks: { show: false },
        labels: {
          style: {
            colors: isDark ? "#8E95A9" : "#687086",
            fontSize: "10.5px",
          },
          rotate: -25,
          hideOverlappingLabels: true,
        },
      },
      yaxis: {
        min: 0,
        forceNiceScale: true,
        labels: {
          style: {
            colors: isDark ? "#8E95A9" : "#687086",
            fontSize: "10.5px",
          },
          formatter: (val: number) => safeFormatBytes(val),
        },
      },
      tooltip: {
        theme: isDark ? "dark" : "light",
        y: {
          formatter: (val: number) => safeFormatBytes(val),
        },
      },
      legend: { show: false },
    }),
    [isDark, userChartCategories, userTimeseries.points.length]
  );

  // Initialize modal state whenever opened for Create or Edit
  useEffect(() => {
    if (!isOpen) return;
    setError(null);
    setExpandedProto(null);

    if (editingUser) {
      const formatted = formatUser(editingUser);
      form.reset(formatted);
      const keys = Object.keys(editingUser.proxies || {});
      const hasSsh = keys.includes("ssh");
      const xrayKeys = keys.filter((k) => k !== "ssh") as XrayProtocol[];

      if (hasSsh && xrayKeys.length === 0) {
        setActiveMode("ssh");
        setSavedXrayProxies(getDefaultXrayProtocols());
      } else {
        setActiveMode("xray");
        setSavedXrayProxies(
          xrayKeys.length > 0 ? xrayKeys : getDefaultXrayProtocols()
        );
      }
      setShowNote(Boolean(editingUser.note));
      fetchUsageWithFilter({
        start: dayjs().utc().subtract(30, "day").format("YYYY-MM-DDTHH:00:00"),
      });
    } else {
      const defaults = getDefaultValues();
      const defaultXray = getDefaultXrayProtocols();
      const startMode: AccountMode = defaultXray.length > 0 ? "xray" : "ssh";
      defaults.selected_proxies = (
        startMode === "xray" ? defaultXray : ["ssh"]
      ) as ProxyKeys;
      form.reset(defaults);
      setActiveMode(startMode);
      setSavedXrayProxies(defaultXray);
      setShowNote(false);
    }
  }, [isOpen, editingUser]);

  const switchMode = (nextMode: AccountMode) => {
    if (nextMode === activeMode || loading) return;
    setError(null);
    setExpandedProto(null);

    if (nextMode === "ssh") {
      const currentXray = (selectedProxies || []).filter(
        (p) => p !== "ssh"
      ) as XrayProtocol[];
      if (currentXray.length > 0) {
        setSavedXrayProxies(currentXray);
      }
      form.setValue("selected_proxies", ["ssh"], { shouldValidate: true });
      const sshTags = inboundsMap.get("ssh")?.map((i) => i.tag) || ["SSH"];
      form.setValue("inbounds.ssh", sshTags);
    } else {
      const fallback = getDefaultXrayProtocols();
      const restore =
        savedXrayProxies.length > 0 ? savedXrayProxies : fallback;
      form.setValue("selected_proxies", restore as ProxyKeys, {
        shouldValidate: true,
      });
      restore.forEach((proto) => {
        const cur = form.getValues(`inbounds.${proto}`);
        if (!cur || cur.length === 0) {
          const tags = inboundsMap.get(proto)?.map((i) => i.tag) || [];
          if (tags.length > 0) {
            form.setValue(`inbounds.${proto}`, tags);
          }
        }
      });
    }
    setActiveMode(nextMode);
  };

  const toggleXrayProtocol = (proto: XrayProtocol) => {
    if (loading) return;
    const current = ((selectedProxies || []) as string[]).filter(
      (p) => p !== "ssh"
    ) as XrayProtocol[];
    const exists = current.includes(proto);
    let next: XrayProtocol[];
    if (exists) {
      next = current.filter((p) => p !== proto);
      if (expandedProto === proto) setExpandedProto(null);
    } else {
      next = [...current, proto];
      const tags = inboundsMap.get(proto)?.map((i) => i.tag) || [];
      if (tags.length > 0) {
        form.setValue(`inbounds.${proto}`, tags);
      }
    }
    setSavedXrayProxies(next);
    form.setValue("selected_proxies", next as ProxyKeys, {
      shouldValidate: true,
    });
  };

  const toggleInboundTag = (proto: XrayProtocol, tag: string) => {
    const currentTags: string[] = watchedInbounds?.[proto] || [];
    const exists = currentTags.includes(tag);
    const nextTags = exists
      ? currentTags.filter((tItem) => tItem !== tag)
      : [...currentTags, tag];
    form.setValue(`inbounds.${proto}`, nextTags);
    if (nextTags.length === 0) {
      const nextProxies = ((selectedProxies || []) as string[]).filter(
        (p) => p !== proto
      ) as ProxyKeys;
      form.setValue("selected_proxies", nextProxies, { shouldValidate: true });
      setExpandedProto(null);
    }
  };

  const submit = (values: FormType) => {
    setError(null);
    const activeProxies: ProxyKeys =
      activeMode === "ssh"
        ? ["ssh"]
        : ((values.selected_proxies || []).filter(
            (p) => p !== "ssh"
          ) as ProxyKeys);

    if (activeProxies.length === 0) {
      setError(t("userDialog.selectOneProtocol"));
      return;
    }

    const hadExistingSsh = Boolean(editingUser?.proxies?.ssh);
    const sshPass = (values.proxies?.ssh?.password || "").trim();
    if (activeMode === "ssh" && !sshPass && (!isEditing || !hadExistingSsh)) {
      setError(t("userDialog.sshPasswordRequired"));
      return;
    }

    setLoading(true);
    const methods = { edited: editUser, created: createUser };
    const method = isEditing ? "edited" : "created";

    const { selected_proxies: _ignored, ...rest } = values;

    const body: UserCreate = {
      ...rest,
      xray_max_ip: activeMode === "xray" ? (values.xray_max_ip ?? null) : null,
      data_limit: values.data_limit,
      proxies: mergeProxies(activeProxies, values.proxies),
      inbounds: buildInboundsForProxies(activeProxies, values.inbounds),
      data_limit_reset_strategy: values.data_limit_reset_strategy || "no_reset",
      status:
        values.status === "active" ||
        values.status === "disabled" ||
        values.status === "on_hold"
          ? values.status
          : "active",
    };

    methods[method](body)
      .then(() => {
        toast({
          title: t(
            isEditing ? "userDialog.userEdited" : "userDialog.userCreated",
            { username: values.username }
          ),
          status: "success",
          isClosable: true,
          position: "top",
          duration: 3000,
        });
        onClose();
      })
      .catch((err) => {
        const detail = err?.response?._data?.detail;
        if (err?.response?.status === 409 || err?.response?.status === 400) {
          setError(typeof detail === "string" ? detail : "Request failed");
        } else if (err?.response?.status === 422 && detail) {
          if (typeof detail === "string") {
            setError(detail);
          } else if (Array.isArray(detail)) {
            setError(detail[0]?.msg || "Validation error");
          } else if (typeof detail === "object") {
            Object.keys(detail).forEach((key) => {
              setError(String(detail[key]));
            });
          }
        } else {
          setError("Something went wrong");
        }
      })
      .finally(() => {
        setLoading(false);
      });
  };

  const onClose = () => {
    form.reset(getDefaultValues());
    onCreateUser(false);
    onEditingUser(null);
    setError(null);
    setUsageVisible(false);
    setExpandedProto(null);
    setUsageFilter("1m");
  };

  const handleResetUsage = () => {
    useDashboard.setState({ resetUsageUser: editingUser });
  };

  const handleRevokeSubscription = () => {
    useDashboard.setState({ revokeSubscriptionUser: editingUser });
  };

  const disabled = loading;
  const isOnHold = userStatus === "on_hold";

  const expandedProtoInbounds: InboundType[] = expandedProto
    ? (inboundsMap.get(expandedProto as ProtocolType) as InboundType[]) || []
    : [];

  return (
    <Modal isOpen={isOpen} onClose={onClose} size="xl" isCentered={false}>
      <ModalOverlay bg="blackAlpha.700" backdropFilter="blur(6px)" />
      <FormProvider {...form}>
        <ModalContent
          mx={3}
          my={{ base: 4, md: 12 }}
          maxW="576px"
          bg="#FFFFFF"
          border="1px solid #D5DAE6"
          _dark={{ bg: "#1B1F2A", borderColor: "#32384A" }}
          borderRadius="16px"
          overflow="hidden"
          boxShadow="0 24px 64px rgba(0, 0, 0, 0.55)"
        >
          <form onSubmit={form.handleSubmit(submit)}>
            {/* Modal Header */}
            <Flex
              as="header"
              px={6}
              py={4}
              borderBottom="1px solid #D5DAE6"
              _dark={{ borderColor: "#32384A" }}
              alignItems="center"
              justifyContent="space-between"
              gap={4}
            >
              <HStack spacing={3} minW={0}>
                <Flex
                  w="36px"
                  h="36px"
                  borderRadius="8px"
                  bg="#5865F2"
                  color="#FFFDFF"
                  alignItems="center"
                  justifyContent="center"
                  flexShrink={0}
                >
                  <MaterialIcon
                    name={isEditing ? "edit" : "person_add"}
                    size={20}
                  />
                </Flex>
                <Flex direction="column" minW={0}>
                  <Heading
                    as="h2"
                    fontFamily="heading"
                    fontSize="18px"
                    lineHeight="24px"
                    fontWeight="600"
                    color="#141824"
                    _dark={{ color: "#DFE2F1" }}
                    noOfLines={1}
                  >
                    {isEditing
                      ? `${t("userDialog.editUserTitle")} · ${editingUser?.username}`
                      : t("createNewUser")}
                  </Heading>
                  <Text
                    fontSize="12px"
                    lineHeight="16px"
                    color="#4A5065"
                    _dark={{ color: "#C6C5D7" }}
                    noOfLines={1}
                  >
                    Configure account credentials, quota, and tunnel mode
                  </Text>
                </Flex>
              </HStack>

              <Box
                as="button"
                type="button"
                aria-label="Close modal"
                disabled={disabled}
                onClick={onClose}
                display="inline-flex"
                alignItems="center"
                justifyContent="center"
                w="36px"
                h="36px"
                borderRadius="8px"
                bg="#EEF1F8"
                border="1px solid #D5DAE6"
                color="#4A5065"
                transition="all 120ms ease-out"
                _hover={{ bg: "#E2E7F2", color: "#141824" }}
                _dark={{
                  bg: "#262A35",
                  borderColor: "#32384A",
                  color: "#C6C5D7",
                  _hover: { bg: "#353945", color: "#DFE2F1" },
                }}
              >
                <MaterialIcon name="close" size={18} />
              </Box>
            </Flex>

            {/* Modal Form Body */}
            <ModalBody p={6}>
              <Flex direction="column" gap={5}>
                {/* 1. Mode Switcher: Xray vs SSH */}
                <Flex direction="column" gap={2}>
                  <Text {...fieldLabelProps}>
                    {t("mode", { defaultValue: "Mode" })}
                  </Text>
                  <SimpleGrid
                    role="tablist"
                    aria-label="Account mode"
                    columns={2}
                    spacing={2}
                    p="4px"
                    borderRadius="8px"
                    bg="#F4F6FB"
                    border="1px solid #D5DAE6"
                    _dark={{ bg: "#171B26", borderColor: "#32384A" }}
                  >
                    {(
                      [
                        { key: "xray", label: "Xray", icon: "hub" },
                        { key: "ssh", label: "SSH", icon: "terminal" },
                      ] as const
                    ).map((tab) => {
                      const selected = activeMode === tab.key;
                      return (
                        <Box
                          key={tab.key}
                          as="button"
                          type="button"
                          role="tab"
                          aria-selected={selected}
                          onClick={() => switchMode(tab.key)}
                          display="flex"
                          alignItems="center"
                          justifyContent="center"
                          gap={2}
                          py={2}
                          px={3}
                          borderRadius="6px"
                          fontSize="14px"
                          fontWeight="600"
                          letterSpacing="0.1px"
                          transition="all 120ms ease-out"
                          bg={selected ? "#5865F2" : "transparent"}
                          color={selected ? "#FFFDFF" : "#4A5065"}
                          _hover={
                            selected
                              ? undefined
                              : { bg: "#EEF1F8", color: "#141824" }
                          }
                          _dark={{
                            bg: selected ? "#5865F2" : "transparent",
                            color: selected ? "#FFFDFF" : "#C6C5D7",
                            _hover: selected
                              ? undefined
                              : { bg: "#262A35", color: "#DFE2F1" },
                          }}
                        >
                          <MaterialIcon name={tab.icon} size={18} />
                          <span>{tab.label}</span>
                        </Box>
                      );
                    })}
                  </SimpleGrid>
                </Flex>

                {/* 2. Username + On Hold / Status */}
                <Grid
                  templateColumns={{ base: "1fr", sm: "repeat(4, 1fr)" }}
                  gap={4}
                  alignItems="end"
                >
                  <GridItem colSpan={{ base: 1, sm: 3 }}>
                    <FormControl
                      isInvalid={Boolean(form.formState.errors.username)}
                    >
                      <Flex
                        alignItems="center"
                        justifyContent="space-between"
                        mb={1.5}
                      >
                        <Text {...fieldLabelProps}>{t("username")}</Text>
                        {!isEditing && (
                          <Box
                            as="button"
                            type="button"
                            onClick={() => {
                              setRandomSpin(true);
                              form.setValue("username", randomAlphaNum(6), {
                                shouldValidate: true,
                              });
                              setTimeout(() => setRandomSpin(false), 320);
                            }}
                            display="inline-flex"
                            alignItems="center"
                            gap={1}
                            fontSize="11px"
                            fontWeight="600"
                            letterSpacing="0.4px"
                            color="#5865F2"
                            _hover={{ color: "#3F4CDA" }}
                            _dark={{
                              color: "#BEC2FF",
                              _hover: { color: "#DFE2F1" },
                            }}
                          >
                            <MaterialIcon
                              name="autorenew"
                              size={15}
                              className={classNames({
                                "animate-spin": randomSpin,
                              })}
                            />
                            <span>Random</span>
                          </Box>
                        )}
                      </Flex>
                      <Box
                        as="input"
                        type="text"
                        placeholder="Enter username"
                        disabled={disabled || isEditing}
                        {...monoInputProps}
                        {...form.register("username")}
                      />
                    </FormControl>
                  </GridItem>

                  <GridItem colSpan={{ base: 1, sm: 1 }}>
                    <Controller
                      name="status"
                      control={form.control}
                      render={({ field }) => {
                        const showOnHoldToggle =
                          !isEditing || editingUser?.status === "on_hold";
                        const label = showOnHoldToggle
                          ? t("userDialog.onHold")
                          : t("status.active");
                        const checked = showOnHoldToggle
                          ? field.value === "on_hold"
                          : field.value !== "disabled";

                        return (
                          <Flex
                            direction={{ base: "row", sm: "column" }}
                            alignItems={{ base: "center", sm: "flex-start" }}
                            justifyContent="space-between"
                            gap={2}
                            pb={1.5}
                          >
                            <Text {...fieldLabelProps} whiteSpace="nowrap">
                              {label}
                            </Text>
                            <PillSwitch
                              ariaLabel={label}
                              disabled={disabled}
                              checked={checked}
                              onChange={(next) => {
                                if (showOnHoldToggle) {
                                  if (next) {
                                    form.setValue("expire", null);
                                    field.onChange("on_hold");
                                  } else {
                                    form.setValue(
                                      "on_hold_expire_duration",
                                      null
                                    );
                                    field.onChange("active");
                                  }
                                } else {
                                  field.onChange(next ? "active" : "disabled");
                                }
                              }}
                            />
                          </Flex>
                        );
                      }}
                    />
                  </GridItem>
                </Grid>

                {/* 3. Data Limit & Expiry Date (2 columns) */}
                <SimpleGrid columns={{ base: 1, sm: 2 }} spacing={4}>
                  {/* Data Limit */}
                  <Flex direction="column" gap={1.5}>
                    <Text {...fieldLabelProps}>
                      {t("userDialog.dataLimit")}
                    </Text>
                    <Controller
                      control={form.control}
                      name="data_limit"
                      render={({ field }) => (
                        <Flex
                          alignItems="stretch"
                          h="40px"
                          borderRadius="8px"
                          bg="#F8FAFC"
                          border="1px solid #D5DAE6"
                          overflow="hidden"
                          transition="all 120ms ease-out"
                          _focusWithin={{
                            borderColor: "#5865F2",
                            boxShadow: "0 0 0 1px #5865F2",
                          }}
                          _dark={{
                            bg: "#171B26",
                            borderColor: "#32384A",
                            _focusWithin: {
                              borderColor: "#BEC2FF",
                              boxShadow: "0 0 0 1px #BEC2FF",
                            },
                          }}
                        >
                          <Box
                            as="input"
                            type="number"
                            min="0"
                            step="any"
                            placeholder="Unlimited"
                            disabled={disabled}
                            value={
                              field.value !== null &&
                              field.value !== undefined &&
                              Number(field.value) > 0
                                ? String(field.value)
                                : field.value === 0
                                ? ""
                                : field.value || ""
                            }
                            onChange={(
                              e: React.ChangeEvent<HTMLInputElement>
                            ) => field.onChange(e.target.value)}
                            w="full"
                            bg="transparent"
                            border={0}
                            px={3}
                            fontSize="14px"
                            color="#141824"
                            _placeholder={{ color: "#6E748A" }}
                            _focus={{ outline: "none" }}
                            _dark={{
                              color: "#DFE2F1",
                              _placeholder: { color: "#8F8FA0" },
                            }}
                            className="tabular-nums"
                          />
                          <Flex
                            px={3}
                            alignItems="center"
                            fontSize="12px"
                            fontWeight="600"
                            bg="#EEF1F8"
                            color="#4A5065"
                            borderLeft="1px solid #D5DAE6"
                            _dark={{
                              bg: "#262A35",
                              color: "#C6C5D7",
                              borderColor: "#32384A",
                            }}
                          >
                            GB
                          </Flex>
                        </Flex>
                      )}
                    />
                  </Flex>

                  {/* Expiry Date OR On-Hold Duration */}
                  <Flex direction="column" gap={1.5}>
                    <Text {...fieldLabelProps}>
                      {isOnHold
                        ? t("userDialog.onHoldExpireDuration")
                        : t("userDialog.expiryDate")}
                    </Text>

                    {isOnHold ? (
                      <Controller
                        control={form.control}
                        name="on_hold_expire_duration"
                        render={({ field }) => (
                          <Flex
                            alignItems="stretch"
                            h="40px"
                            borderRadius="8px"
                            bg="#F8FAFC"
                            border="1px solid"
                            borderColor={
                              form.formState.errors.on_hold_expire_duration
                                ? "#E53E3E"
                                : "#D5DAE6"
                            }
                            overflow="hidden"
                            _focusWithin={{
                              borderColor: "#5865F2",
                              boxShadow: "0 0 0 1px #5865F2",
                            }}
                            _dark={{
                              bg: "#171B26",
                              borderColor: form.formState.errors
                                .on_hold_expire_duration
                                ? "#FFB4AB"
                                : "#32384A",
                              _focusWithin: {
                                borderColor: "#BEC2FF",
                                boxShadow: "0 0 0 1px #BEC2FF",
                              },
                            }}
                          >
                            <Box
                              as="input"
                              type="number"
                              min="1"
                              placeholder="30"
                              disabled={disabled}
                              value={field.value ? String(field.value) : ""}
                              onChange={(
                                e: React.ChangeEvent<HTMLInputElement>
                              ) => {
                                form.setValue("expire", null);
                                field.onChange(e.target.value);
                              }}
                              w="full"
                              bg="transparent"
                              border={0}
                              px={3}
                              fontSize="14px"
                              color="#141824"
                              _placeholder={{ color: "#6E748A" }}
                              _focus={{ outline: "none" }}
                              _dark={{
                                color: "#DFE2F1",
                                _placeholder: { color: "#8F8FA0" },
                              }}
                              className="tabular-nums"
                            />
                            <Flex
                              px={3}
                              alignItems="center"
                              fontSize="12px"
                              fontWeight="600"
                              bg="#EEF1F8"
                              color="#4A5065"
                              borderLeft="1px solid #D5DAE6"
                              _dark={{
                                bg: "#262A35",
                                color: "#C6C5D7",
                                borderColor: "#32384A",
                              }}
                            >
                              {t("userDialog.days")}
                            </Flex>
                          </Flex>
                        )}
                      />
                    ) : (
                      <Controller
                        control={form.control}
                        name="expire"
                        render={({ field }) => (
                          <HybridExpiryInput
                            disabled={disabled}
                            value={field.value}
                            onChange={(unixVal) => {
                              form.setValue("on_hold_expire_duration", null);
                              field.onChange(unixVal);
                            }}
                          />
                        )}
                      />
                    )}
                  </Flex>
                </SimpleGrid>

                {/* Periodic Usage Reset (always visible in Create & Edit) */}
                <Flex direction="column" gap={1.5}>
                  <Text {...fieldLabelProps}>
                    {t("userDialog.periodicUsageReset")}
                  </Text>
                  <Controller
                    control={form.control}
                    name="data_limit_reset_strategy"
                    render={({ field }) => (
                      <Select
                        h="38px"
                        fontSize="13px"
                        borderRadius="8px"
                        icon={<MaterialIcon name="expand_more" size={18} />}
                        iconColor="#687086"
                        {...field}
                        disabled={disabled}
                        bg="#F8FAFC"
                        borderColor="#D5DAE6"
                        color="#141824"
                        _dark={{
                          bg: "#171B26",
                          borderColor: "#32384A",
                          color: "#DFE2F1",
                          iconColor: "#9AA3B8",
                        }}
                        sx={darkSelectSx}
                      >
                        {resetStrategy.map((s) => (
                          <option key={s.value} value={s.value}>
                            {t("userDialog.resetStrategy" + s.title)}
                          </option>
                        ))}
                      </Select>
                    )}
                  />
                </Flex>

                {/* 4A. Xray Protocols Tab Panel */}
                {activeMode === "xray" && (
                  <Flex
                    as="section"
                    role="tabpanel"
                    direction="column"
                    gap={3.5}
                  >
                    {/* Xray Max Devices (same style as SSH Max Devices) */}
                    <Flex direction="column" gap={1.5}>
                      <Flex
                        alignItems="center"
                        justifyContent="space-between"
                        gap={2}
                      >
                        <Text {...fieldLabelProps}>
                          {t("userDialog.sshMaxIp")}
                        </Text>
                        <Text
                          fontSize="11px"
                          color="#6E748A"
                          _dark={{ color: "#8F8FA0" }}
                        >
                          Max simultaneous IPs (blank = unlimited)
                        </Text>
                      </Flex>
                      <Flex
                        alignItems="stretch"
                        h="40px"
                        borderRadius="8px"
                        bg="#F8FAFC"
                        border="1px solid #D5DAE6"
                        overflow="hidden"
                        transition="all 120ms ease-out"
                        _focusWithin={{
                          borderColor: "#5865F2",
                          boxShadow: "0 0 0 1px #5865F2",
                        }}
                        _dark={{
                          bg: "#171B26",
                          borderColor: "#32384A",
                          _focusWithin: {
                            borderColor: "#BEC2FF",
                            boxShadow: "0 0 0 1px #BEC2FF",
                          },
                        }}
                      >
                        <Box
                          as="input"
                          type="number"
                          min={0}
                          placeholder="Unlimited"
                          disabled={disabled}
                          w="full"
                          bg="transparent"
                          border={0}
                          px={3}
                          fontSize="14px"
                          fontFamily="mono"
                          color="#141824"
                          _placeholder={{ color: "#6E748A" }}
                          _focus={{ outline: "none" }}
                          _dark={{
                            color: "#DFE2F1",
                            _placeholder: { color: "#8F8FA0" },
                          }}
                          className="tabular-nums"
                          {...form.register("xray_max_ip")}
                        />
                        <Flex
                          px={3}
                          alignItems="center"
                          fontSize="12px"
                          fontWeight="600"
                          bg="#EEF1F8"
                          color="#4A5065"
                          borderLeft="1px solid #D5DAE6"
                          _dark={{
                            bg: "#262A35",
                            color: "#C6C5D7",
                            borderColor: "#32384A",
                          }}
                        >
                          IP
                        </Flex>
                      </Flex>
                    </Flex>

                    <Flex direction="column" gap={2}>
                      <Flex
                        alignItems="center"
                        justifyContent="space-between"
                        gap={2}
                      >
                        <Text {...fieldLabelProps}>
                          {t("userDialog.protocols")}
                        </Text>
                        <Text
                          fontSize="12px"
                          color="#6E748A"
                          _dark={{ color: "#8F8FA0" }}
                        >
                          Select one or more inbound protocols
                        </Text>
                      </Flex>

                      {(() => {
                        const visibleXrayProtocols = XRAY_PROTOCOLS.filter((proto) => {
                          const protoInbounds = (inboundsMap.get(proto.key) as InboundType[]) || [];
                          const isSelected = ((selectedProxies || []) as string[]).includes(proto.key);
                          return protoInbounds.length > 0 || isSelected;
                        });
                        return (
                      <SimpleGrid columns={{ base: 1, sm: visibleXrayProtocols.length === 3 ? 3 : 2 }} spacing={2}>
                        {visibleXrayProtocols.map((proto) => {
                          const protoInbounds =
                            (inboundsMap.get(proto.key) as InboundType[]) || [];
                          const isSelected = (
                            (selectedProxies || []) as string[]
                          ).includes(proto.key);
                          const isNodeDisabled =
                            protoInbounds.length === 0 && !isSelected;
                          const isExpanded = expandedProto === proto.key;

                          return (
                            <Box
                              key={proto.key}
                              role="button"
                              tabIndex={isNodeDisabled || disabled ? -1 : 0}
                              aria-disabled={isNodeDisabled || disabled}
                              aria-pressed={isSelected}
                              onClick={() =>
                                !isNodeDisabled &&
                                !disabled &&
                                toggleXrayProtocol(proto.key)
                              }
                              onKeyDown={(e: React.KeyboardEvent) => {
                                if (
                                  !isNodeDisabled &&
                                  !disabled &&
                                  (e.key === "Enter" || e.key === " ")
                                ) {
                                  e.preventDefault();
                                  toggleXrayProtocol(proto.key);
                                }
                              }}
                              h="40px"
                              px={3}
                              borderRadius="8px"
                              display="flex"
                              alignItems="center"
                              justifyContent="space-between"
                              gap={2}
                              cursor={
                                isNodeDisabled ? "not-allowed" : "pointer"
                              }
                              transition="all 120ms ease-out"
                              bg={isSelected ? "#E5E8FF" : "#F8FAFC"}
                              border="1px solid"
                              borderColor={isSelected ? "#5865F2" : "#D5DAE6"}
                              _hover={
                                isNodeDisabled || isSelected
                                  ? undefined
                                  : { bg: "#EEF1F8" }
                              }
                              _dark={{
                                bg: isSelected ? "#3F447D" : "#171B26",
                                borderColor: isSelected ? "#BEC2FF" : "#32384A",
                                _hover:
                                  isNodeDisabled || isSelected
                                    ? undefined
                                    : { bg: "#262A35" },
                              }}
                            >
                              <HStack spacing={2} minW={0}>
                                <Box
                                  color={
                                    isNodeDisabled
                                      ? "#8F8FA0"
                                      : isSelected
                                      ? "#343D9B"
                                      : "#4A5065"
                                  }
                                  _dark={{
                                    color: isNodeDisabled
                                      ? "#8F8FA0"
                                      : isSelected
                                      ? "#AEB4F4"
                                      : "#C6C5D7",
                                  }}
                                  flexShrink={0}
                                  display="inline-flex"
                                >
                                  <MaterialIcon name={proto.icon} size={18} />
                                </Box>
                                <Text
                                  fontSize="14px"
                                  lineHeight="20px"
                                  fontWeight="600"
                                  color={
                                    isNodeDisabled ? "#8F8FA0" : "#141824"
                                  }
                                  _dark={{
                                    color: isNodeDisabled
                                      ? "#8F8FA0"
                                      : "#DFE2F1",
                                  }}
                                  noOfLines={1}
                                >
                                  {proto.label}
                                </Text>
                              </HStack>

                              <HStack spacing={1} flexShrink={0}>
                                {isNodeDisabled && (
                                  <Text
                                    fontSize="11px"
                                    color="#8F8FA0"
                                    mr={0.5}
                                  >
                                    Disabled
                                  </Text>
                                )}
                                {isSelected && !isNodeDisabled && (
                                  <Tooltip
                                    label={`${proto.label} options`}
                                    placement="top"
                                  >
                                    <Box
                                      as="span"
                                      role="button"
                                      tabIndex={0}
                                      aria-label={`${proto.label} settings`}
                                      onClick={(e: React.MouseEvent) => {
                                        e.stopPropagation();
                                        setExpandedProto(
                                          isExpanded ? null : proto.key
                                        );
                                      }}
                                      p={1}
                                      borderRadius="6px"
                                      color="#343D9B"
                                      bg={
                                        isExpanded
                                          ? "rgba(88,101,242,0.18)"
                                          : "transparent"
                                      }
                                      _hover={{ bg: "rgba(255,255,255,0.14)" }}
                                      _dark={{ color: "#DFE2F1" }}
                                      display="inline-flex"
                                    >
                                      <MaterialIcon name="tune" size={16} />
                                    </Box>
                                  </Tooltip>
                                )}

                                <Box
                                  color={
                                    isNodeDisabled
                                      ? "#8F8FA0"
                                      : isSelected
                                      ? "#5865F2"
                                      : "#8F8FA0"
                                  }
                                  _dark={{
                                    color: isNodeDisabled
                                      ? "#8F8FA0"
                                      : isSelected
                                      ? "#BEC2FF"
                                      : "#8F8FA0",
                                  }}
                                  display="inline-flex"
                                >
                                  <MaterialIcon
                                    name={
                                      isNodeDisabled
                                        ? "block"
                                        : isSelected
                                        ? "check_circle"
                                        : "radio_button_unchecked"
                                    }
                                    size={18}
                                  />
                                </Box>
                              </HStack>
                            </Box>
                          );
                        })}
                      </SimpleGrid>
                        );
                      })()}
                    </Flex>

                    {/* Dedicated Trojan Password input whenever Trojan is selected */}
                    {((selectedProxies || []) as string[]).includes("trojan") && (
                      <Flex direction="column" gap={1.5}>
                        <Flex
                          alignItems="center"
                          justifyContent="space-between"
                          gap={2}
                        >
                          <Text {...fieldLabelProps}>
                            {t("userDialog.trojanPassword", {
                              defaultValue: L("Password Trojan", "Trojan Password"),
                            })}
                          </Text>
                          <HStack spacing={2.5}>
                            <Text
                              fontSize="11px"
                              color="#6E748A"
                              _dark={{ color: "#8F8FA0" }}
                              display={{ base: "none", sm: "inline" }}
                            >
                              {L("Kosongkan = acak otomatis", "Leave blank = auto")}
                            </Text>
                            <Box
                              as="button"
                              type="button"
                              disabled={disabled}
                              onClick={() => {
                                setRandomTrojanPassSpin(true);
                                form.setValue(
                                  "proxies.trojan.password",
                                  randomAlphaNum(12)
                                );
                                setTimeout(
                                  () => setRandomTrojanPassSpin(false),
                                  320
                                );
                              }}
                              display="inline-flex"
                              alignItems="center"
                              gap={1}
                              fontSize="11px"
                              fontWeight="600"
                              letterSpacing="0.4px"
                              color="#5865F2"
                              _hover={{ color: "#3F4CDA" }}
                              _dark={{
                                color: "#BEC2FF",
                                _hover: { color: "#DFE2F1" },
                              }}
                            >
                              <MaterialIcon
                                name="autorenew"
                                size={15}
                                className={classNames({
                                  "animate-spin": randomTrojanPassSpin,
                                })}
                              />
                              <span>Random</span>
                            </Box>
                          </HStack>
                        </Flex>
                        <Box
                          as="input"
                          type="text"
                          disabled={disabled}
                          placeholder={t("userDialog.generatedByDefault")}
                          {...monoInputProps}
                          {...form.register("proxies.trojan.password")}
                        />
                      </Flex>
                    )}

                    {/* Optional per-protocol advanced settings drawer */}
                    <Collapse in={Boolean(expandedProto)} animateOpacity>
                      {expandedProto && (
                        <Box
                          mt={1}
                          p={3.5}
                          borderRadius="10px"
                          bg="#F4F6FB"
                          border="1px solid #D5DAE6"
                          _dark={{ bg: "#171B26", borderColor: "#32384A" }}
                        >
                          <VStack align="stretch" spacing={3}>
                            <Flex
                              alignItems="center"
                              justifyContent="space-between"
                            >
                              <Text
                                fontSize="12px"
                                fontWeight="600"
                                textTransform="uppercase"
                                letterSpacing="0.4px"
                                color="#5865F2"
                                _dark={{ color: "#BEC2FF" }}
                              >
                                {expandedProto} Settings
                              </Text>
                              <Box
                                as="button"
                                type="button"
                                onClick={() => setExpandedProto(null)}
                                color="#8F8FA0"
                                _hover={{ color: "#DFE2F1" }}
                                display="inline-flex"
                              >
                                <MaterialIcon name="expand_less" size={18} />
                              </Box>
                            </Flex>

                            {expandedProtoInbounds.length > 0 && (
                              <VStack align="stretch" spacing={1.5}>
                                <Text fontSize="11px" color="#8F8FA0">
                                  {t("inbound")}
                                </Text>
                                <SimpleGrid
                                  columns={{ base: 1, sm: 2 }}
                                  spacing={1.5}
                                >
                                  {expandedProtoInbounds.map((ib) => {
                                    const checked = (
                                      watchedInbounds?.[expandedProto] || []
                                    ).includes(ib.tag);
                                    return (
                                      <HStack
                                        key={ib.tag}
                                        as="label"
                                        px={2.5}
                                        py={1.5}
                                        borderRadius="6px"
                                        border="1px solid"
                                        borderColor={
                                          checked ? "#5865F2" : "#D5DAE6"
                                        }
                                        bg={checked ? "#E5E8FF" : "transparent"}
                                        _dark={{
                                          borderColor: checked
                                            ? "#BEC2FF"
                                            : "#32384A",
                                          bg: checked
                                            ? "#262A35"
                                            : "transparent",
                                        }}
                                        cursor="pointer"
                                        justifyContent="space-between"
                                      >
                                        <Checkbox
                                          size="sm"
                                          colorScheme="primary"
                                          isChecked={checked}
                                          onChange={() =>
                                            toggleInboundTag(
                                              expandedProto,
                                              ib.tag
                                            )
                                          }
                                        >
                                          <Text
                                            fontSize="12px"
                                            noOfLines={1}
                                          >
                                            {ib.tag} ({ib.network})
                                          </Text>
                                        </Checkbox>
                                      </HStack>
                                    );
                                  })}
                                </SimpleGrid>
                              </VStack>
                            )}

                            {expandedProto === "vmess" && (
                              <Box>
                                <Text fontSize="11px" color="#8F8FA0" mb={1}>
                                  UUID
                                </Text>
                                <Box
                                  as="input"
                                  type="text"
                                  placeholder={t(
                                    "userDialog.generatedByDefault"
                                  )}
                                  {...monoInputProps}
                                  h="34px"
                                  fontSize="12px"
                                  {...form.register("proxies.vmess.id")}
                                />
                              </Box>
                            )}

                            {expandedProto === "vless" && (
                              <SimpleGrid
                                columns={{ base: 1, sm: 2 }}
                                spacing={2.5}
                              >
                                <Box>
                                  <Text fontSize="11px" color="#8F8FA0" mb={1}>
                                    UUID
                                  </Text>
                                  <Box
                                    as="input"
                                    type="text"
                                    placeholder={t(
                                      "userDialog.generatedByDefault"
                                    )}
                                    {...monoInputProps}
                                    h="34px"
                                    fontSize="12px"
                                    {...form.register("proxies.vless.id")}
                                  />
                                </Box>
                                <Box>
                                  <Text fontSize="11px" color="#8F8FA0" mb={1}>
                                    Flow
                                  </Text>
                                  <Select
                                    h="34px"
                                    fontSize="12px"
                                    borderRadius="8px"
                                    icon={<MaterialIcon name="expand_more" size={16} />}
                                    iconColor="#687086"
                                    bg="#F8FAFC"
                                    borderColor="#D5DAE6"
                                    _dark={{
                                      bg: "#171B26",
                                      borderColor: "#32384A",
                                      color: "#DFE2F1",
                                      iconColor: "#9AA3B8",
                                    }}
                                    sx={darkSelectSx}
                                    {...form.register("proxies.vless.flow")}
                                  >
                                    {XTLSFlows.map((entry) => (
                                      <option
                                        key={entry.title}
                                        value={entry.value}
                                      >
                                        {entry.title}
                                      </option>
                                    ))}
                                  </Select>
                                </Box>
                              </SimpleGrid>
                            )}

                            {expandedProto === "shadowsocks" && (
                              <SimpleGrid
                                columns={{ base: 1, sm: 2 }}
                                spacing={2.5}
                              >
                                <Box>
                                  <Text fontSize="11px" color="#8F8FA0" mb={1}>
                                    {t("password")}
                                  </Text>
                                  <Box
                                    as="input"
                                    type="text"
                                    placeholder={t(
                                      "userDialog.generatedByDefault"
                                    )}
                                    {...monoInputProps}
                                    h="34px"
                                    fontSize="12px"
                                    {...form.register(
                                      "proxies.shadowsocks.password"
                                    )}
                                  />
                                </Box>
                                <Box>
                                  <Text fontSize="11px" color="#8F8FA0" mb={1}>
                                    {t("userDialog.method")}
                                  </Text>
                                  <Select
                                    h="34px"
                                    fontSize="12px"
                                    borderRadius="8px"
                                    icon={<MaterialIcon name="expand_more" size={16} />}
                                    iconColor="#687086"
                                    bg="#F8FAFC"
                                    borderColor="#D5DAE6"
                                    _dark={{
                                      bg: "#171B26",
                                      borderColor: "#32384A",
                                      color: "#DFE2F1",
                                      iconColor: "#9AA3B8",
                                    }}
                                    sx={darkSelectSx}
                                    {...form.register(
                                      "proxies.shadowsocks.method"
                                    )}
                                  >
                                    {shadowsocksMethods.map((m) => (
                                      <option key={m} value={m}>
                                        {m}
                                      </option>
                                    ))}
                                  </Select>
                                </Box>
                              </SimpleGrid>
                            )}
                          </VStack>
                        </Box>
                      )}
                    </Collapse>
                  </Flex>
                )}

                {/* 4B. SSH Tab Panel */}
                {activeMode === "ssh" && (
                  <Flex
                    as="section"
                    role="tabpanel"
                    direction="column"
                    gap={3.5}
                  >
                    <Grid
                      templateColumns={{ base: "1fr", sm: "repeat(4, 1fr)" }}
                      gap={3}
                      alignItems="end"
                    >
                      <GridItem colSpan={{ base: 1, sm: 3 }}>
                        <Flex
                          alignItems="center"
                          justifyContent="space-between"
                          mb={1.5}
                        >
                          <Text {...fieldLabelProps}>
                            {t("userDialog.sshPassword")}
                          </Text>
                          <HStack spacing={2}>
                            <Text
                              fontSize="11px"
                              color="#6E748A"
                              _dark={{ color: "#8F8FA0" }}
                              display={{ base: "none", sm: "inline" }}
                            >
                              {isEditing && editingUser?.proxies?.ssh
                                ? "Required / editable"
                                : "Required for SSH login"}
                            </Text>
                            <Box
                              as="button"
                              type="button"
                              onClick={() => {
                                setRandomPassSpin(true);
                                form.setValue(
                                  "proxies.ssh.password",
                                  randomAlphaNum(8)
                                );
                                setTimeout(() => setRandomPassSpin(false), 320);
                              }}
                              display="inline-flex"
                              alignItems="center"
                              gap={1}
                              fontSize="11px"
                              fontWeight="600"
                              letterSpacing="0.4px"
                              color="#5865F2"
                              _hover={{ color: "#3F4CDA" }}
                              _dark={{
                                color: "#BEC2FF",
                                _hover: { color: "#DFE2F1" },
                              }}
                            >
                              <MaterialIcon
                                name="autorenew"
                                size={15}
                                className={classNames({
                                  "animate-spin": randomPassSpin,
                                })}
                              />
                              <span>Random</span>
                            </Box>
                          </HStack>
                        </Flex>
                        <Box
                          as="input"
                          type="text"
                          disabled={disabled}
                          placeholder={
                            isEditing &&
                            isBcryptHash(editingUser?.proxies?.ssh?.password)
                              ? t("userDialog.sshKeepPassword")
                              : "Enter SSH password"
                          }
                          {...monoInputProps}
                          {...form.register("proxies.ssh.password")}
                        />
                      </GridItem>

                      <GridItem colSpan={{ base: 1, sm: 1 }}>
                        <Text {...fieldLabelProps} mb={1.5} noOfLines={1}>
                          {t("userDialog.sshMaxIp")}
                        </Text>
                        <Box
                          as="input"
                          type="number"
                          min={1}
                          disabled={disabled}
                          {...monoInputProps}
                          className="tabular-nums"
                          {...form.register("proxies.ssh.max_ip", {
                            valueAsNumber: true,
                          })}
                        />
                      </GridItem>
                    </Grid>

                    <Flex direction="column" gap={2}>
                      <Flex
                        alignItems="center"
                        justifyContent="space-between"
                        gap={2}
                      >
                        <Text {...fieldLabelProps}>SSH Tunneling</Text>
                        <Text
                          fontSize="12px"
                          color="#6E748A"
                          _dark={{ color: "#8F8FA0" }}
                        >
                          WebSocket, Raw &amp; UDPGW listener
                        </Text>
                      </Flex>

                      <Flex
                        h="40px"
                        px={3}
                        borderRadius="8px"
                        bg="#E5E8FF"
                        border="1px solid #5865F2"
                        _dark={{ bg: "#3F447D", borderColor: "#BEC2FF" }}
                        alignItems="center"
                        justifyContent="space-between"
                        gap={2}
                      >
                        <HStack spacing={2} minW={0}>
                          <Box
                            color="#343D9B"
                            _dark={{ color: "#AEB4F4" }}
                            display="inline-flex"
                            flexShrink={0}
                          >
                            <MaterialIcon name="terminal" size={18} />
                          </Box>
                          <Text
                            fontSize="14px"
                            lineHeight="20px"
                            fontWeight="600"
                            color="#141824"
                            _dark={{ color: "#DFE2F1" }}
                            noOfLines={1}
                          >
                            SSH Over WebSocket
                          </Text>
                          <Text
                            fontSize="11px"
                            color="#4A5065"
                            _dark={{ color: "#C6C5D7" }}
                            display={{ base: "none", sm: "inline" }}
                            noOfLines={1}
                          >
                            · HTTP Custom / UDPGW 7300
                          </Text>
                        </HStack>
                        <Box
                          color="#5865F2"
                          _dark={{ color: "#BEC2FF" }}
                          display="inline-flex"
                          flexShrink={0}
                        >
                          <MaterialIcon name="check_circle" size={18} />
                        </Box>
                      </Flex>
                    </Flex>
                  </Flex>
                )}

                {/* Optional Note (compact toggle so Create modal stays clean) */}
                <Flex direction="column" gap={1.5}>
                  {!showNote && !watchedNote ? (
                    <Box
                      as="button"
                      type="button"
                      alignSelf="flex-start"
                      onClick={() => setShowNote(true)}
                      display="inline-flex"
                      alignItems="center"
                      gap={1}
                      fontSize="12px"
                      fontWeight="500"
                      color="#6E748A"
                      _hover={{ color: "#141824" }}
                      _dark={{
                        color: "#8F8FA0",
                        _hover: { color: "#DFE2F1" },
                      }}
                    >
                      <MaterialIcon name="sticky_note_2" size={15} />
                      <span>+ {t("userDialog.note")}</span>
                    </Box>
                  ) : (
                    <FormControl
                      isInvalid={Boolean(form.formState.errors.note)}
                    >
                      <Text {...fieldLabelProps} mb={1.5}>
                        {t("userDialog.note")}
                      </Text>
                      <Textarea
                        rows={2}
                        fontSize="13px"
                        borderRadius="8px"
                        placeholder="Optional note..."
                        bg="#F8FAFC"
                        borderColor="#D5DAE6"
                        _dark={{
                          bg: "#171B26",
                          borderColor: "#32384A",
                          color: "#DFE2F1",
                        }}
                        {...form.register("note")}
                      />
                      <FormErrorMessage>
                        {form.formState.errors?.note?.message}
                      </FormErrorMessage>
                    </FormControl>
                  )}
                </Flex>

                {/* Usage Trend Chart (when toggled in Edit mode) */}
                {isEditing && usageVisible && (
                  <Box
                    p={4}
                    borderRadius="12px"
                    bg="#F7F8FC"
                    border="1px solid #D5DAE6"
                    _dark={{ bg: "#171B26", borderColor: "#32384A" }}
                    minW={0}
                    overflow="hidden"
                  >
                    <VStack align="stretch" spacing={3}>
                      <Flex
                        justify="space-between"
                        align="center"
                        gap={2}
                        flexWrap="wrap"
                      >
                        <HStack spacing={2}>
                          <MaterialIcon name="show_chart" size={18} />
                          <Text fontSize="13.5px" fontWeight="700">
                            {L("Statistik Pemakaian", "Usage Statistics")}
                          </Text>
                        </HStack>
                        <Box
                          px={2}
                          py="2px"
                          borderRadius="6px"
                          fontSize="10.5px"
                          fontWeight="600"
                          bg="#EEF1F8"
                          color="#687086"
                          _dark={{ bg: "#232734", color: "#8E95A9" }}
                        >
                          {userTimeseries.granularity === "hour"
                            ? L("Per jam", "Hourly")
                            : L("Per hari", "Daily")}
                        </Box>
                      </Flex>

                      <SimpleGrid columns={{ base: 1, sm: 3 }} spacing={2.5}>
                        <Box
                          px={3}
                          py={2.5}
                          borderRadius="8px"
                          bg="#FFFFFF"
                          border="1px solid #E2E6F0"
                          _dark={{ bg: "#12151E", borderColor: "#282D3D" }}
                        >
                          <Text
                            fontSize="10.5px"
                            fontWeight="700"
                            textTransform="uppercase"
                            color="#687086"
                            _dark={{ color: "#8E95A9" }}
                          >
                            {L("Total Terpakai", "Total Used")}
                          </Text>
                          <Text fontSize="14px" fontWeight="700" mt={0.5}>
                            {safeFormatBytes(editingUser?.used_traffic || 0)}
                          </Text>
                        </Box>

                        <Box
                          px={3}
                          py={2.5}
                          borderRadius="8px"
                          bg="#FFFFFF"
                          border="1px solid #E2E6F0"
                          _dark={{ bg: "#12151E", borderColor: "#282D3D" }}
                        >
                          <Text
                            fontSize="10.5px"
                            fontWeight="700"
                            textTransform="uppercase"
                            color="#687086"
                            _dark={{ color: "#8E95A9" }}
                          >
                            {L("Batas Kuota", "Data Limit")}
                          </Text>
                          <Text fontSize="14px" fontWeight="700" mt={0.5}>
                            {editingUser?.data_limit
                              ? safeFormatBytes(editingUser.data_limit)
                              : "Unlimited"}
                          </Text>
                        </Box>

                        <Box
                          px={3}
                          py={2.5}
                          borderRadius="8px"
                          bg="#FFFFFF"
                          border="1px solid #E2E6F0"
                          _dark={{ bg: "#12151E", borderColor: "#282D3D" }}
                        >
                          <Text
                            fontSize="10.5px"
                            fontWeight="700"
                            textTransform="uppercase"
                            color="#687086"
                            _dark={{ color: "#8E95A9" }}
                          >
                            {L("Periode Dipilih", "Selected Period")}
                          </Text>
                          <Text fontSize="14px" fontWeight="700" mt={0.5}>
                            {safeFormatBytes(
                              userUsageRows.reduce(
                                (sum, r) => sum + r.used_traffic,
                                0
                              )
                            )}
                          </Text>
                        </Box>
                      </SimpleGrid>

                      <UsageFilter
                        defaultValue={usageFilter}
                        onChange={(filter, query) => {
                          setUsageFilter(filter);
                          fetchUsageWithFilter(query);
                        }}
                      />

                      <Box
                        p={2}
                        borderRadius="10px"
                        bg="#FFFFFF"
                        border="1px solid #E2E6F0"
                        _dark={{ bg: "#12151E", borderColor: "#282D3D" }}
                        minW={0}
                        overflow="hidden"
                      >
                        {usageLoading && userTimeseries.points.length === 0 ? (
                          <Flex justify="center" align="center" h="210px">
                            <Spinner size="sm" />
                          </Flex>
                        ) : userTimeseries.points.length === 0 ? (
                          <Flex
                            direction="column"
                            justify="center"
                            align="center"
                            h="180px"
                            gap={1.5}
                            color="#687086"
                            _dark={{ color: "#8E95A9" }}
                          >
                            <MaterialIcon name="show_chart" size={28} />
                            <Text fontSize="12.5px" fontWeight="600">
                              {L(
                                "Belum ada riwayat traffic pada periode ini.",
                                "No traffic history in this period."
                              )}
                            </Text>
                          </Flex>
                        ) : (
                          <ReactApexChart
                            key={`user-chart-${editingUser?.username}-${userTimeseries.granularity}-${userTimeseries.points.length}-${isDark ? "d" : "l"}`}
                            options={userChartOptions}
                            series={userChartSeries}
                            type="area"
                            width="100%"
                            height={220}
                          />
                        )}
                      </Box>

                      {userUsageRows.length > 0 && (
                        <HStack spacing={2} flexWrap="wrap">
                          {userUsageRows.map((row) => (
                            <HStack
                              key={row.node_name}
                              spacing={1.5}
                              px={2.5}
                              py={1}
                              borderRadius="6px"
                              fontSize="11.5px"
                              bg="#FFFFFF"
                              border="1px solid #E2E6F0"
                              _dark={{ bg: "#12151E", borderColor: "#282D3D" }}
                            >
                              <Text fontWeight="700">{row.node_name}</Text>
                              <Text
                                fontFamily="mono"
                                color="#4338CA"
                                _dark={{ color: "#AEB4F4" }}
                              >
                                {safeFormatBytes(row.used_traffic)}
                              </Text>
                            </HStack>
                          ))}
                        </HStack>
                      )}
                    </VStack>
                  </Box>
                )}

                {error && (
                  <Alert status="error" borderRadius="8px" fontSize="13px">
                    <AlertIcon />
                    {error}
                  </Alert>
                )}
              </Flex>
            </ModalBody>

            {/* Modal Footer */}
            <Flex
              as="footer"
              px={6}
              py={4}
              borderTop="1px solid #D5DAE6"
              bg="#F4F6FB"
              _dark={{ borderColor: "#32384A", bg: "#171B26" }}
              alignItems="center"
              justifyContent="space-between"
              flexWrap="wrap"
              gap={3}
            >
              {isEditing ? (
                <HStack spacing={1.5} flexWrap="wrap">
                  <Tooltip label={t("delete")} placement="top">
                    <Box
                      as="button"
                      type="button"
                      aria-label="Delete user"
                      onClick={() => {
                        onDeletingUser(editingUser!);
                        onClose();
                      }}
                      display="inline-flex"
                      alignItems="center"
                      justifyContent="center"
                      w="34px"
                      h="34px"
                      borderRadius="8px"
                      bg="#FFFFFF"
                      border="1px solid #D5DAE6"
                      color="#E53E3E"
                      _hover={{ bg: "#FFE2DF" }}
                      _dark={{
                        bg: "#1B1F2A",
                        borderColor: "#32384A",
                        color: "#FFB4AB",
                        _hover: { bg: "#93000A", color: "#FFDAD6" },
                      }}
                    >
                      <MaterialIcon name="delete" size={18} />
                    </Box>
                  </Tooltip>

                  <Tooltip label={t("userDialog.usage")} placement="top">
                    <Box
                      as="button"
                      type="button"
                      aria-label="Usage statistics"
                      onClick={() => setUsageVisible((v) => !v)}
                      display="inline-flex"
                      alignItems="center"
                      justifyContent="center"
                      w="34px"
                      h="34px"
                      borderRadius="8px"
                      bg={usageVisible ? "#E5E8FF" : "#FFFFFF"}
                      border="1px solid #D5DAE6"
                      color="#4A5065"
                      _hover={{ bg: "#EEF1F8", color: "#141824" }}
                      _dark={{
                        bg: usageVisible ? "#3F447D" : "#1B1F2A",
                        borderColor: "#32384A",
                        color: usageVisible ? "#BEC2FF" : "#C6C5D7",
                        _hover: { bg: "#262A35", color: "#DFE2F1" },
                      }}
                    >
                      <MaterialIcon name="show_chart" size={18} />
                    </Box>
                  </Tooltip>

                  <Tooltip label={t("userDialog.resetUsage")} placement="top">
                    <Box
                      as="button"
                      type="button"
                      aria-label="Reset usage"
                      onClick={handleResetUsage}
                      display="inline-flex"
                      alignItems="center"
                      gap={1}
                      h="34px"
                      px={2.5}
                      borderRadius="8px"
                      fontSize="12px"
                      fontWeight="600"
                      bg="#FFFFFF"
                      border="1px solid #D5DAE6"
                      color="#4A5065"
                      _hover={{ bg: "#EEF1F8", color: "#141824" }}
                      _dark={{
                        bg: "#1B1F2A",
                        borderColor: "#32384A",
                        color: "#C6C5D7",
                        _hover: { bg: "#262A35", color: "#DFE2F1" },
                      }}
                    >
                      <MaterialIcon name="restart_alt" size={16} />
                      <Box as="span" display={{ base: "none", sm: "inline" }}>
                        {t("reset")}
                      </Box>
                    </Box>
                  </Tooltip>

                  <Tooltip
                    label={t("userDialog.revokeSubscription")}
                    placement="top"
                  >
                    <Box
                      as="button"
                      type="button"
                      aria-label="Revoke subscription"
                      onClick={handleRevokeSubscription}
                      display="inline-flex"
                      alignItems="center"
                      gap={1}
                      h="34px"
                      px={2.5}
                      borderRadius="8px"
                      fontSize="12px"
                      fontWeight="600"
                      bg="#FFFFFF"
                      border="1px solid #D5DAE6"
                      color="#4A5065"
                      _hover={{ bg: "#EEF1F8", color: "#141824" }}
                      _dark={{
                        bg: "#1B1F2A",
                        borderColor: "#32384A",
                        color: "#C6C5D7",
                        _hover: { bg: "#262A35", color: "#DFE2F1" },
                      }}
                    >
                      <MaterialIcon name="key_off" size={16} />
                      <Box as="span" display={{ base: "none", sm: "inline" }}>
                        {t("revoke")}
                      </Box>
                    </Box>
                  </Tooltip>
                </HStack>
              ) : (
                <Box />
              )}

              <HStack spacing={3} ml="auto">
                <Box
                  as="button"
                  type="button"
                  disabled={disabled}
                  onClick={onClose}
                  h="38px"
                  px={4}
                  borderRadius="8px"
                  fontSize="14px"
                  fontWeight="600"
                  bg="#FFFFFF"
                  border="1px solid #D5DAE6"
                  color="#4A5065"
                  transition="all 120ms ease-out"
                  _hover={{ bg: "#EEF1F8", color: "#141824" }}
                  _dark={{
                    bg: "#1B1F2A",
                    borderColor: "#32384A",
                    color: "#C6C5D7",
                    _hover: { bg: "#262A35", color: "#DFE2F1" },
                  }}
                >
                  {t("cancel")}
                </Box>

                <Button
                  type="submit"
                  disabled={disabled}
                  h="38px"
                  px={5}
                  borderRadius="8px"
                  bg="#5865F2"
                  color="#FFFDFF"
                  fontSize="14px"
                  fontWeight="600"
                  _hover={{ bg: "#3F4CDA" }}
                  _active={{ bg: "#313CB8" }}
                  leftIcon={
                    loading ? (
                      <Spinner size="xs" />
                    ) : (
                      <MaterialIcon
                        name={isEditing ? "check" : "person_add"}
                        size={18}
                      />
                    )
                  }
                >
                  {isEditing ? t("apply") : t("createUser")}
                </Button>
              </HStack>
            </Flex>
          </form>
        </ModalContent>
      </FormProvider>
    </Modal>
  );
};
