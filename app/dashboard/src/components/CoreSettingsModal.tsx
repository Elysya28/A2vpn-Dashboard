import { PagePanel, PagePanelBody } from "./PagePanel";
import {
  Box,
  Button,
  Checkbox,
  Flex,
  HStack,
  IconButton,
  Input,
  Select,
  SimpleGrid,
  Spinner,
  Text,
  VStack,
  useToast,
} from "@chakra-ui/react";
import { useCoreSettings } from "contexts/CoreSettingsContext";
import { useDashboard } from "contexts/DashboardContext";
import { FC, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { fetch } from "service/http";
import { formatBytes } from "utils/formatByte";
import { JsonEditor } from "./JsonEditor";
import "./JsonEditor/themes.js";
import { MaterialIcon } from "./MaterialIcon";

type OverviewData = {
  system?: any;
  ssh?: any;
  xray?: any;
  domain?: any;
};

type Backup = {
  name: string;
  created_at: string;
  size: number;
};

type LogSource = "all" | "xray" | "ssh" | "panel" | "nginx";
type LogData = Record<
  Exclude<LogSource, "all">,
  { lines: string[]; error?: string | null }
>;

const emptyLogs: LogData = {
  xray: { lines: [] },
  ssh: { lines: [] },
  panel: { lines: [] },
  nginx: { lines: [] },
};

const cardProps = {
  bg: "#F7F8FC",
  border: "1px solid #D5DAE6",
  borderRadius: "12px",
  _dark: {
    bg: "#171B26",
    borderColor: "#32384A",
  },
};

const innerCardProps = {
  bg: "#FFFFFF",
  border: "1px solid #E2E6F0",
  borderRadius: "10px",
  _dark: {
    bg: "#12151E",
    borderColor: "#282D3D",
  },
};

const secondaryBtnProps = {
  h: "34px",
  px: 3,
  fontSize: "12.5px",
  fontWeight: "600",
  borderRadius: "8px",
  bg: "#FFFFFF",
  border: "1px solid #D5DAE6",
  color: "#4A5065",
  transition: "all 120ms ease-out",
  _hover: { bg: "#EEF1F8", color: "#141824" },
  _dark: {
    bg: "#1B1F2A",
    borderColor: "#32384A",
    color: "#C6C5D7",
    _hover: { bg: "#262A35", color: "#DFE2F1" },
  },
};

const refreshBtnProps = {
  h: "36px",
  px: 3.5,
  fontSize: "13px",
  fontWeight: "600",
  borderRadius: "8px",
  bg: "#EEF1F8",
  border: "1px solid #D5DAE6",
  color: "#141824",
  transition: "all 120ms ease-out",
  _hover: { bg: "#E2E6F0" },
  _dark: {
    bg: "#262A35",
    borderColor: "#32384A",
    color: "#DFE2F1",
    _hover: { bg: "#353945" },
  },
};

const inputProps = {
  h: "34px",
  fontSize: "12.5px",
  borderRadius: "8px",
  bg: "#FFFFFF",
  borderColor: "#D5DAE6",
  _hover: { borderColor: "#9AA3B8" },
  _focus: {
    borderColor: "#5865F2",
    boxShadow: "0 0 0 1px #5865F2",
  },
  _dark: {
    bg: "#12151E",
    borderColor: "#32384A",
    color: "#E4E7F5",
    _placeholder: { color: "#687086" },
    _hover: { borderColor: "#485069" },
    _focus: {
      borderColor: "#5865F2",
      boxShadow: "0 0 0 1px #5865F2",
    },
  },
};

const selectProps = {
  h: "36px",
  fontSize: "13px",
  borderRadius: "8px",
  bg: "#FFFFFF",
  borderColor: "#D5DAE6",
  color: "#141824",
  icon: <MaterialIcon name="expand_more" size={18} />,
  iconColor: "#687086",
  _hover: { borderColor: "#9AA3B8" },
  _focus: {
    borderColor: "#5865F2",
    boxShadow: "0 0 0 1px #5865F2",
  },
  _dark: {
    bg: "#12151E",
    borderColor: "#32384A",
    color: "#E4E7F5",
    iconColor: "#9AA3B8",
    _hover: { borderColor: "#485069" },
  },
  sx: {
    ".chakra-ui-dark &": {
      colorScheme: "dark",
    },
    ".chakra-ui-dark & option": {
      background: "#1B1F2A",
      color: "#E4E7F5",
    },
  },
};

const formatUptime = (seconds?: number) => {
  if (!seconds) return "-";
  const days = Math.floor(seconds / 86400);
  const hours = Math.floor((seconds % 86400) / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  if (days) return `${days} hari ${hours} jam`;
  if (hours) return `${hours} jam ${minutes} mnt`;
  return `${minutes} menit`;
};

const errorMessage = (error: any, fallback: string) => {
  const detail = error?.response?._data?.detail || error?.data?.detail;
  if (typeof detail === "string") return detail;
  if (detail && typeof detail === "object") {
    return String(detail[Object.keys(detail)[0]] || fallback);
  }
  return error?.message || fallback;
};

const ServiceCard: FC<{
  icon: string;
  label: string;
  online?: boolean;
  statusText?: string;
  line1: string;
  line2: string;
}> = ({ icon, label, online, statusText, line1, line2 }) => (
  <Box {...cardProps} p={4}>
    <Flex justify="space-between" align="center" gap={2} mb={3}>
      <HStack spacing={2.5} minW={0}>
        <Flex
          w="34px"
          h="34px"
          borderRadius="8px"
          align="center"
          justify="center"
          flexShrink={0}
          bg={online ? "#DCFCE7" : "#FEE2E2"}
          color={online ? "#15803D" : "#B91C1C"}
          _dark={{
            bg: online ? "#005236" : "#93000A",
            color: online ? "#6FFBBE" : "#FFDAD6",
          }}
        >
          <MaterialIcon name={icon} size={18} />
        </Flex>
        <Text fontSize="13.5px" fontWeight="700" isTruncated>
          {label}
        </Text>
      </HStack>
      <Box
        px={2}
        py="2px"
        borderRadius="full"
        fontSize="10.5px"
        fontWeight="700"
        textTransform="uppercase"
        flexShrink={0}
        bg={online ? "#DCFCE7" : "#FEE2E2"}
        color={online ? "#15803D" : "#B91C1C"}
        _dark={{
          bg: online ? "#005236" : "#93000A",
          color: online ? "#6FFBBE" : "#FFDAD6",
        }}
      >
        {statusText || (online ? "Online" : "Offline")}
      </Box>
    </Flex>

    <Box {...innerCardProps} px={3} py={2.5}>
      <Text fontSize="13px" fontWeight="600" isTruncated>
        {line1}
      </Text>
      <Text fontSize="12px" color="#687086" _dark={{ color: "#8E95A9" }} mt={0.5} isTruncated>
        {line2}
      </Text>
    </Box>
  </Box>
);

const logTagColor = (line: string) => {
  if (line.startsWith("[xray]")) return "#818CF8";
  if (line.startsWith("[ssh]")) return "#34D399";
  if (line.startsWith("[panel]")) return "#38BDF8";
  if (line.startsWith("[nginx]")) return "#FBBF24";
  return "#9AA3B8";
};

const parseLogTimestamp = (line: string): number | null => {
  // 1. ISO 8601 with timezone (e.g. 2026-12-10T12:26:10.300288+00:00 or ...Z)
  const isoMatch = line.match(
    /\b(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:?\d{2}))\b/
  );
  if (isoMatch) {
    const ms = Date.parse(isoMatch[1]);
    if (!Number.isNaN(ms)) return ms;
  }

  // 2. Nginx access.log format: [10/Dec/2026:19:26:06 +0700]
  const nginxMatch = line.match(
    /\[(\d{2})\/([A-Za-z]{3})\/(\d{4}):(\d{2}:\d{2}:\d{2})\s+([+-]\d{4})\]/
  );
  if (nginxMatch) {
    const [, day, mon, year, time, tz] = nginxMatch;
    const ms = Date.parse(`${day} ${mon} ${year} ${time} ${tz}`);
    if (!Number.isNaN(ms)) return ms;
  }

  // 3. Slash or space datetime: 2026/12/10 19:26:01 or 2026-12-10 19:26:01
  const slashMatch = line.match(
    /\b(\d{4})[/-](\d{2})[/-](\d{2})\s+(\d{2}:\d{2}:\d{2}(?:\.\d+)?)\b/
  );
  if (slashMatch) {
    const [, y, m, d, time] = slashMatch;
    const ms = Date.parse(`${y}-${m}-${d}T${time}`);
    if (!Number.isNaN(ms)) return ms;
  }

  return null;
};

export const CoreSettingsModal: FC = () => {
  const { i18n } = useTranslation();
  const isEn = (i18n.language || "id").toLowerCase().startsWith("en");
  const L = (idText: string, enText: string) => (isEn ? enText : idText);
  const toast = useToast();
  const { isEditingCore } = useDashboard();
  const {
    fetchCoreSettings,
    updateConfig,
    isLoading,
    isPostLoading,
    config,
    version,
    restartCore,
  } = useCoreSettings();

  const [tab, setTab] = useState<"overview" | "xray" | "logs">("overview");
  const [overview, setOverview] = useState<OverviewData>({});
  const [overviewLoading, setOverviewLoading] = useState(false);
  const [editorValue, setEditorValue] = useState<any>(null);
  const [backups, setBackups] = useState<Backup[]>([]);
  const [selectedBackup, setSelectedBackup] = useState("");
  const [validating, setValidating] = useState(false);
  const [rollingBack, setRollingBack] = useState(false);
  const [restarting, setRestarting] = useState(false);
  const [validation, setValidation] = useState<{ ok: boolean; text: string } | null>(
    null
  );

  const [logs, setLogs] = useState<LogData>(emptyLogs);
  const [logSource, setLogSource] = useState<LogSource>("xray");
  const [logSearch, setLogSearch] = useState("");
  const [logsPaused, setLogsPaused] = useState(false);
  const [autoScroll, setAutoScroll] = useState(true);
  const [clearedMarkers, setClearedMarkers] = useState<Record<string, string>>({});
  const [logsUpdatedAt, setLogsUpdatedAt] = useState<Date | null>(null);
  const logsDiv = useRef<HTMLDivElement | null>(null);
  const editorRef = useRef<HTMLDivElement>(null);
  const [isFullScreen, setFullScreen] = useState(false);

  const loadOverview = useCallback(async () => {
    setOverviewLoading(true);
    const [system, ssh, xray, domain] = await Promise.allSettled([
      fetch("/system"),
      fetch("/ssh-server"),
      fetch("/xray-server"),
      fetch("/domain-manager"),
    ]);
    setOverview({
      system: system.status === "fulfilled" ? system.value : undefined,
      ssh: ssh.status === "fulfilled" ? ssh.value : undefined,
      xray: xray.status === "fulfilled" ? xray.value : undefined,
      domain: domain.status === "fulfilled" ? domain.value : undefined,
    });
    setOverviewLoading(false);
  }, []);

  const loadBackups = useCallback(async () => {
    try {
      const result = await fetch("/core/config/backups");
      setBackups(result.backups || []);
      setSelectedBackup((current) => current || result.backups?.[0]?.name || "");
    } catch {
      setBackups([]);
    }
  }, []);

  const loadLogs = useCallback(async () => {
    try {
      const result = await fetch("/core/logs/recent");
      setLogs({
        xray: result.xray || { lines: [] },
        ssh: result.ssh || { lines: [] },
        panel: result.panel || { lines: [] },
        nginx: result.nginx || { lines: [] },
      });
      setLogsUpdatedAt(new Date());
    } catch (error: any) {
      toast({
        title: errorMessage(error, "Gagal memuat log layanan"),
        status: "error",
        isClosable: true,
        position: "top",
      });
    }
  }, [toast]);

  useEffect(() => {
    if (!isEditingCore) return;
    fetchCoreSettings();
    loadOverview();
    loadBackups();
  }, [isEditingCore, fetchCoreSettings, loadOverview, loadBackups]);

  useEffect(() => {
    if (config) {
      setEditorValue(config);
      setValidation(null);
    }
  }, [config]);

  useEffect(() => {
    if (!isEditingCore || tab !== "logs" || logsPaused) return;
    loadLogs();
    const timer = window.setInterval(loadLogs, 3000);
    return () => window.clearInterval(timer);
  }, [isEditingCore, tab, logsPaused, loadLogs]);

  const parsedEditor = useMemo(() => {
    if (editorValue === null || editorValue === undefined) return null;
    if (typeof editorValue !== "string") return editorValue;
    try {
      return JSON.parse(editorValue);
    } catch {
      return null;
    }
  }, [editorValue]);

  const isDirty = useMemo(() => {
    if (!config || editorValue === null) return false;
    if (typeof editorValue === "string") {
      try {
        return JSON.stringify(JSON.parse(editorValue)) !== JSON.stringify(config);
      } catch {
        return true;
      }
    }
    return JSON.stringify(editorValue) !== JSON.stringify(config);
  }, [config, editorValue]);

  const visibleLogs = useMemo(() => {
    const sources: Exclude<LogSource, "all">[] =
      logSource === "all" ? ["xray", "ssh", "panel", "nginx"] : [logSource];
    const query = logSearch.trim().toLowerCase();
    const entries: { text: string; ts: number; order: number }[] = [];
    let order = 0;

    for (const source of sources) {
      const marker = clearedMarkers[source];
      const markerIndex = marker ? logs[source].lines.lastIndexOf(marker) : -1;
      const lines =
        markerIndex >= 0
          ? logs[source].lines.slice(markerIndex + 1)
          : logs[source].lines;

      let lastTs = 0;
      for (const raw of lines) {
        const parsed = parseLogTimestamp(raw);
        if (parsed !== null) lastTs = parsed;
        const text = `[${source}] ${raw}`;
        if (!query || text.toLowerCase().includes(query)) {
          entries.push({ text, ts: lastTs, order: order++ });
        }
      }
      if (logs[source].error) {
        const text = `[${source}] ${logs[source].error}`;
        if (!query || text.toLowerCase().includes(query)) {
          entries.push({ text, ts: Date.now(), order: order++ });
        }
      }
    }

    if (logSource === "all") {
      entries.sort((a, b) => (a.ts !== b.ts ? a.ts - b.ts : a.order - b.order));
    }

    return entries.map((e) => e.text);
  }, [logs, logSource, logSearch, clearedMarkers]);

  useEffect(() => {
    if (autoScroll && logsDiv.current) {
      logsDiv.current.scrollTop = logsDiv.current.scrollHeight;
    }
  }, [visibleLogs, autoScroll]);

  const handleRefresh = () => {
    loadOverview();
    if (tab === "xray") {
      fetchCoreSettings();
      loadBackups();
    } else if (tab === "logs") {
      loadLogs();
    }
  };

  const validate = async () => {
    if (!parsedEditor) {
      setValidation({ ok: false, text: "Format JSON tidak valid" });
      return;
    }
    setValidating(true);
    try {
      const result = await fetch("/core/config/validate", {
        method: "POST",
        body: parsedEditor,
      });
      setValidation({
        ok: true,
        text: `Valid · ${result.inbound_count} inbound · ${result.outbound_count} outbound · ${result.routing_rule_count} routing rule`,
      });
    } catch (error: any) {
      setValidation({
        ok: false,
        text: errorMessage(error, "Konfigurasi tidak valid"),
      });
    } finally {
      setValidating(false);
    }
  };

  const save = async () => {
    if (!parsedEditor) {
      toast({
        title: "Format JSON tidak valid",
        status: "error",
        isClosable: true,
        position: "top",
      });
      return;
    }
    try {
      await updateConfig(parsedEditor as any);
      toast({
        title: "Konfigurasi Xray berhasil disimpan",
        status: "success",
        isClosable: true,
        position: "top",
      });
      fetchCoreSettings();
      loadBackups();
      loadOverview();
    } catch (error: any) {
      toast({
        title: errorMessage(error, "Gagal menyimpan konfigurasi Xray"),
        status: "error",
        isClosable: true,
        position: "top",
      });
    }
  };

  const rollback = async () => {
    if (!selectedBackup) return;
    if (
      !window.confirm(
        `Kembalikan konfigurasi Xray ke ${selectedBackup}? Konfigurasi saat ini akan di-backup otomatis terlebih dahulu.`
      )
    ) {
      return;
    }
    setRollingBack(true);
    try {
      await fetch("/core/config/rollback", {
        method: "POST",
        body: { name: selectedBackup },
      });
      toast({
        title: "Konfigurasi Xray berhasil di-rollback",
        status: "success",
        isClosable: true,
        position: "top",
      });
      fetchCoreSettings();
      loadBackups();
      loadOverview();
    } catch (error: any) {
      toast({
        title: errorMessage(error, "Rollback gagal"),
        status: "error",
        isClosable: true,
        position: "top",
      });
    } finally {
      setRollingBack(false);
    }
  };

  const restart = async () => {
    if (
      !window.confirm(
        "Restart Xray Core sekarang? Koneksi Xray yang aktif akan terputus sebentar."
      )
    ) {
      return;
    }
    setRestarting(true);
    try {
      await restartCore();
      toast({
        title: "Xray Core berhasil di-restart",
        status: "success",
        isClosable: true,
        position: "top",
      });
      loadOverview();
    } catch (error: any) {
      toast({
        title: errorMessage(error, "Gagal me-restart Xray Core"),
        status: "error",
        isClosable: true,
        position: "top",
      });
    } finally {
      setRestarting(false);
    }
  };

  const downloadLogs = () => {
    const blob = new Blob([visibleLogs.join("\n")], { type: "text/plain" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `a2vpn-${logSource}-logs.txt`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const clearLogs = () => {
    setClearedMarkers({
      xray: logs.xray.lines[logs.xray.lines.length - 1] || "",
      ssh: logs.ssh.lines[logs.ssh.lines.length - 1] || "",
      panel: logs.panel.lines[logs.panel.lines.length - 1] || "",
      nginx: logs.nginx.lines[logs.nginx.lines.length - 1] || "",
    });
  };

  const toggleFullScreen = () => {
    if (document.fullscreenElement) {
      document.exitFullscreen();
      setFullScreen(false);
    } else {
      editorRef.current?.requestFullscreen();
      setFullScreen(true);
    }
  };

  const xrayInbounds = overview.xray?.inbounds || [];
  const reachableInbounds = xrayInbounds.filter((item: any) => item.reachable).length;
  const memPercent =
    overview.system?.mem_total > 0
      ? Math.round((overview.system.mem_used / overview.system.mem_total) * 100)
      : 0;

  return (
    <PagePanel isOpen={isEditingCore}>
      {/* Header */}
      <Flex
        px={{ base: 3.5, md: 6 }}
        py={{ base: 3.5, md: 4 }}
        align="center"
        justify="space-between"
        gap={3}
        flexWrap="wrap"
        borderBottom="1px solid #D5DAE6"
        _dark={{ borderColor: "#32384A" }}
      >
        <HStack spacing={3}>
          <Flex
            w="36px"
            h="36px"
            borderRadius="8px"
            align="center"
            justify="center"
            bg="#EEF1FF"
            color="#4338CA"
            _dark={{ bg: "#3F447D", color: "#AEB4F4" }}
          >
            <MaterialIcon name="settings" size={20} />
          </Flex>
          <Text fontFamily="heading" fontSize="18px" fontWeight="600">
            Core Settings
          </Text>
          {version && (
            <Box
              px={2.5}
              py="2px"
              borderRadius="full"
              fontSize="11px"
              fontWeight="700"
              fontFamily="mono"
              bg="#EEF1FF"
              color="#4338CA"
              _dark={{ bg: "#2B3052", color: "#AEB4F4" }}
            >
              Xray v{version}
            </Box>
          )}
          {isDirty && (
            <Box
              px={2.5}
              py="2px"
              borderRadius="full"
              fontSize="11px"
              fontWeight="700"
              bg="#FFEDD5"
              color="#C2410C"
              _dark={{ bg: "#BB5A00", color: "#FFFFFF" }}
            >
              {L("Belum disimpan", "Unsaved")}
            </Box>
          )}
        </HStack>

        <Flex gap={2} flexWrap="wrap" align="center" w={{ base: "full", lg: "auto" }}>
          {/* Segmented Tab Switcher */}
          <Flex
            gap={1}
            p="3px"
            borderRadius="10px"
            bg="#EEF1F8"
            border="1px solid #D5DAE6"
            _dark={{ bg: "#12151E", borderColor: "#32384A" }}
            w={{ base: "full", sm: "auto" }}
          >
            {(
              [
                { id: "overview", label: "Overview" },
                { id: "xray", label: "Xray Config" },
                { id: "logs", label: "Live Logs" },
              ] as const
            ).map((item) => (
              <Button
                key={item.id}
                flex={{ base: "1", sm: "initial" }}
                size="sm"
                h="30px"
                px={{ base: 2, sm: 3 }}
                fontSize="12.5px"
                fontWeight="600"
                borderRadius="7px"
                bg={tab === item.id ? "#5865F2" : "transparent"}
                color={tab === item.id ? "#FFFFFF" : "#4A5065"}
                _hover={{
                  bg: tab === item.id ? "#4752C4" : "rgba(88,101,242,0.1)",
                }}
                _dark={{
                  bg: tab === item.id ? "#5865F2" : "transparent",
                  color: tab === item.id ? "#FFFFFF" : "#A6AEC4",
                  _hover: {
                    bg: tab === item.id ? "#4752C4" : "rgba(255,255,255,0.06)",
                  },
                }}
                onClick={() => setTab(item.id)}
              >
                {item.label}
              </Button>
            ))}
          </Flex>

          <Button
            {...secondaryBtnProps}
            flex={{ base: "1", sm: "initial" }}
            h="36px"
            px={3.5}
            fontSize="13px"
            leftIcon={<MaterialIcon name="restart_alt" size={16} />}
            isLoading={restarting}
            onClick={restart}
          >
            Restart Xray
          </Button>

          <Button
            {...refreshBtnProps}
            flex={{ base: "1", sm: "initial" }}
            leftIcon={<MaterialIcon name="refresh" size={16} />}
            isLoading={overviewLoading}
            onClick={handleRefresh}
          >
            Refresh
          </Button>
        </Flex>
      </Flex>

      <PagePanelBody px={{ base: 3.5, md: 6 }} py={{ base: 4, md: 5 }}>
        {tab === "overview" ? (
          <VStack align="stretch" spacing={4}>
            {overviewLoading && !overview.system ? (
              <Flex justify="center" py={12}>
                <Spinner />
              </Flex>
            ) : (
              <>
                <SimpleGrid columns={{ base: 1, md: 2, xl: 4 }} spacing={3}>
                  <ServiceCard
                    icon="hub"
                    label="Xray Core"
                    online={Boolean(overview.xray?.online)}
                    line1={`${L("Versi", "Version")} ${overview.xray?.version || version || "-"}`}
                    line2={`${reachableInbounds}/${xrayInbounds.length} ${L("inbound aktif", "inbounds reachable")}`}
                  />
                  <ServiceCard
                    icon="terminal"
                    label="SSH Service"
                    online={Boolean(overview.ssh?.online)}
                    line1={`Uptime ${formatUptime(overview.ssh?.uptime_seconds)}`}
                    line2={`${overview.ssh?.sessions?.total || 0} ${L("sesi online", "active sessions")}`}
                  />
                  <ServiceCard
                    icon="dashboard"
                    label="A2vpn Panel"
                    online={Boolean(overview.system)}
                    line1={`${L("Versi", "Version")} ${overview.system?.version || "-"}`}
                    line2={`${overview.system?.total_user || 0} ${L("total user", "total users")}`}
                  />
                  <ServiceCard
                    icon="language"
                    label="Nginx & SSL"
                    online={Boolean(overview.domain?.nginx_available)}
                    statusText={overview.domain?.nginx_available ? "Online" : "Offline"}
                    line1="Port 80 / 443"
                    line2="Reverse Proxy + Certbot"
                  />
                </SimpleGrid>

                {/* Resource & Quick Links Card */}
                {overview.system && (
                  <Box {...cardProps} p={5}>
                    <Flex
                      justify="space-between"
                      align={{ base: "stretch", md: "center" }}
                      direction={{ base: "column", md: "row" }}
                      gap={4}
                    >
                      <SimpleGrid columns={{ base: 1, sm: 3 }} spacing={4} flex="1">
                        <Box {...innerCardProps} p={3.5}>
                          <Text
                            fontSize="11px"
                            fontWeight="700"
                            textTransform="uppercase"
                            color="#687086"
                            _dark={{ color: "#8E95A9" }}
                          >
                            CPU Usage
                          </Text>
                          <HStack spacing={2} align="baseline" mt={1}>
                            <Text fontSize="16px" fontWeight="700">
                              {overview.system.cpu_usage ?? 0}%
                            </Text>
                            <Text fontSize="12px" color="#687086" _dark={{ color: "#8E95A9" }}>
                              {overview.system.cpu_cores || "-"} core
                            </Text>
                          </HStack>
                        </Box>

                        <Box {...innerCardProps} p={3.5}>
                          <Text
                            fontSize="11px"
                            fontWeight="700"
                            textTransform="uppercase"
                            color="#687086"
                            _dark={{ color: "#8E95A9" }}
                          >
                            RAM Usage
                          </Text>
                          <HStack spacing={2} align="baseline" mt={1}>
                            <Text fontSize="16px" fontWeight="700">
                              {memPercent}%
                            </Text>
                            <Text fontSize="12px" color="#687086" _dark={{ color: "#8E95A9" }}>
                              {formatBytes(overview.system.mem_used || 0)} /{" "}
                              {formatBytes(overview.system.mem_total || 0)}
                            </Text>
                          </HStack>
                        </Box>

                        <Box {...innerCardProps} p={3.5}>
                          <Text
                            fontSize="11px"
                            fontWeight="700"
                            textTransform="uppercase"
                            color="#687086"
                            _dark={{ color: "#8E95A9" }}
                          >
                            Backup Config Xray
                          </Text>
                          <HStack spacing={2} align="baseline" mt={1}>
                            <Text fontSize="16px" fontWeight="700">
                              {backups.length}
                            </Text>
                            <Text fontSize="12px" color="#687086" _dark={{ color: "#8E95A9" }}>
                              {L("titik rollback tersedia", "rollback points available")}
                            </Text>
                          </HStack>
                        </Box>
                      </SimpleGrid>

                      <HStack spacing={2} flexShrink={0}>
                        <Button
                          {...secondaryBtnProps}
                          leftIcon={<MaterialIcon name="code" size={16} />}
                          onClick={() => setTab("xray")}
                        >
                          Edit Xray Config
                        </Button>
                        <Button
                          {...secondaryBtnProps}
                          leftIcon={<MaterialIcon name="article" size={16} />}
                          onClick={() => setTab("logs")}
                        >
                          {L("Buka Live Logs", "Open Live Logs")}
                        </Button>
                      </HStack>
                    </Flex>
                  </Box>
                )}
              </>
            )}
          </VStack>
        ) : tab === "xray" ? (
          <VStack align="stretch" spacing={4}>
            {/* Editor Toolbar */}
            <Flex
              {...cardProps}
              px={5}
              py={3.5}
              justify="space-between"
              align={{ base: "stretch", md: "center" }}
              direction={{ base: "column", md: "row" }}
              gap={3}
            >
              <Box>
                <HStack spacing={2} flexWrap="wrap">
                  <Text fontSize="14px" fontWeight="700">
                    {L("Konfigurasi Xray Core (JSON)", "Xray Core Configuration (JSON)")}
                  </Text>
                  {validation && (
                    <Box
                      px={2.5}
                      py="2px"
                      borderRadius="6px"
                      fontSize="11.5px"
                      fontWeight="600"
                      bg={validation.ok ? "#DCFCE7" : "#FEE2E2"}
                      color={validation.ok ? "#15803D" : "#B91C1C"}
                      _dark={{
                        bg: validation.ok ? "#005236" : "#93000A",
                        color: validation.ok ? "#6FFBBE" : "#FFDAD6",
                      }}
                    >
                      {validation.text}
                    </Box>
                  )}
                </HStack>
                <Text fontSize="12px" color="#687086" _dark={{ color: "#8E95A9" }} mt={0.5}>
                  {L(
                    "Validasi JSON terlebih dahulu sebelum menyimpan agar Xray Core tetap berjalan lancar.",
                    "Validate JSON before saving to ensure Xray Core keeps running smoothly."
                  )}
                </Text>
              </Box>

              <HStack spacing={2} flexShrink={0} flexWrap="wrap">
                <IconButton
                  {...secondaryBtnProps}
                  w="34px"
                  px={0}
                  aria-label="Layar penuh"
                  icon={
                    <MaterialIcon
                      name={isFullScreen ? "fullscreen_exit" : "fullscreen"}
                      size={18}
                    />
                  }
                  onClick={toggleFullScreen}
                />
                <Button
                  {...secondaryBtnProps}
                  isLoading={validating}
                  onClick={validate}
                >
                  {L("Validasi", "Validate")}
                </Button>
                <Button
                  h="34px"
                  px={4}
                  fontSize="12.5px"
                  fontWeight="600"
                  borderRadius="8px"
                  bg="#5865F2"
                  color="#FFFFFF"
                  _hover={{ bg: "#4752C4" }}
                  _active={{ bg: "#3C45A5" }}
                  isDisabled={isLoading || isPostLoading || !isDirty}
                  isLoading={isPostLoading}
                  onClick={save}
                >
                  {L("Simpan & Terapkan", "Save & Apply")}
                </Button>
              </HStack>
            </Flex>

            {/* JSON Editor Box */}
            <Box
              {...cardProps}
              p={2}
              overflow="hidden"
              position="relative"
              ref={editorRef}
              height="480px"
            >
              <JsonEditor
                json={config}
                onChange={(value) => {
                  setEditorValue(value);
                  setValidation(null);
                }}
              />
            </Box>

            {/* Rollback Card */}
            <Flex
              {...cardProps}
              px={5}
              py={4}
              justify="space-between"
              align={{ base: "stretch", md: "flex-end" }}
              direction={{ base: "column", md: "row" }}
              gap={3}
            >
              <Box flex="1" minW="240px">
                <Text
                  fontSize="11px"
                  fontWeight="700"
                  letterSpacing="0.04em"
                  textTransform="uppercase"
                  color="#687086"
                  _dark={{ color: "#9AA3B8" }}
                  mb={1.5}
                >
                  {L("Rollback Backup Konfigurasi Xray", "Xray Configuration Rollback")}
                </Text>
                <Select
                  {...selectProps}
                  value={selectedBackup}
                  onChange={(event) => setSelectedBackup(event.target.value)}
                  placeholder={backups.length ? undefined : L("Belum ada backup konfigurasi", "No configuration backups yet")}
                >
                  {backups.map((backup) => (
                    <option key={backup.name} value={backup.name}>
                      {backup.name} · {new Date(backup.created_at).toLocaleString("id-ID")}
                    </option>
                  ))}
                </Select>
              </Box>
              <Button
                {...secondaryBtnProps}
                h="36px"
                px={4}
                leftIcon={<MaterialIcon name="history" size={16} />}
                onClick={rollback}
                isDisabled={!selectedBackup}
                isLoading={rollingBack}
              >
                Rollback
              </Button>
            </Flex>
          </VStack>
        ) : (
          <VStack align="stretch" spacing={3.5}>
            {/* Logs Filter & Actions Bar */}
            <Box {...cardProps} p={4}>
              <Flex
                justify="space-between"
                align={{ base: "stretch", lg: "center" }}
                direction={{ base: "column", lg: "row" }}
                gap={3}
              >
                {/* Source Filter Pills */}
                <HStack
                  spacing={1}
                  p="3px"
                  borderRadius="8px"
                  bg="#EEF1F8"
                  border="1px solid #D5DAE6"
                  _dark={{ bg: "#12151E", borderColor: "#282D3D" }}
                  flexWrap="wrap"
                >
                  {(
                    [
                      { id: "all", label: L("Semua", "All") },
                      { id: "xray", label: "Xray" },
                      { id: "ssh", label: "SSH" },
                      { id: "panel", label: "Panel" },
                      { id: "nginx", label: "Nginx" },
                    ] as const
                  ).map((src) => (
                    <Button
                      key={src.id}
                      size="xs"
                      h="28px"
                      px={2.5}
                      fontSize="12px"
                      fontWeight="600"
                      borderRadius="6px"
                      bg={logSource === src.id ? "#5865F2" : "transparent"}
                      color={logSource === src.id ? "#FFFFFF" : "#4A5065"}
                      _hover={{
                        bg: logSource === src.id ? "#4752C4" : "rgba(88,101,242,0.1)",
                      }}
                      _dark={{
                        bg: logSource === src.id ? "#5865F2" : "transparent",
                        color: logSource === src.id ? "#FFFFFF" : "#A6AEC4",
                        _hover: {
                          bg: logSource === src.id ? "#4752C4" : "rgba(255,255,255,0.06)",
                        },
                      }}
                      onClick={() => setLogSource(src.id)}
                    >
                      {src.label}
                    </Button>
                  ))}
                </HStack>

                <HStack spacing={2} flex="1" justify="flex-end" flexWrap="wrap">
                  <Input
                    {...inputProps}
                    maxW={{ base: "full", md: "260px" }}
                    placeholder={L("Cari baris log...", "Search log lines...")}
                    value={logSearch}
                    onChange={(event) => setLogSearch(event.target.value)}
                  />
                  <Button
                    {...secondaryBtnProps}
                    leftIcon={
                      <MaterialIcon
                        name={logsPaused ? "play_arrow" : "pause"}
                        size={16}
                      />
                    }
                    onClick={() => setLogsPaused((value) => !value)}
                  >
                    {logsPaused ? L("Lanjut", "Resume") : L("Jeda", "Pause")}
                  </Button>
                  <Button
                    {...secondaryBtnProps}
                    leftIcon={<MaterialIcon name="delete_sweep" size={16} />}
                    onClick={clearLogs}
                  >
                    {L("Bersihkan", "Clear")}
                  </Button>
                  <Button
                    {...secondaryBtnProps}
                    leftIcon={<MaterialIcon name="download" size={16} />}
                    onClick={downloadLogs}
                    isDisabled={!visibleLogs.length}
                  >
                    {L("Unduh", "Download")}
                  </Button>
                </HStack>
              </Flex>

              <Flex justify="space-between" align="center" mt={3} flexWrap="wrap" gap={2}>
                <Checkbox
                  size="sm"
                  colorScheme="primary"
                  isChecked={autoScroll}
                  onChange={(event) => setAutoScroll(event.target.checked)}
                >
                  <Text fontSize="12.5px" color="#687086" _dark={{ color: "#9AA3B8" }}>
                    {L("Auto-scroll ke baris terbaru", "Auto-scroll to latest line")}
                  </Text>
                </Checkbox>

                <HStack spacing={2} fontSize="12px" color="#687086" _dark={{ color: "#8E95A9" }}>
                  <Box
                    w="7px"
                    h="7px"
                    borderRadius="full"
                    bg={logsPaused ? "#F59E0B" : "#22C55E"}
                  />
                  <Text>
                    {visibleLogs.length} {L("baris", "lines")}
                    {logsUpdatedAt
                      ? ` · ${L("diperbarui", "updated")} ${logsUpdatedAt.toLocaleTimeString(isEn ? "en-US" : "id-ID")}`
                      : ""}
                    {logsPaused ? ` · ${L("dijeda", "paused")}` : " · live"}
                  </Text>
                </HStack>
              </Flex>
            </Box>

            {/* Terminal Console */}
            <Box
              border="1px solid #D5DAE6"
              bg="#10131C"
              _dark={{ borderColor: "#282D3D", bg: "#0D1017" }}
              borderRadius="12px"
              height="480px"
              p={4}
              overflowY="auto"
              ref={logsDiv}
            >
              {visibleLogs.length ? (
                visibleLogs.map((message, index) => {
                  const tagEnd = message.indexOf("]");
                  const tag = tagEnd > 0 ? message.slice(0, tagEnd + 1) : "";
                  const rest = tagEnd > 0 ? message.slice(tagEnd + 1) : message;
                  return (
                    <Text
                      fontSize="12px"
                      fontFamily="mono"
                      lineHeight="1.55"
                      color="#D4D8E8"
                      key={`${index}-${message.slice(0, 32)}`}
                      whiteSpace="pre-wrap"
                      wordBreak="break-word"
                    >
                      {tag && (
                        <Box as="span" color={logTagColor(message)} fontWeight="700">
                          {tag}
                        </Box>
                      )}
                      {rest}
                    </Text>
                  );
                })
              ) : (
                <Flex justify="center" align="center" h="full" color="#687086">
                  <Text fontSize="13px">{L("Belum ada baris log untuk ditampilkan.", "No log lines to display.")}</Text>
                </Flex>
              )}
            </Box>
          </VStack>
        )}
      </PagePanelBody>
    </PagePanel>
  );
};
