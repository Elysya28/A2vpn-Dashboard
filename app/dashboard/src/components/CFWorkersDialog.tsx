import { PagePanel, PagePanelBody } from "./PagePanel";
import {
  Badge,
  Box,
  Button,
  Collapse,
  Flex,
  FormControl,
  FormLabel,
  HStack,
  IconButton,
  Input,
  InputGroup,
  InputRightElement,
  Modal,
  ModalBody,
  ModalCloseButton,
  ModalContent,
  ModalFooter,
  ModalHeader,
  ModalOverlay,
  SimpleGrid,
  Spinner,
  Text,
  Tooltip,
  VStack,
  useColorMode,
  useDisclosure,
  useToast,
} from "@chakra-ui/react";
import { useDashboard } from "contexts/DashboardContext";
import { FC, useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { fetch } from "service/http";
import { MaterialIcon } from "./MaterialIcon";

type WorkerScriptUsage = {
  script_name: string;
  requests: number;
  subrequests: number;
  errors: number;
};

type CFAccountUsage = {
  id: number;
  label: string;
  account_id: string;
  account_name: string;
  token_mask: string;
  daily_limit: number;
  is_active: boolean;
  status: "ok" | "error" | "paused";
  error: string | null;
  requests_today: number;
  subrequests_today: number;
  errors_today: number;
  remaining: number;
  percent: number;
  scripts: WorkerScriptUsage[];
};

type CFUsageResponse = {
  cached: boolean;
  fetched_at: string;
  since_utc: string;
  reset_at_utc: string;
  cache_ttl_seconds: number;
  summary: {
    total_accounts: number;
    active_accounts: number;
    error_accounts: number;
    total_requests: number;
    total_limit: number;
    total_remaining: number;
    percent: number;
  };
  accounts: CFAccountUsage[];
};

const fmtNum = (n: number): string =>
  new Intl.NumberFormat("en-US").format(Math.max(0, Math.round(n || 0)));

const getResetCountdown = (): string => {
  const now = new Date();
  const nextReset = Date.UTC(
    now.getUTCFullYear(),
    now.getUTCMonth(),
    now.getUTCDate() + 1,
    0,
    0,
    0
  );
  const diffSec = Math.max(0, Math.floor((nextReset - now.getTime()) / 1000));
  const h = Math.floor(diffSec / 3600);
  const m = Math.floor((diffSec % 3600) / 60);
  const s = diffSec % 60;
  const pad = (v: number) => String(v).padStart(2, "0");
  return `${pad(h)}:${pad(m)}:${pad(s)}`;
};

const getBarColor = (pct: number): string => {
  if (pct >= 90) return "#EF4444";
  if (pct >= 70) return "#F59E0B";
  return "#22C55E";
};

const getStatusBadge = (acc: CFAccountUsage, isEn: boolean) => {
  if (acc.status === "error") {
    return { label: "Error", bg: "rgba(239,68,68,0.16)", color: "#F87171" };
  }
  if (acc.status === "paused") {
    return { label: isEn ? "Paused" : "Dijeda", bg: "rgba(148,163,184,0.16)", color: "#94A3B8" };
  }
  if (acc.percent >= 100) {
    return { label: isEn ? "Limit Reached" : "Limit Habis", bg: "rgba(239,68,68,0.18)", color: "#F87171" };
  }
  if (acc.percent >= 90) {
    return { label: isEn ? "Critical" : "Kritis", bg: "rgba(239,68,68,0.16)", color: "#F87171" };
  }
  if (acc.percent >= 70) {
    return { label: isEn ? "Warning" : "Waspada", bg: "rgba(245,158,11,0.16)", color: "#FBBF24" };
  }
  return { label: isEn ? "Healthy" : "Aman", bg: "rgba(34,197,94,0.16)", color: "#22C55E" };
};

export const CFWorkersDialog: FC = () => {
  const { isShowingCFWorkers } = useDashboard();
  const { colorMode } = useColorMode();
  const { i18n } = useTranslation();
  const isEn = (i18n.language || "en").startsWith("en");
  const isDark = colorMode === "dark";
  const toast = useToast();

  const [data, setData] = useState<CFUsageResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [autoRefresh, setAutoRefresh] = useState(true);
  const [countdown, setCountdown] = useState<string>(getResetCountdown);
  const [expandedIds, setExpandedIds] = useState<Record<number, boolean>>({});
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null);
  const [deletingId, setDeletingId] = useState<number | null>(null);

  const { isOpen, onOpen, onClose } = useDisclosure();
  const [label, setLabel] = useState("");
  const [apiToken, setApiToken] = useState("");
  const [dailyLimit, setDailyLimit] = useState("100000");
  const [showToken, setShowToken] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const cardBg = isDark ? "#171B26" : "#FFFFFF";
  const cardBorder = isDark ? "#282E40" : "#E2E8F0";
  const subBg = isDark ? "#111520" : "#F8FAFC";
  const textPrimary = isDark ? "#F1F5F9" : "#0F172A";
  const textMuted = isDark ? "#94A3B8" : "#64748B";

  const loadUsage = useCallback(
    async (force = false, silent = false) => {
      if (!silent) {
        if (force) setRefreshing(true);
        else setLoading(true);
      }
      try {
        const res = (await fetch(
          `/cf-monitor/usage${force ? "?force=1" : ""}`
        )) as CFUsageResponse;
        setData(res);
      } catch (err: any) {
        if (!silent) {
          toast({
            title: isEn
              ? "Failed to load CF Workers data"
              : "Gagal memuat data CF Workers",
            description:
              err?.data?.detail ||
              err?.message ||
              (isEn ? "An error occurred" : "Terjadi kesalahan"),
            status: "error",
            duration: 4000,
            isClosable: true,
          });
        }
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [toast, isEn]
  );

  useEffect(() => {
    if (!isShowingCFWorkers) return;
    loadUsage(false, false);
  }, [isShowingCFWorkers, loadUsage]);

  useEffect(() => {
    if (!isShowingCFWorkers) return;
    const id = window.setInterval(() => {
      setCountdown(getResetCountdown());
    }, 1000);
    return () => window.clearInterval(id);
  }, [isShowingCFWorkers]);

  useEffect(() => {
    if (!isShowingCFWorkers || !autoRefresh) return;
    const id = window.setInterval(() => {
      if (document.visibilityState === "visible") {
        loadUsage(false, true);
      }
    }, 60000);
    return () => window.clearInterval(id);
  }, [isShowingCFWorkers, autoRefresh, loadUsage]);

  const handleAddAccount = async () => {
    const cleanLabel = label.trim();
    const cleanToken = apiToken.trim();
    const parsedLimit = Math.max(1000, parseInt(dailyLimit, 10) || 100000);

    if (!cleanLabel || !cleanToken) {
      toast({
        title: isEn ? "Incomplete fields" : "Lengkapi data",
        description: isEn
          ? "Account label and Cloudflare API Token are required."
          : "Label dan API Token Cloudflare wajib diisi.",
        status: "warning",
        duration: 3000,
        isClosable: true,
      });
      return;
    }

    setSubmitting(true);
    try {
      await fetch("/cf-monitor/accounts", {
        method: "POST",
        body: {
          label: cleanLabel,
          api_token: cleanToken,
          daily_limit: parsedLimit,
        },
      });
      toast({
        title: isEn
          ? "Cloudflare account added"
          : "Akun Cloudflare ditambahkan",
        description: isEn
          ? `${cleanLabel} verified and saved.`
          : `${cleanLabel} berhasil diverifikasi & disimpan.`,
        status: "success",
        duration: 3500,
        isClosable: true,
      });
      setLabel("");
      setApiToken("");
      setDailyLimit("100000");
      setShowToken(false);
      onClose();
      loadUsage(true, false);
    } catch (err: any) {
      toast({
        title: isEn ? "Failed to add account" : "Gagal menambahkan akun",
        description:
          err?.data?.detail ||
          err?.message ||
          (isEn
            ? "Check API Token and its permissions."
            : "Periksa API Token dan izinnya."),
        status: "error",
        duration: 5000,
        isClosable: true,
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleDeleteAccount = async (id: number) => {
    setDeletingId(id);
    try {
      await fetch(`/cf-monitor/accounts/${id}`, { method: "DELETE" });
      toast({
        title: isEn ? "Account removed" : "Akun dihapus",
        status: "info",
        duration: 2500,
        isClosable: true,
      });
      setConfirmDeleteId(null);
      loadUsage(true, false);
    } catch (err: any) {
      toast({
        title: isEn ? "Failed to remove account" : "Gagal menghapus akun",
        description:
          err?.data?.detail ||
          err?.message ||
          (isEn ? "An error occurred" : "Terjadi kesalahan"),
        status: "error",
        duration: 4000,
        isClosable: true,
      });
    } finally {
      setDeletingId(null);
    }
  };

  const toggleExpand = (id: number) => {
    setExpandedIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const summary = data?.summary;
  const accounts = data?.accounts || [];

  return (
    <PagePanel isOpen={isShowingCFWorkers}>
      <PagePanelBody>
        <VStack align="stretch" spacing={4} w="full">
          {/* Header Bar */}
          <Flex
            direction={{ base: "column", md: "row" }}
            justify="space-between"
            align={{ base: "stretch", md: "center" }}
            gap={3}
          >
            <HStack spacing={3}>
              <Flex
                w="38px"
                h="38px"
                borderRadius="10px"
                bg="rgba(249, 115, 22, 0.14)"
                color="#F97316"
                align="center"
                justify="center"
                flexShrink={0}
              >
                <MaterialIcon name="cloud_queue" size={22} />
              </Flex>
              <Box>
                <HStack spacing={2} flexWrap="wrap">
                  <Text fontSize="18px" fontWeight="700" color={textPrimary}>
                    CF Workers
                  </Text>
                  <Badge
                    px={2}
                    py={0.5}
                    borderRadius="full"
                    fontSize="11px"
                    textTransform="none"
                    bg={
                      autoRefresh
                        ? "rgba(34, 197, 94, 0.14)"
                        : "rgba(148, 163, 184, 0.16)"
                    }
                    color={autoRefresh ? "#22C55E" : textMuted}
                  >
                    {autoRefresh ? "Auto • 60s" : "Manual"}
                  </Badge>
                </HStack>
                <Text fontSize="12px" color={textMuted}>
                  {isEn ? "Daily quota resets in " : "Reset kuota harian dalam "}
                  <Text
                    as="span"
                    fontWeight="700"
                    color={textPrimary}
                    className="tabular-nums"
                  >
                    {countdown}
                  </Text>{" "}
                  (07:00 WIB / 00:00 UTC)
                </Text>
              </Box>
            </HStack>

            <Flex gap={2} flexWrap="wrap" align="center">
              <Button
                size="sm"
                h="34px"
                variant="outline"
                borderColor={cardBorder}
                bg={cardBg}
                color={textPrimary}
                fontSize="12px"
                leftIcon={
                  <MaterialIcon
                    name={autoRefresh ? "pause_circle" : "play_circle"}
                    size={16}
                  />
                }
                onClick={() => setAutoRefresh((v) => !v)}
              >
                {autoRefresh
                  ? isEn
                    ? "Pause Auto"
                    : "Jeda Auto"
                  : "Auto 60s"}
              </Button>
              <Button
                size="sm"
                h="34px"
                variant="outline"
                borderColor={cardBorder}
                bg={cardBg}
                color={textPrimary}
                fontSize="12px"
                isLoading={refreshing}
                leftIcon={<MaterialIcon name="refresh" size={16} />}
                onClick={() => loadUsage(true, false)}
              >
                Refresh
              </Button>
              <Button
                size="sm"
                h="34px"
                bg="#5865F2"
                color="#FFFFFF"
                _hover={{ bg: "#4752C4" }}
                fontSize="12px"
                leftIcon={<MaterialIcon name="add" size={16} />}
                onClick={onOpen}
              >
                {isEn ? "Add Account" : "Tambah Akun"}
              </Button>
            </Flex>
          </Flex>

          {/* Loading state */}
          {loading && !data && (
            <Flex
              py={14}
              justify="center"
              align="center"
              bg={cardBg}
              borderRadius="14px"
              border="1px solid"
              borderColor={cardBorder}
            >
              <HStack spacing={3}>
                <Spinner size="sm" color="#5865F2" />
                <Text fontSize="13px" color={textMuted}>
                  {isEn
                    ? "Loading Cloudflare Workers usage..."
                    : "Mengambil data Cloudflare Workers..."}
                </Text>
              </HStack>
            </Flex>
          )}

          {/* Combined Summary Card */}
          {summary && summary.total_accounts > 0 && (
            <Box
              p={{ base: 4, md: 5 }}
              bg={cardBg}
              borderRadius="14px"
              border="1px solid"
              borderColor={cardBorder}
            >
              <SimpleGrid columns={{ base: 2, md: 4 }} spacing={4} mb={4}>
                <Box>
                  <Text
                    fontSize="11px"
                    fontWeight="600"
                    color={textMuted}
                    textTransform="uppercase"
                  >
                    {isEn ? "Total Requests Today" : "Total Request Hari Ini"}
                  </Text>
                  <Text
                    fontSize="20px"
                    fontWeight="700"
                    color={textPrimary}
                    className="tabular-nums"
                  >
                    {fmtNum(summary.total_requests)}
                  </Text>
                  <Text
                    fontSize="11px"
                    color={textMuted}
                    className="tabular-nums"
                  >
                    {isEn ? "of" : "dari"} {fmtNum(summary.total_limit)} (
                    {summary.percent.toFixed(1)}%)
                  </Text>
                </Box>
                <Box>
                  <Text
                    fontSize="11px"
                    fontWeight="600"
                    color={textMuted}
                    textTransform="uppercase"
                  >
                    {isEn ? "Combined Remaining" : "Sisa Kuota Gabungan"}
                  </Text>
                  <Text
                    fontSize="20px"
                    fontWeight="700"
                    color="#22C55E"
                    className="tabular-nums"
                  >
                    {fmtNum(summary.total_remaining)}
                  </Text>
                  <Text fontSize="11px" color={textMuted}>
                    {isEn ? "requests remaining" : "requests tersisa"}
                  </Text>
                </Box>
                <Box>
                  <Text
                    fontSize="11px"
                    fontWeight="600"
                    color={textMuted}
                    textTransform="uppercase"
                  >
                    {isEn ? "Monitored Accounts" : "Akun Terpantau"}
                  </Text>
                  <Text
                    fontSize="20px"
                    fontWeight="700"
                    color={textPrimary}
                    className="tabular-nums"
                  >
                    {summary.active_accounts}{" "}
                    <Text
                      as="span"
                      fontSize="13px"
                      fontWeight="500"
                      color={textMuted}
                    >
                      / {summary.total_accounts}
                    </Text>
                  </Text>
                  <Text
                    fontSize="11px"
                    color={summary.error_accounts > 0 ? "#F87171" : textMuted}
                  >
                    {summary.error_accounts > 0
                      ? isEn
                        ? `${summary.error_accounts} account error(s)`
                        : `${summary.error_accounts} akun error`
                      : isEn
                        ? "All tokens healthy"
                        : "Semua token sehat"}
                  </Text>
                </Box>
                <Box>
                  <Text
                    fontSize="11px"
                    fontWeight="600"
                    color={textMuted}
                    textTransform="uppercase"
                  >
                    {isEn ? "Data Source" : "Sumber Data"}
                  </Text>
                  <Text
                    fontSize="14px"
                    fontWeight="600"
                    color={textPrimary}
                    mt={1}
                  >
                    {data?.cached ? "Cache (60s)" : "Live GraphQL"}
                  </Text>
                  <Text fontSize="11px" color={textMuted}>
                    {isEn ? "CF natural delay ~1–3m" : "Delay alami CF ~1–3 mnt"}
                  </Text>
                </Box>
              </SimpleGrid>

              <Box
                w="full"
                h="8px"
                borderRadius="full"
                bg={isDark ? "#262C3D" : "#E2E8F0"}
                overflow="hidden"
              >
                <Box
                  h="full"
                  w={`${Math.min(100, summary.percent)}%`}
                  bg={getBarColor(summary.percent)}
                  borderRadius="full"
                  transition="width 300ms ease"
                />
              </Box>
            </Box>
          )}

          {/* Empty State */}
          {!loading && accounts.length === 0 && (
            <Flex
              direction="column"
              align="center"
              justify="center"
              textAlign="center"
              py={12}
              px={5}
              bg={cardBg}
              borderRadius="14px"
              border="1px dashed"
              borderColor={cardBorder}
              gap={3}
            >
              <Flex
                w="52px"
                h="52px"
                borderRadius="14px"
                bg="rgba(249, 115, 22, 0.12)"
                color="#F97316"
                align="center"
                justify="center"
              >
                <MaterialIcon name="cloud_queue" size={28} />
              </Flex>
              <Text fontSize="16px" fontWeight="700" color={textPrimary}>
                {isEn
                  ? "No Cloudflare Workers accounts yet"
                  : "Belum ada akun Cloudflare Workers"}
              </Text>
              <Text fontSize="13px" color={textMuted} maxW="460px">
                {isEn
                  ? "Add read-only Cloudflare API Tokens to monitor the 100,000 requests/day Free Tier quota across multiple accounts in one place."
                  : "Tambahkan API Token read-only Cloudflare untuk memantau kuota harian 100.000 requests/hari dari banyak akun sekaligus di satu halaman."}
              </Text>
              <Button
                mt={1}
                size="sm"
                h="36px"
                px={4}
                bg="#5865F2"
                color="#FFFFFF"
                _hover={{ bg: "#4752C4" }}
                leftIcon={<MaterialIcon name="add" size={17} />}
                onClick={onOpen}
              >
                {isEn ? "Add Cloudflare Account" : "Tambah Akun Cloudflare"}
              </Button>
            </Flex>
          )}

          {/* Account Cards Grid */}
          {accounts.length > 0 && (
            <SimpleGrid columns={{ base: 1, md: 2, xl: 3 }} spacing={4}>
              {accounts.map((acc) => {
                const badge = getStatusBadge(acc, isEn);
                const barColor = getBarColor(acc.percent);
                const isExpanded = !!expandedIds[acc.id];
                const isConfirming = confirmDeleteId === acc.id;

                return (
                  <Box
                    key={acc.id}
                    p={4}
                    bg={cardBg}
                    borderRadius="14px"
                    border="1px solid"
                    borderColor={
                      acc.status === "error"
                        ? "rgba(239, 68, 68, 0.45)"
                        : cardBorder
                    }
                    display="flex"
                    flexDirection="column"
                    justifyContent="space-between"
                    gap={3}
                  >
                    <VStack align="stretch" spacing={3}>
                      {/* Card Header */}
                      <Flex justify="space-between" align="flex-start" gap={2}>
                        <Box minW={0}>
                          <Text
                            fontSize="15px"
                            fontWeight="700"
                            color={textPrimary}
                            isTruncated
                          >
                            {acc.label}
                          </Text>
                          <Text fontSize="11px" color={textMuted} isTruncated>
                            {acc.account_name
                              ? `${acc.account_name} • `
                              : ""}
                            {acc.token_mask}
                          </Text>
                        </Box>
                        <Badge
                          px={2}
                          py={0.5}
                          borderRadius="full"
                          fontSize="11px"
                          textTransform="none"
                          bg={badge.bg}
                          color={badge.color}
                          flexShrink={0}
                        >
                          {badge.label}
                        </Badge>
                      </Flex>

                      {/* Error box or Usage metrics */}
                      {acc.status === "error" ? (
                        <Box
                          p={3}
                          borderRadius="10px"
                          bg="rgba(239, 68, 68, 0.10)"
                          border="1px solid rgba(239, 68, 68, 0.25)"
                        >
                          <Text fontSize="12px" color="#F87171">
                            {acc.error ||
                              (isEn
                                ? "Failed to fetch data from Cloudflare."
                                : "Gagal mengambil data dari Cloudflare.")}
                          </Text>
                        </Box>
                      ) : (
                        <>
                          <Box>
                            <Flex
                              justify="space-between"
                              align="baseline"
                              mb={1.5}
                              gap={2}
                              flexWrap="wrap"
                            >
                              <Text
                                fontSize="20px"
                                fontWeight="700"
                                color={textPrimary}
                                className="tabular-nums"
                              >
                                {fmtNum(acc.requests_today)}{" "}
                                <Text
                                  as="span"
                                  fontSize="12px"
                                  fontWeight="500"
                                  color={textMuted}
                                >
                                  / {fmtNum(acc.daily_limit)}
                                </Text>
                              </Text>
                              <Text
                                fontSize="13px"
                                fontWeight="700"
                                color={barColor}
                                className="tabular-nums"
                              >
                                {acc.percent.toFixed(1)}%
                              </Text>
                            </Flex>

                            <Box
                              w="full"
                              h="8px"
                              borderRadius="full"
                              bg={isDark ? "#262C3D" : "#E2E8F0"}
                              overflow="hidden"
                            >
                              <Box
                                h="full"
                                w={`${Math.min(100, acc.percent)}%`}
                                bg={barColor}
                                borderRadius="full"
                                transition="width 300ms ease"
                              />
                            </Box>

                            <Flex
                              justify="space-between"
                              mt={2}
                              fontSize="11px"
                              color={textMuted}
                              className="tabular-nums"
                            >
                              <span>
                                {isEn ? "Remaining" : "Sisa"}:{" "}
                                {fmtNum(acc.remaining)}
                              </span>
                              <span>
                                Subreq: {fmtNum(acc.subrequests_today)} • Err:{" "}
                                {fmtNum(acc.errors_today)}
                              </span>
                            </Flex>
                          </Box>

                          {/* Per-script expandable details */}
                          {acc.scripts.length > 0 && (
                            <Box>
                              <Button
                                size="xs"
                                variant="ghost"
                                px={1.5}
                                color={textMuted}
                                _hover={{ color: textPrimary }}
                                rightIcon={
                                  <MaterialIcon
                                    name={
                                      isExpanded ? "expand_less" : "expand_more"
                                    }
                                    size={15}
                                  />
                                }
                                onClick={() => toggleExpand(acc.id)}
                              >
                                {isEn
                                  ? `Worker Scripts (${acc.scripts.length})`
                                  : `Detail Worker (${acc.scripts.length})`}
                              </Button>
                              <Collapse in={isExpanded} animateOpacity>
                                <VStack
                                  align="stretch"
                                  spacing={1.5}
                                  mt={2}
                                  p={2.5}
                                  borderRadius="10px"
                                  bg={subBg}
                                  border="1px solid"
                                  borderColor={cardBorder}
                                >
                                  {acc.scripts.map((sc) => (
                                    <Flex
                                      key={sc.script_name}
                                      justify="space-between"
                                      align="center"
                                      fontSize="12px"
                                      gap={2}
                                    >
                                      <Text
                                        color={textPrimary}
                                        fontWeight="500"
                                        isTruncated
                                      >
                                        {sc.script_name}
                                      </Text>
                                      <Text
                                        color={textMuted}
                                        className="tabular-nums"
                                        flexShrink={0}
                                      >
                                        {fmtNum(sc.requests)} req
                                      </Text>
                                    </Flex>
                                  ))}
                                </VStack>
                              </Collapse>
                            </Box>
                          )}
                        </>
                      )}
                    </VStack>

                    {/* Card Footer */}
                    <Flex
                      pt={2.5}
                      borderTop="1px solid"
                      borderColor={cardBorder}
                      justify="space-between"
                      align="center"
                      gap={2}
                    >
                      <Tooltip label={`Account ID: ${acc.account_id}`}>
                        <Text
                          fontSize="11px"
                          color={textMuted}
                          fontFamily="mono"
                          isTruncated
                        >
                          ID: {acc.account_id.slice(0, 12)}…
                        </Text>
                      </Tooltip>

                      {isConfirming ? (
                        <HStack spacing={1.5}>
                          <Button
                            size="xs"
                            colorScheme="red"
                            isLoading={deletingId === acc.id}
                            onClick={() => handleDeleteAccount(acc.id)}
                          >
                            {isEn ? "Confirm" : "Yakin Hapus"}
                          </Button>
                          <Button
                            size="xs"
                            variant="ghost"
                            onClick={() => setConfirmDeleteId(null)}
                          >
                            {isEn ? "Cancel" : "Batal"}
                          </Button>
                        </HStack>
                      ) : (
                        <IconButton
                          aria-label={isEn ? "Delete account" : "Hapus akun"}
                          size="xs"
                          variant="ghost"
                          color={textMuted}
                          _hover={{
                            color: "#F87171",
                            bg: "rgba(239,68,68,0.12)",
                          }}
                          icon={<MaterialIcon name="delete_outline" size={16} />}
                          onClick={() => setConfirmDeleteId(acc.id)}
                        />
                      )}
                    </Flex>
                  </Box>
                );
              })}
            </SimpleGrid>
          )}
        </VStack>

        {/* Add Account Modal */}
        <Modal isOpen={isOpen} onClose={onClose} isCentered size="md">
          <ModalOverlay bg="blackAlpha.600" backdropFilter="blur(4px)" />
          <ModalContent
            bg={cardBg}
            border="1px solid"
            borderColor={cardBorder}
            borderRadius="14px"
            mx={3}
          >
            <ModalHeader fontSize="16px" color={textPrimary} pb={2}>
              {isEn
                ? "Add Cloudflare Workers Account"
                : "Tambah Akun Cloudflare Workers"}
            </ModalHeader>
            <ModalCloseButton />
            <ModalBody>
              <VStack spacing={3.5} align="stretch">
                <Box
                  p={3}
                  borderRadius="10px"
                  bg={subBg}
                  border="1px solid"
                  borderColor={cardBorder}
                  fontSize="12px"
                  color={textMuted}
                >
                  <Text fontWeight="600" color={textPrimary} mb={1}>
                    {isEn
                      ? "Required API Token Permissions (Read-Only):"
                      : "Izin Minimal API Token (Read-Only):"}
                  </Text>
                  <Text>• Account → Account Analytics → Read</Text>
                  <Text>• Account → Account Settings → Read</Text>
                </Box>

                <FormControl isRequired>
                  <FormLabel fontSize="12px" color={textMuted} mb={1}>
                    {isEn ? "Account Label" : "Label Akun"}
                  </FormLabel>
                  <Input
                    size="sm"
                    h="38px"
                    borderRadius="8px"
                    placeholder={
                      isEn
                        ? "e.g. VPN Account 1 - domain.com"
                        : "Contoh: Akun VPN 1 - loh.my.id"
                    }
                    value={label}
                    onChange={(e) => setLabel(e.target.value)}
                    bg={subBg}
                    borderColor={cardBorder}
                  />
                </FormControl>

                <FormControl isRequired>
                  <FormLabel fontSize="12px" color={textMuted} mb={1}>
                    Cloudflare API Token
                  </FormLabel>
                  <InputGroup size="sm">
                    <Input
                      h="38px"
                      borderRadius="8px"
                      type={showToken ? "text" : "password"}
                      placeholder={
                        isEn
                          ? "Paste Cloudflare API Token..."
                          : "Tempel API Token Cloudflare..."
                      }
                      value={apiToken}
                      onChange={(e) => setApiToken(e.target.value)}
                      bg={subBg}
                      borderColor={cardBorder}
                    />
                    <InputRightElement h="38px">
                      <IconButton
                        aria-label="Toggle token visibility"
                        size="xs"
                        variant="ghost"
                        icon={
                          <MaterialIcon
                            name={showToken ? "visibility_off" : "visibility"}
                            size={16}
                          />
                        }
                        onClick={() => setShowToken((v) => !v)}
                      />
                    </InputRightElement>
                  </InputGroup>
                </FormControl>

                <FormControl>
                  <FormLabel fontSize="12px" color={textMuted} mb={1}>
                    {isEn
                      ? "Daily Limit (Free Tier default: 100000)"
                      : "Limit Harian (default Free Tier: 100000)"}
                  </FormLabel>
                  <Input
                    size="sm"
                    h="38px"
                    borderRadius="8px"
                    type="number"
                    min={1000}
                    value={dailyLimit}
                    onChange={(e) => setDailyLimit(e.target.value)}
                    bg={subBg}
                    borderColor={cardBorder}
                  />
                </FormControl>
              </VStack>
            </ModalBody>
            <ModalFooter gap={2}>
              <Button size="sm" variant="ghost" onClick={onClose}>
                {isEn ? "Cancel" : "Batal"}
              </Button>
              <Button
                size="sm"
                bg="#5865F2"
                color="#FFFFFF"
                _hover={{ bg: "#4752C4" }}
                isLoading={submitting}
                loadingText={isEn ? "Verifying..." : "Memverifikasi..."}
                onClick={handleAddAccount}
              >
                {isEn ? "Save & Verify" : "Simpan & Verifikasi"}
              </Button>
            </ModalFooter>
          </ModalContent>
        </Modal>
      </PagePanelBody>
    </PagePanel>
  );
};
