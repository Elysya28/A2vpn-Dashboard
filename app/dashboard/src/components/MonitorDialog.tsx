import { PagePanel, PagePanelBody } from "./PagePanel";
import {
  Box,
  Button,
  Flex,
  Grid,
  HStack,
  SimpleGrid,
  Spinner,
  Text,
  Tooltip,
  VStack,
  useColorMode,
  useToast,
} from "@chakra-ui/react";
import { useDashboard } from "contexts/DashboardContext";
import { FC, useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { fetch } from "service/http";
import { formatBytes } from "utils/formatByte";
import { MaterialIcon } from "./MaterialIcon";

type MonitorData = {
  hostname: string;
  os: string;
  kernel: string;
  arch: string;
  uptime_seconds: number;
  public_ip: string;
  isp: string;
  location: string;
  cpu: {
    percent: number;
    cores: number;
    model: string;
    load_1: number;
    load_5: number;
    load_15: number;
  };
  memory: {
    total: number;
    used: number;
    available: number;
    percent: number;
    swap_total: number;
    swap_used: number;
    swap_percent: number;
  };
  disk: {
    total: number;
    used: number;
    free: number;
    percent: number;
    mount: string;
  };
  network: {
    interface: string;
    rx_bytes_per_sec: number;
    tx_bytes_per_sec: number;
    rx_total: number;
    tx_total: number;
  };
};

const cardProps = {
  bg: "#FFFFFF",
  border: "1px solid #D5DAE6",
  borderRadius: "12px",
  _dark: {
    bg: "#1B1F2A",
    borderColor: "#32384A",
  },
};

const footerBoxProps = {
  bg: "#F7F8FC",
  border: "1px solid #E2E6F0",
  borderRadius: "8px",
  _dark: {
    bg: "#171B26",
    borderColor: "#32384A",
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

const safeFormatBytes = (val: number) => {
  if (!Number.isFinite(val) || val < 1) return "0 B";
  return String(formatBytes(val));
};

const splitSpeed = (bytesPerSec: number): { value: string; unit: string } => {
  if (!Number.isFinite(bytesPerSec) || bytesPerSec < 1) {
    return { value: "0", unit: "B/s" };
  }
  const formatted = String(formatBytes(bytesPerSec, 1));
  const [val, unit] = formatted.split(" ");
  return { value: val || "0", unit: `${unit || "B"}/s` };
};

const formatSpeed = (bytesPerSec: number) => `${safeFormatBytes(bytesPerSec)}/s`;

const formatUptime = (seconds: number, isEn: boolean) => {
  if (!seconds || seconds < 60) return isEn ? "< 1m" : "< 1 mnt";
  const days = Math.floor(seconds / 86400);
  const hours = Math.floor((seconds % 86400) / 3600);
  const mins = Math.floor((seconds % 3600) / 60);
  if (days > 0) {
    return isEn ? `${days}d ${hours}h ${mins}m` : `${days}h ${hours}j ${mins}m`;
  }
  if (hours > 0) {
    return isEn ? `${hours}h ${mins}m` : `${hours}j ${mins}m`;
  }
  return isEn ? `${mins}m` : `${mins} mnt`;
};

const shortenCpuModel = (model: string) =>
  model
    .replace(/\s+\d+-Core\s+Processor/i, "")
    .replace(/\s+Processor/i, "")
    .replace(/\(R\)|\(TM\)/gi, "")
    .trim();

const shortenOs = (os: string) =>
  os
    .replace(/GNU\/Linux\s*/i, "")
    .replace(/\s*\([^)]*\)/g, "")
    .trim();

const shortenKernel = (kernel: string) => kernel.replace(/-generic$/i, "");

const dialToneColor = (pct: number, isDark: boolean) => {
  if (pct >= 85) return isDark ? "#FFB4AB" : "#DC2626";
  if (pct >= 65) return isDark ? "#FFB689" : "#D97706";
  return "#5865F2";
};

const speedToGaugePercent = (bytesPerSec: number) => {
  if (!Number.isFinite(bytesPerSec) || bytesPerSec <= 0) return 0;
  const maxLog = Math.log10(100 * 1024 * 1024);
  const valLog = Math.log10(Math.max(1024, bytesPerSec));
  return Math.max(8, Math.min(100, Math.round((valLog / maxLog) * 100)));
};

const ARC_FULL = 289.03; // 2 * pi * 46
const ARC_MAX = 192.68; // 240 / 360 * 289.03

const ArcDial: FC<{
  percent: number;
  valueText: string;
  subLabel: string;
  strokeColor: string;
  isDark: boolean;
}> = ({ percent, valueText, subLabel, strokeColor, isDark }) => {
  const clamped = Math.max(0, Math.min(100, percent));
  const fillLen = Number(((clamped / 100) * ARC_MAX).toFixed(2));

  return (
    <Box
      position="relative"
      w="132px"
      h="116px"
      mx="auto"
      display="flex"
      alignItems="center"
      justifyContent="center"
    >
      <svg
        width="132"
        height="116"
        viewBox="0 0 120 108"
        aria-hidden="true"
      >
        {/* Outer subtle dotted tick ring */}
        <circle
          cx="60"
          cy="60"
          r="52"
          fill="none"
          stroke={isDark ? "#454655" : "#CBD2E1"}
          strokeWidth="1.5"
          strokeDasharray="1.5 5.5"
          transform="rotate(150 60 60)"
        />
        {/* 240° Open-Arc Track */}
        <circle
          cx="60"
          cy="60"
          r="46"
          fill="none"
          stroke={isDark ? "#313540" : "#E2E6F0"}
          strokeWidth="8"
          strokeLinecap="round"
          strokeDasharray={`${ARC_MAX} ${ARC_FULL}`}
          transform="rotate(150 60 60)"
        />
        {/* 240° Active Progress Arc */}
        {fillLen > 0 && (
          <circle
            cx="60"
            cy="60"
            r="46"
            fill="none"
            stroke={strokeColor}
            strokeWidth="8"
            strokeLinecap="round"
            strokeDasharray={`${fillLen} ${ARC_FULL}`}
            transform="rotate(150 60 60)"
            style={{ transition: "stroke-dasharray 400ms ease, stroke 250ms ease" }}
          />
        )}
      </svg>

      <Flex
        position="absolute"
        inset={0}
        pt={2}
        direction="column"
        align="center"
        justify="center"
        textAlign="center"
      >
        <Text
          fontFamily="heading"
          fontSize={valueText.length > 6 ? "19px" : "22px"}
          fontWeight="700"
          lineHeight="1.2"
          className="tabular-nums"
          color="#141824"
          _dark={{ color: "#DFE2F1" }}
        >
          {valueText}
        </Text>
        <Text
          fontSize="11px"
          fontWeight="600"
          letterSpacing="0.06em"
          textTransform="uppercase"
          color="#687086"
          _dark={{ color: "#8F8FA0" }}
          mt={0.5}
        >
          {subLabel}
        </Text>
      </Flex>
    </Box>
  );
};

export const MonitorDialog: FC = () => {
  const { isShowingMonitor, openOnlyPage } = useDashboard();
  const { i18n } = useTranslation();
  const isEn = (i18n.language || "id").toLowerCase().startsWith("en");
  const L = (idText: string, enText: string) => (isEn ? enText : idText);
  const { colorMode } = useColorMode();
  const isDark = colorMode === "dark";
  const toast = useToast();

  const [data, setData] = useState<MonitorData | null>(null);
  const [tunnel, setTunnel] = useState<{
    xray?: any;
    ssh?: any;
    domainMgr?: any;
    certs?: any;
    system?: any;
  }>({});
  const [loading, setLoading] = useState(false);
  const [paused, setPaused] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(
    async (silent = false) => {
      if (!silent) setLoading(true);
      try {
        const requests: Promise<any>[] = [
          fetch<MonitorData>("/system/monitor"),
          fetch("/xray-server").catch(() => undefined),
          fetch("/ssh-server").catch(() => undefined),
        ];
        if (!silent) {
          requests.push(
            fetch("/domain-manager").catch(() => undefined),
            fetch("/domain-certificates").catch(() => undefined),
            fetch("/system").catch(() => undefined)
          );
        }
        const results = await Promise.all(requests);
        const res = results[0] as MonitorData;
        setData(res);
        setTunnel((prev) => ({
          xray: results[1] !== undefined ? results[1] : prev.xray,
          ssh: results[2] !== undefined ? results[2] : prev.ssh,
          domainMgr: !silent && results[3] !== undefined ? results[3] : prev.domainMgr,
          certs: !silent && results[4] !== undefined ? results[4] : prev.certs,
          system: !silent && results[5] !== undefined ? results[5] : prev.system,
        }));
        setError("");
      } catch {
        setError(
          isEn
            ? "Failed to load VPS monitor data."
            : "Gagal mengambil data monitor VPS."
        );
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [isEn]
  );

  useEffect(() => {
    if (!isShowingMonitor) return;
    load(false);
    if (paused) return;
    const timer = window.setInterval(() => load(true), 3000);
    return () => window.clearInterval(timer);
  }, [isShowingMonitor, paused, load]);

  const copyIp = async () => {
    if (!data?.public_ip) return;
    try {
      await navigator.clipboard.writeText(data.public_ip);
      toast({
        title: L("IP Publik disalin", "Public IP copied"),
        status: "success",
        duration: 2000,
        isClosable: true,
        position: "top",
      });
    } catch {
      // ignore clipboard errors
    }
  };

  const totalSpeedBps =
    (data?.network.rx_bytes_per_sec || 0) +
    (data?.network.tx_bytes_per_sec || 0);
  const speedSplit = splitSpeed(totalSpeedBps);

  const cpuStroke = dialToneColor(data?.cpu.percent || 0, isDark);
  const ramStroke = dialToneColor(data?.memory.percent || 0, isDark);
  const diskStroke = dialToneColor(data?.disk.percent || 0, isDark);
  const speedStroke = isDark ? "#4EDEA3" : "#16A34A";

  const xrayInbounds: any[] = tunnel.xray?.inbounds || [];
  const xrayReachable = xrayInbounds.filter((i) => i.reachable).length;
  const xrayOnlineUsers = tunnel.xray?.online_user_count || 0;
  const xrayOnlineIps = tunnel.xray?.online_ip_count || 0;
  const xrayCooldown = tunnel.xray?.cooldown_user_count || 0;

  const sshOnline = Boolean(tunnel.ssh?.online);
  const sshSessions = tunnel.ssh?.sessions?.total || 0;
  const sshUsersOnline = tunnel.ssh?.sessions?.users?.length || 0;
  const sshCooldown = tunnel.ssh?.cooldown?.count || 0;
  const sshListeners: Record<string, string> = tunnel.ssh?.listeners || {};

  const nginxOnline = Boolean(tunnel.domainMgr?.nginx_available);
  const certList: any[] = tunnel.certs?.domains || [];
  const validCerts = certList.filter((c) => c.certificate_status === "valid").length;
  const dueCerts = certList.filter((c) => c.renewal_due).length;

  const totalCooldown = xrayCooldown + sshCooldown;
  const totalXrayUsers = tunnel.system?.users_xray ?? 0;
  const totalSshUsers = tunnel.system?.users_ssh ?? 0;
  const activeUsersCount = tunnel.system?.users_active ?? 0;

  return (
    <PagePanel isOpen={isShowingMonitor}>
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
            <MaterialIcon name="monitoring" size={19} />
          </Flex>
          <Text fontFamily="heading" fontSize="20px" fontWeight="700">
            Monitor
          </Text>
          <HStack
            spacing={1.5}
            px={2.5}
            py="3px"
            borderRadius="full"
            fontSize="11px"
            fontWeight="700"
            bg={paused ? "#EEF1F8" : "#DCFCE7"}
            color={paused ? "#687086" : "#15803D"}
            _dark={{
              bg: paused ? "#313540" : "#005236",
              color: paused ? "#C6C5D7" : "#6FFBBE",
            }}
          >
            <Box
              w="6px"
              h="6px"
              borderRadius="full"
              bg={paused ? "#8F8FA0" : "#4EDEA3"}
            />
            <Text as="span">{paused ? L("Dijeda", "Paused") : "Live · 3s"}</Text>
          </HStack>
        </HStack>

        <HStack spacing={2}>
          <Button
            {...secondaryBtnProps}
            leftIcon={
              <MaterialIcon name={paused ? "play_arrow" : "pause"} size={16} />
            }
            onClick={() => setPaused((p) => !p)}
          >
            {paused ? L("Lanjut", "Resume") : L("Jeda", "Pause")}
          </Button>
          <Button
            {...secondaryBtnProps}
            leftIcon={<MaterialIcon name="refresh" size={16} />}
            isLoading={loading}
            onClick={() => load(false)}
          >
            Refresh
          </Button>
        </HStack>
      </Flex>

      <PagePanelBody px={{ base: 3.5, md: 6 }} py={{ base: 4, md: 5 }}>
        {loading && !data ? (
          <Flex justify="center" py={14}>
            <Spinner />
          </Flex>
        ) : error && !data ? (
          <Box {...cardProps} p={6} textAlign="center" color="#B91C1C">
            <Text fontSize="13.5px" fontWeight="600">
              {error}
            </Text>
          </Box>
        ) : data ? (
          <VStack align="stretch" spacing={4}>
            {/* Unified Server Info Bar */}
            <Grid
              {...cardProps}
              templateColumns={{
                base: "1fr",
                sm: "repeat(2, 1fr)",
                lg: "repeat(4, 1fr)",
              }}
              overflow="hidden"
            >
              {/* Public IP */}
              <Flex
                px={4}
                py={3.5}
                align="center"
                justify="space-between"
                gap={2}
                borderBottom={{ base: "1px solid #E2E6F0", lg: "none" }}
                borderRight={{ base: "none", sm: "1px solid #E2E6F0" }}
                _dark={{ borderColor: "#32384A" }}
              >
                <HStack spacing={2.5} minW={0}>
                  <Box color="#4338CA" _dark={{ color: "#BEC2FF" }} flexShrink={0}>
                    <MaterialIcon name="public" size={18} />
                  </Box>
                  <Box minW={0}>
                    <Text
                      fontSize="10.5px"
                      fontWeight="700"
                      letterSpacing="0.05em"
                      textTransform="uppercase"
                      color="#687086"
                      _dark={{ color: "#8F8FA0" }}
                    >
                      {L("IP Publik", "Public IP")}
                    </Text>
                    <Text
                      fontFamily="mono"
                      fontSize="12.5px"
                      fontWeight="600"
                      className="tabular-nums"
                      isTruncated
                    >
                      {data.public_ip || "-"}
                    </Text>
                  </Box>
                </HStack>
                <Tooltip label={L("Salin IP Publik", "Copy Public IP")} placement="top">
                  <Box
                    as="button"
                    type="button"
                    aria-label="Copy Public IP"
                    onClick={copyIp}
                    w="28px"
                    h="28px"
                    borderRadius="6px"
                    display="inline-flex"
                    alignItems="center"
                    justifyContent="center"
                    flexShrink={0}
                    bg="#EEF1F8"
                    color="#4A5065"
                    _hover={{ bg: "#E2E6F0", color: "#141824" }}
                    _dark={{
                      bg: "#262A35",
                      color: "#C6C5D7",
                      _hover: { bg: "#353945", color: "#FFFFFF" },
                    }}
                  >
                    <MaterialIcon name="content_copy" size={14} />
                  </Box>
                </Tooltip>
              </Flex>

              {/* ISP & Location */}
              <Flex
                px={4}
                py={3.5}
                align="center"
                gap={2.5}
                minW={0}
                borderBottom={{ base: "1px solid #E2E6F0", lg: "none" }}
                borderRight={{ base: "none", lg: "1px solid #E2E6F0" }}
                _dark={{ borderColor: "#32384A" }}
              >
                <Box color="#16A34A" _dark={{ color: "#4EDEA3" }} flexShrink={0}>
                  <MaterialIcon name="router" size={18} />
                </Box>
                <Box minW={0}>
                  <Text
                    fontSize="10.5px"
                    fontWeight="700"
                    letterSpacing="0.05em"
                    textTransform="uppercase"
                    color="#687086"
                    _dark={{ color: "#8F8FA0" }}
                  >
                    {L("ISP & Lokasi", "ISP & Location")}
                  </Text>
                  <Text
                    fontSize="13px"
                    fontWeight="500"
                    isTruncated
                    title={`${data.location} · ${data.isp}`}
                  >
                    {data.location || "-"}{" "}
                    <Box
                      as="span"
                      color="#687086"
                      _dark={{ color: "#8F8FA0" }}
                    >
                      · {data.isp || "-"}
                    </Box>
                  </Text>
                </Box>
              </Flex>

              {/* VPS Uptime */}
              <Flex
                px={4}
                py={3.5}
                align="center"
                gap={2.5}
                minW={0}
                borderBottom={{ base: "1px solid #E2E6F0", sm: "none" }}
                borderRight={{ base: "none", sm: "1px solid #E2E6F0" }}
                _dark={{ borderColor: "#32384A" }}
              >
                <Box color="#4338CA" _dark={{ color: "#BEC2FF" }} flexShrink={0}>
                  <MaterialIcon name="schedule" size={18} />
                </Box>
                <Box minW={0}>
                  <Text
                    fontSize="10.5px"
                    fontWeight="700"
                    letterSpacing="0.05em"
                    textTransform="uppercase"
                    color="#687086"
                    _dark={{ color: "#8F8FA0" }}
                  >
                    {L("Uptime VPS", "VPS Uptime")}
                  </Text>
                  <Text
                    fontFamily="mono"
                    fontSize="12.5px"
                    fontWeight="600"
                    className="tabular-nums"
                    isTruncated
                  >
                    {formatUptime(data.uptime_seconds, isEn)}
                  </Text>
                </Box>
              </Flex>

              {/* OS & Kernel */}
              <Flex px={4} py={3.5} align="center" gap={2.5} minW={0}>
                <Box color="#687086" _dark={{ color: "#C6C5D7" }} flexShrink={0}>
                  <MaterialIcon name="dns" size={18} />
                </Box>
                <Box minW={0}>
                  <Text
                    fontSize="10.5px"
                    fontWeight="700"
                    letterSpacing="0.05em"
                    textTransform="uppercase"
                    color="#687086"
                    _dark={{ color: "#8F8FA0" }}
                  >
                    OS &amp; Kernel
                  </Text>
                  <Text
                    fontSize="13px"
                    fontWeight="500"
                    isTruncated
                    title={`${data.os} · ${data.kernel}`}
                  >
                    {shortenOs(data.os)}{" "}
                    <Box
                      as="span"
                      fontFamily="mono"
                      fontSize="12px"
                      color="#687086"
                      _dark={{ color: "#8F8FA0" }}
                    >
                      · {shortenKernel(data.kernel)}
                    </Box>
                  </Text>
                </Box>
              </Flex>
            </Grid>

            {/* 4 Open-Arc (240°) Speedometer Dial Cards */}
            <SimpleGrid columns={{ base: 1, sm: 2, lg: 4 }} spacing={3.5}>
              {/* CPU Arc Dial */}
              <Flex
                {...cardProps}
                p={4}
                direction="column"
                justify="space-between"
                gap={3}
              >
                <Flex align="center" justify="space-between" gap={2}>
                  <HStack spacing={2}>
                    <Box color="#4338CA" _dark={{ color: "#BEC2FF" }}>
                      <MaterialIcon name="memory" size={18} />
                    </Box>
                    <Text fontSize="15px" fontWeight="600">
                      CPU
                    </Text>
                  </HStack>
                  <Box
                    px={2}
                    py="2px"
                    borderRadius="6px"
                    fontFamily="mono"
                    fontSize="11.5px"
                    bg="#EEF1F8"
                    color="#687086"
                    _dark={{ bg: "#262A35", color: "#8F8FA0" }}
                  >
                    {data.cpu.cores} core
                  </Box>
                </Flex>

                <ArcDial
                  percent={data.cpu.percent}
                  valueText={`${data.cpu.percent.toFixed(1)}%`}
                  subLabel="CPU"
                  strokeColor={cpuStroke}
                  isDark={isDark}
                />

                <VStack {...footerBoxProps} align="stretch" spacing={1} px={3} py={2}>
                  <Flex justify="space-between" align="center" gap={2}>
                    <Text fontSize="12px" color="#687086" _dark={{ color: "#8F8FA0" }}>
                      Model
                    </Text>
                    <Text
                      fontSize="12px"
                      fontWeight="500"
                      isTruncated
                      maxW="150px"
                      title={data.cpu.model}
                    >
                      {shortenCpuModel(data.cpu.model)}
                    </Text>
                  </Flex>
                  <Flex justify="space-between" align="center" gap={2}>
                    <Text fontSize="12px" color="#687086" _dark={{ color: "#8F8FA0" }}>
                      Load
                    </Text>
                    <Text
                      fontFamily="mono"
                      fontSize="11.5px"
                      color="#4A5065"
                      _dark={{ color: "#C6C5D7" }}
                      className="tabular-nums"
                    >
                      {data.cpu.load_1} · {data.cpu.load_5} · {data.cpu.load_15}
                    </Text>
                  </Flex>
                </VStack>
              </Flex>

              {/* RAM Arc Dial */}
              <Flex
                {...cardProps}
                p={4}
                direction="column"
                justify="space-between"
                gap={3}
              >
                <Flex align="center" justify="space-between" gap={2}>
                  <HStack spacing={2}>
                    <Box color="#4338CA" _dark={{ color: "#BEC2FF" }}>
                      <MaterialIcon name="developer_board" size={18} />
                    </Box>
                    <Text fontSize="15px" fontWeight="600">
                      RAM
                    </Text>
                  </HStack>
                  <Box
                    px={2}
                    py="2px"
                    borderRadius="6px"
                    fontFamily="mono"
                    fontSize="11.5px"
                    bg="#EEF1F8"
                    color="#687086"
                    _dark={{ bg: "#262A35", color: "#8F8FA0" }}
                    className="tabular-nums"
                  >
                    {safeFormatBytes(data.memory.total)}
                  </Box>
                </Flex>

                <ArcDial
                  percent={data.memory.percent}
                  valueText={`${data.memory.percent.toFixed(1)}%`}
                  subLabel={L("Memori", "Memory")}
                  strokeColor={ramStroke}
                  isDark={isDark}
                />

                <VStack {...footerBoxProps} align="stretch" spacing={1} px={3} py={2}>
                  <Flex justify="space-between" align="center" gap={2}>
                    <Text fontSize="12px" color="#687086" _dark={{ color: "#8F8FA0" }}>
                      {L("Terpakai", "Used")}
                    </Text>
                    <Text fontFamily="mono" fontSize="11.5px" fontWeight="500" className="tabular-nums">
                      {safeFormatBytes(data.memory.used)}
                    </Text>
                  </Flex>
                  <Flex justify="space-between" align="center" gap={2}>
                    <Text fontSize="12px" color="#687086" _dark={{ color: "#8F8FA0" }}>
                      Swap
                    </Text>
                    <Text
                      fontFamily="mono"
                      fontSize="11.5px"
                      color="#4A5065"
                      _dark={{ color: "#C6C5D7" }}
                      className="tabular-nums"
                    >
                      {safeFormatBytes(data.memory.swap_used)} / {safeFormatBytes(data.memory.swap_total)}
                    </Text>
                  </Flex>
                </VStack>
              </Flex>

              {/* Storage Arc Dial */}
              <Flex
                {...cardProps}
                p={4}
                direction="column"
                justify="space-between"
                gap={3}
              >
                <Flex align="center" justify="space-between" gap={2}>
                  <HStack spacing={2}>
                    <Box color="#D97706" _dark={{ color: "#FFB689" }}>
                      <MaterialIcon name="storage" size={18} />
                    </Box>
                    <Text fontSize="15px" fontWeight="600">
                      Storage
                    </Text>
                  </HStack>
                  <Box
                    px={2}
                    py="2px"
                    borderRadius="6px"
                    fontFamily="mono"
                    fontSize="11.5px"
                    bg="#EEF1F8"
                    color="#687086"
                    _dark={{ bg: "#262A35", color: "#8F8FA0" }}
                  >
                    {data.disk.mount}
                  </Box>
                </Flex>

                <ArcDial
                  percent={data.disk.percent}
                  valueText={`${data.disk.percent.toFixed(1)}%`}
                  subLabel="Disk"
                  strokeColor={diskStroke}
                  isDark={isDark}
                />

                <VStack {...footerBoxProps} align="stretch" spacing={1} px={3} py={2}>
                  <Flex justify="space-between" align="center" gap={2}>
                    <Text fontSize="12px" color="#687086" _dark={{ color: "#8F8FA0" }}>
                      {L("Terpakai", "Used")}
                    </Text>
                    <Text fontFamily="mono" fontSize="11.5px" fontWeight="500" className="tabular-nums">
                      {safeFormatBytes(data.disk.used)} / {safeFormatBytes(data.disk.total)}
                    </Text>
                  </Flex>
                  <Flex justify="space-between" align="center" gap={2}>
                    <Text fontSize="12px" color="#687086" _dark={{ color: "#8F8FA0" }}>
                      {L("Tersedia", "Free")}
                    </Text>
                    <Text
                      fontFamily="mono"
                      fontSize="11.5px"
                      fontWeight="600"
                      color="#D97706"
                      _dark={{ color: "#FFB689" }}
                      className="tabular-nums"
                    >
                      {safeFormatBytes(data.disk.free)}
                    </Text>
                  </Flex>
                </VStack>
              </Flex>

              {/* Speed Arc Dial */}
              <Flex
                {...cardProps}
                p={4}
                direction="column"
                justify="space-between"
                gap={3}
              >
                <Flex align="center" justify="space-between" gap={2}>
                  <HStack spacing={2}>
                    <Box color="#16A34A" _dark={{ color: "#4EDEA3" }}>
                      <MaterialIcon name="speed" size={18} />
                    </Box>
                    <Text fontSize="15px" fontWeight="600">
                      Speed
                    </Text>
                  </HStack>
                  <Box
                    px={2}
                    py="2px"
                    borderRadius="6px"
                    fontFamily="mono"
                    fontSize="11.5px"
                    bg="#EEF1F8"
                    color="#687086"
                    _dark={{ bg: "#262A35", color: "#8F8FA0" }}
                  >
                    {data.network.interface}
                  </Box>
                </Flex>

                <ArcDial
                  percent={speedToGaugePercent(totalSpeedBps)}
                  valueText={speedSplit.value}
                  subLabel={speedSplit.unit}
                  strokeColor={speedStroke}
                  isDark={isDark}
                />

                <VStack {...footerBoxProps} align="stretch" spacing={1} px={3} py={2}>
                  <Flex justify="space-between" align="center" gap={2}>
                    <Text fontSize="12px" color="#687086" _dark={{ color: "#8F8FA0" }}>
                      Down
                    </Text>
                    <Text
                      fontFamily="mono"
                      fontSize="11.5px"
                      fontWeight="600"
                      color="#4338CA"
                      _dark={{ color: "#BEC2FF" }}
                      className="tabular-nums"
                    >
                      ↓ {formatSpeed(data.network.rx_bytes_per_sec)}
                    </Text>
                  </Flex>
                  <Flex justify="space-between" align="center" gap={2}>
                    <Text fontSize="12px" color="#687086" _dark={{ color: "#8F8FA0" }}>
                      Up
                    </Text>
                    <Text
                      fontFamily="mono"
                      fontSize="11.5px"
                      fontWeight="600"
                      color="#16A34A"
                      _dark={{ color: "#4EDEA3" }}
                      className="tabular-nums"
                    >
                      ↑ {formatSpeed(data.network.tx_bytes_per_sec)}
                    </Text>
                  </Flex>
                </VStack>
              </Flex>
            </SimpleGrid>

            {/* Info Tunneling Section */}
            <VStack align="stretch" spacing={3} pt={1}>
              <Flex justify="space-between" align="center" gap={2} flexWrap="wrap">
                <HStack spacing={2}>
                  <Box color="#4338CA" _dark={{ color: "#BEC2FF" }}>
                    <MaterialIcon name="vpn_lock" size={18} />
                  </Box>
                  <Text fontSize="14.5px" fontWeight="700">
                    {L("Info Tunneling", "Tunneling Overview")}
                  </Text>
                </HStack>
                <Text fontSize="12px" color="#687086" _dark={{ color: "#8F8FA0" }}>
                  {L("Klik kartu untuk membuka detail layanan", "Click a card to open service details")}
                </Text>
              </Flex>

              <SimpleGrid columns={{ base: 1, sm: 2, lg: 4 }} spacing={3.5}>
                {/* 1. Xray Core Card */}
                <Box
                  {...cardProps}
                  p={4}
                  cursor="pointer"
                  transition="border-color 140ms ease, transform 140ms ease"
                  _hover={{ borderColor: "#5865F2" }}
                  onClick={() => openOnlyPage("xray")}
                >
                  <Flex justify="space-between" align="center" gap={2} mb={2.5}>
                    <HStack spacing={2}>
                      <Box color="#4338CA" _dark={{ color: "#BEC2FF" }}>
                        <MaterialIcon name="hub" size={18} />
                      </Box>
                      <Text fontSize="14px" fontWeight="700">
                        Xray Core
                      </Text>
                    </HStack>
                    <Box
                      px={2}
                      py="2px"
                      borderRadius="full"
                      fontSize="10.5px"
                      fontWeight="700"
                      textTransform="uppercase"
                      bg={tunnel.xray?.online ? "#DCFCE7" : "#FEE2E2"}
                      color={tunnel.xray?.online ? "#15803D" : "#B91C1C"}
                      _dark={{
                        bg: tunnel.xray?.online ? "#005236" : "#93000A",
                        color: tunnel.xray?.online ? "#6FFBBE" : "#FFDAD6",
                      }}
                    >
                      {tunnel.xray?.online ? "Online" : "Offline"}
                    </Box>
                  </Flex>

                  <VStack {...footerBoxProps} align="stretch" spacing={1} px={3} py={2}>
                    <Flex justify="space-between" align="center" gap={2}>
                      <Text fontSize="12px" color="#687086" _dark={{ color: "#8F8FA0" }}>
                        {L("Versi · Inbound", "Version · Inbounds")}
                      </Text>
                      <Text fontFamily="mono" fontSize="11.5px" fontWeight="600" className="tabular-nums">
                        v{tunnel.xray?.version || "-"} · {xrayReachable}/{xrayInbounds.length}
                      </Text>
                    </Flex>
                    <Flex justify="space-between" align="center" gap={2}>
                      <Text fontSize="12px" color="#687086" _dark={{ color: "#8F8FA0" }}>
                        Online
                      </Text>
                      <Text
                        fontFamily="mono"
                        fontSize="11.5px"
                        fontWeight="600"
                        color="#4338CA"
                        _dark={{ color: "#BEC2FF" }}
                        className="tabular-nums"
                      >
                        {xrayOnlineUsers} {L("user", "users")} · {xrayOnlineIps} IP
                      </Text>
                    </Flex>
                  </VStack>
                </Box>

                {/* 2. SSH Server Card */}
                <Box
                  {...cardProps}
                  p={4}
                  cursor="pointer"
                  transition="border-color 140ms ease, transform 140ms ease"
                  _hover={{ borderColor: "#5865F2" }}
                  onClick={() => openOnlyPage("ssh")}
                >
                  <Flex justify="space-between" align="center" gap={2} mb={2.5}>
                    <HStack spacing={2}>
                      <Box color="#16A34A" _dark={{ color: "#4EDEA3" }}>
                        <MaterialIcon name="terminal" size={18} />
                      </Box>
                      <Text fontSize="14px" fontWeight="700">
                        SSH Server
                      </Text>
                    </HStack>
                    <Box
                      px={2}
                      py="2px"
                      borderRadius="full"
                      fontSize="10.5px"
                      fontWeight="700"
                      textTransform="uppercase"
                      bg={sshOnline ? "#DCFCE7" : "#FEE2E2"}
                      color={sshOnline ? "#15803D" : "#B91C1C"}
                      _dark={{
                        bg: sshOnline ? "#005236" : "#93000A",
                        color: sshOnline ? "#6FFBBE" : "#FFDAD6",
                      }}
                    >
                      {sshOnline ? "Online" : "Offline"}
                    </Box>
                  </Flex>

                  <VStack {...footerBoxProps} align="stretch" spacing={1} px={3} py={2}>
                    <Flex justify="space-between" align="center" gap={2}>
                      <Text fontSize="12px" color="#687086" _dark={{ color: "#8F8FA0" }}>
                        Uptime
                      </Text>
                      <Text fontFamily="mono" fontSize="11.5px" fontWeight="600" className="tabular-nums">
                        {formatUptime(tunnel.ssh?.uptime_seconds || 0, isEn)}
                      </Text>
                    </Flex>
                    <Flex justify="space-between" align="center" gap={2}>
                      <Text fontSize="12px" color="#687086" _dark={{ color: "#8F8FA0" }}>
                        {L("Sesi Online", "Sessions")}
                      </Text>
                      <Text
                        fontFamily="mono"
                        fontSize="11.5px"
                        fontWeight="600"
                        color="#16A34A"
                        _dark={{ color: "#4EDEA3" }}
                        className="tabular-nums"
                      >
                        {sshSessions} {L("sesi", "sess")} · {sshUsersOnline} {L("user", "usr")}
                      </Text>
                    </Flex>
                  </VStack>
                </Box>

                {/* 3. Nginx & SSL Card */}
                <Box
                  {...cardProps}
                  p={4}
                  cursor="pointer"
                  transition="border-color 140ms ease, transform 140ms ease"
                  _hover={{ borderColor: "#5865F2" }}
                  onClick={() => openOnlyPage("domain")}
                >
                  <Flex justify="space-between" align="center" gap={2} mb={2.5}>
                    <HStack spacing={2}>
                      <Box color="#4338CA" _dark={{ color: "#BEC2FF" }}>
                        <MaterialIcon name="verified_user" size={18} />
                      </Box>
                      <Text fontSize="14px" fontWeight="700">
                        Nginx &amp; SSL
                      </Text>
                    </HStack>
                    <Box
                      px={2}
                      py="2px"
                      borderRadius="full"
                      fontSize="10.5px"
                      fontWeight="700"
                      textTransform="uppercase"
                      bg={nginxOnline ? "#DCFCE7" : "#FEE2E2"}
                      color={nginxOnline ? "#15803D" : "#B91C1C"}
                      _dark={{
                        bg: nginxOnline ? "#005236" : "#93000A",
                        color: nginxOnline ? "#6FFBBE" : "#FFDAD6",
                      }}
                    >
                      {nginxOnline ? "Online" : "Offline"}
                    </Box>
                  </Flex>

                  <VStack {...footerBoxProps} align="stretch" spacing={1} px={3} py={2}>
                    <Flex justify="space-between" align="center" gap={2}>
                      <Text fontSize="12px" color="#687086" _dark={{ color: "#8F8FA0" }}>
                        {L("Sertifikat SSL", "SSL Certs")}
                      </Text>
                      <Text fontFamily="mono" fontSize="11.5px" fontWeight="600" className="tabular-nums">
                        {validCerts}/{certList.length} valid
                      </Text>
                    </Flex>
                    <Flex justify="space-between" align="center" gap={2}>
                      <Text fontSize="12px" color="#687086" _dark={{ color: "#8F8FA0" }}>
                        {L("Status Renew", "Renewal")}
                      </Text>
                      <Text
                        fontFamily="mono"
                        fontSize="11.5px"
                        fontWeight="600"
                        color={dueCerts > 0 ? "#D97706" : "#16A34A"}
                        _dark={{ color: dueCerts > 0 ? "#FFB689" : "#4EDEA3" }}
                      >
                        {dueCerts > 0
                          ? `${dueCerts} ${L("perlu renew", "due")}`
                          : L("Semua aman", "All healthy")}
                      </Text>
                    </Flex>
                  </VStack>
                </Box>

                {/* 4. Users & Cooldown Card */}
                <Box
                  {...cardProps}
                  p={4}
                  cursor="pointer"
                  transition="border-color 140ms ease, transform 140ms ease"
                  _hover={{ borderColor: "#5865F2" }}
                  onClick={() => openOnlyPage("users")}
                >
                  <Flex justify="space-between" align="center" gap={2} mb={2.5}>
                    <HStack spacing={2}>
                      <Box color="#D97706" _dark={{ color: "#FFB689" }}>
                        <MaterialIcon name="group" size={18} />
                      </Box>
                      <Text fontSize="14px" fontWeight="700">
                        {L("User & Cooldown", "Users & Cooldown")}
                      </Text>
                    </HStack>
                    <Box
                      px={2}
                      py="2px"
                      borderRadius="full"
                      fontSize="10.5px"
                      fontWeight="700"
                      textTransform="uppercase"
                      bg={totalCooldown > 0 ? "#FFEDD5" : "#DCFCE7"}
                      color={totalCooldown > 0 ? "#C2410C" : "#15803D"}
                      _dark={{
                        bg: totalCooldown > 0 ? "rgba(187,90,0,0.45)" : "#005236",
                        color: totalCooldown > 0 ? "#FFB689" : "#6FFBBE",
                      }}
                    >
                      {totalCooldown > 0
                        ? `${totalCooldown} Cooldown`
                        : L("Aman", "Clear")}
                    </Box>
                  </Flex>

                  <VStack {...footerBoxProps} align="stretch" spacing={1} px={3} py={2}>
                    <Flex justify="space-between" align="center" gap={2}>
                      <Text fontSize="12px" color="#687086" _dark={{ color: "#8F8FA0" }}>
                        {L("User Aktif", "Active Users")}
                      </Text>
                      <Text fontFamily="mono" fontSize="11.5px" fontWeight="600" className="tabular-nums">
                        {activeUsersCount} {L("user", "users")}
                      </Text>
                    </Flex>
                    <Flex justify="space-between" align="center" gap={2}>
                      <Text fontSize="12px" color="#687086" _dark={{ color: "#8F8FA0" }}>
                        Mode
                      </Text>
                      <Text
                        fontFamily="mono"
                        fontSize="11.5px"
                        color="#4A5065"
                        _dark={{ color: "#C6C5D7" }}
                        className="tabular-nums"
                      >
                        Xray {totalXrayUsers} · SSH {totalSshUsers}
                      </Text>
                    </Flex>
                  </VStack>
                </Box>
              </SimpleGrid>

              {/* Compact Active Ports & Endpoints Strip */}
              <Flex
                {...cardProps}
                px={4}
                py={3}
                align="center"
                justify="space-between"
                gap={2.5}
                flexWrap="wrap"
              >
                <Text
                  fontSize="11px"
                  fontWeight="700"
                  letterSpacing="0.05em"
                  textTransform="uppercase"
                  color="#687086"
                  _dark={{ color: "#8F8FA0" }}
                >
                  {L("Port & Jalur Aktif", "Active Ports & Endpoints")}
                </Text>

                <Flex gap={2} flexWrap="wrap">
                  {[
                    { label: "HTTPS :443", ok: nginxOnline },
                    { label: "HTTP :80", ok: nginxOnline },
                    {
                      label: `SSH-WS ${
                        sshListeners.ws ? `:${sshListeners.ws.split(":").pop()}` : ":8880"
                      }`,
                      ok: sshOnline,
                    },
                    {
                      label: `Raw SSH ${
                        sshListeners.raw ? `:${sshListeners.raw.split(":").pop()}` : ":143"
                      }`,
                      ok: sshOnline,
                    },
                    {
                      label: `UDPGW ${sshListeners.udpgw || "7000-7999"}`,
                      ok: sshOnline,
                    },
                    ...xrayInbounds.map((ib) => ({
                      label: `${ib.tag}`,
                      ok: Boolean(ib.reachable),
                    })),
                  ].map((pill) => (
                    <HStack
                      key={pill.label}
                      spacing={1.5}
                      px={2.5}
                      py={1}
                      borderRadius="6px"
                      fontFamily="mono"
                      fontSize="11.5px"
                      fontWeight="600"
                      bg="#F7F8FC"
                      border="1px solid #E2E6F0"
                      _dark={{ bg: "#171B26", borderColor: "#32384A" }}
                    >
                      <Box
                        w="6px"
                        h="6px"
                        borderRadius="full"
                        bg={pill.ok ? "#4EDEA3" : "#EF4444"}
                      />
                      <Text as="span">{pill.label}</Text>
                    </HStack>
                  ))}
                </Flex>
              </Flex>
            </VStack>
          </VStack>
        ) : null}
      </PagePanelBody>
    </PagePanel>
  );
};
