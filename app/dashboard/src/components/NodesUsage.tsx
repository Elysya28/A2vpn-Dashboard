import { PagePanel, PagePanelBody } from "./PagePanel";
import {
  Box,
  Button,
  CircularProgress,
  Flex,
  Grid,
  HStack,
  SimpleGrid,
  Spinner,
  Text,
  VStack,
  useColorMode,
  useToast,
} from "@chakra-ui/react";
import { ApexOptions } from "apexcharts";
import { FilterUsageType, useDashboard } from "contexts/DashboardContext";
import { useNodes } from "contexts/NodesContext";
import dayjs from "dayjs";
import { FC, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import ReactApexChart from "react-apexcharts";
import { useTranslation } from "react-i18next";
import { fetch } from "service/http";
import { formatBytes } from "utils/formatByte";
import { MaterialIcon } from "./MaterialIcon";
import { UsageFilter } from "./UsageFilter";

type NodeUsageRow = {
  node_id?: number;
  node_name: string;
  uplink: number;
  downlink: number;
  total: number;
};

type TimeseriesPoint = {
  timestamp: string;
  uplink: number;
  downlink: number;
  total: number;
};

type TimeseriesResponse = {
  granularity: "hour" | "day";
  points: TimeseriesPoint[];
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

export type NodesUsageProps = {};

export const NodesUsage: FC<NodesUsageProps> = () => {
  const { isShowingNodesUsage } = useDashboard();
  const { fetchNodesUsage } = useNodes();
  const { i18n } = useTranslation();
  const isEn = (i18n.language || "id").toLowerCase().startsWith("en");
  const L = (idText: string, enText: string) => (isEn ? enText : idText);
  const toast = useToast();
  const [loading, setLoading] = useState(false);
  const [resetting, setResetting] = useState(false);
  const { colorMode } = useColorMode();
  const isDark = colorMode === "dark";

  const [rows, setRows] = useState<NodeUsageRow[]>([]);
  const [timeseries, setTimeseries] = useState<TimeseriesResponse>({
    granularity: "day",
    points: [],
  });
  const [usageFilter, setUsageFilter] = useState("1m");
  const lastQueryRef = useRef<FilterUsageType>({
    start: dayjs().utc().subtract(30, "day").format("YYYY-MM-DDTHH:00:00"),
  });

  const fetchUsageWithFilter = useCallback(
    (query: FilterUsageType) => {
      lastQueryRef.current = query;
      setLoading(true);
      Promise.all([
        fetchNodesUsage(query),
        fetch<TimeseriesResponse>("/nodes/usage/timeseries", { query }).catch(
          () => ({ granularity: "day" as const, points: [] })
        ),
      ])
        .then(([data, ts]: [any, TimeseriesResponse]) => {
          const list: NodeUsageRow[] = [];
          if (data && data.usages) {
            for (const key in data.usages) {
              const entry = data.usages[key];
              const uplink = Number(entry.uplink || 0);
              const downlink = Number(entry.downlink || 0);
              const total = uplink + downlink;
              list.push({
                node_id: entry.node_id,
                node_name: entry.node_name || `Node ${key}`,
                uplink,
                downlink,
                total,
              });
            }
          }
          list.sort((a, b) => b.total - a.total);
          setRows(list);
          setTimeseries(ts || { granularity: "day", points: [] });
        })
        .finally(() => {
          setLoading(false);
        });
    },
    [fetchNodesUsage]
  );

  useEffect(() => {
    if (isShowingNodesUsage) {
      fetchUsageWithFilter(lastQueryRef.current);
    }
  }, [isShowingNodesUsage, fetchUsageWithFilter]);

  const handleResetUsage = async () => {
    if (
      !window.confirm(
        "Reset seluruh grafik & statistik Nodes Usage (serta total traffic sistem)?\nKuota pemakaian masing-masing user tidak akan diubah."
      )
    ) {
      return;
    }
    setResetting(true);
    try {
      await fetch("/nodes/usage/reset", { method: "POST" });
      toast({
        title: "Nodes Usage berhasil direset",
        status: "success",
        duration: 3000,
        isClosable: true,
        position: "top",
      });
      fetchUsageWithFilter(lastQueryRef.current);
    } catch (err: any) {
      toast({
        title: "Gagal mereset Nodes Usage",
        description: err?.response?._data?.detail || err?.data?.detail || "Coba lagi nanti.",
        status: "error",
        duration: 5000,
        isClosable: true,
        position: "top",
      });
    } finally {
      setResetting(false);
    }
  };

  const totalTraffic = rows.reduce((sum, r) => sum + r.total, 0);
  const totalUplink = rows.reduce((sum, r) => sum + r.uplink, 0);
  const totalDownlink = rows.reduce((sum, r) => sum + r.downlink, 0);

  const chartCategories = useMemo(
    () =>
      timeseries.points.map((p) =>
        formatBucketLabel(p.timestamp, timeseries.granularity)
      ),
    [timeseries]
  );

  const chartSeries = useMemo(
    () => [
      {
        name: "Download",
        data: timeseries.points.map((p) => p.downlink),
      },
      {
        name: "Upload",
        data: timeseries.points.map((p) => p.uplink),
      },
    ],
    [timeseries]
  );

  const chartOptions: ApexOptions = useMemo(
    () => ({
      chart: {
        type: "area",
        toolbar: { show: false },
        zoom: { enabled: false },
        background: "transparent",
        fontFamily: "inherit",
      },
      theme: {
        mode: isDark ? "dark" : "light",
      },
      colors: ["#5865F2", "#10B981"],
      stroke: {
        curve: "straight",
        width: 2.5,
      },
      fill: {
        type: "gradient",
        gradient: {
          shadeIntensity: 1,
          opacityFrom: isDark ? 0.32 : 0.24,
          opacityTo: 0.02,
          stops: [0, 95, 100],
        },
      },
      dataLabels: {
        enabled: false,
      },
      markers: {
        size: timeseries.points.length <= 15 ? 4 : 0,
        strokeWidth: 2,
        hover: { size: 6 },
      },
      grid: {
        borderColor: isDark ? "#282D3D" : "#E2E6F0",
        strokeDashArray: 4,
        padding: { left: 8, right: 12 },
      },
      xaxis: {
        type: "category",
        categories: chartCategories,
        axisBorder: { show: false },
        axisTicks: { show: false },
        labels: {
          style: {
            colors: isDark ? "#8E95A9" : "#687086",
            fontSize: "11px",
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
            fontSize: "11px",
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
      legend: {
        position: "top",
        horizontalAlign: "right",
        fontSize: "12px",
        labels: {
          colors: isDark ? "#C6C5D7" : "#4A5065",
        },
      },
    }),
    [chartCategories, isDark, timeseries.points.length]
  );

  return (
    <PagePanel isOpen={isShowingNodesUsage}>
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
            <MaterialIcon name="show_chart" size={20} />
          </Flex>
          <Text fontFamily="heading" fontSize="18px" fontWeight="600">
            Nodes Usage
          </Text>
          <Box
            px={2.5}
            py="2px"
            borderRadius="full"
            fontSize="11px"
            fontWeight="700"
            bg="#EEF1FF"
            color="#4338CA"
            _dark={{ bg: "#2B3052", color: "#AEB4F4" }}
          >
            {rows.length} server
          </Box>
        </HStack>

        <HStack spacing={2.5}>
          <Button
            h="36px"
            px={3.5}
            fontSize="13px"
            fontWeight="600"
            borderRadius="8px"
            bg="#FEE2E2"
            border="1px solid #FCA5A5"
            color="#B91C1C"
            transition="all 120ms ease-out"
            _hover={{ bg: "#FECACA" }}
            _dark={{
              bg: "rgba(147, 0, 10, 0.28)",
              borderColor: "rgba(255, 218, 214, 0.25)",
              color: "#FFDAD6",
              _hover: { bg: "rgba(147, 0, 10, 0.45)" },
            }}
            leftIcon={<MaterialIcon name="restart_alt" size={16} />}
            isLoading={resetting}
            isDisabled={loading}
            onClick={handleResetUsage}
          >
            Reset
          </Button>
          <Button
            {...refreshBtnProps}
            leftIcon={<MaterialIcon name="refresh" size={16} />}
            isLoading={loading}
            isDisabled={resetting}
            onClick={() => fetchUsageWithFilter(lastQueryRef.current)}
          >
            Refresh
          </Button>
        </HStack>
      </Flex>

      <PagePanelBody px={{ base: 3.5, md: 6 }} py={{ base: 4, md: 5 }}>
        <VStack align="stretch" spacing={4}>
          {/* 3 Compact Stat Cards */}
          <SimpleGrid columns={{ base: 1, md: 3 }} spacing={3}>
            <Flex {...cardProps} px={4} py={3.5} align="center" gap={3.5}>
              <Flex
                w="38px"
                h="38px"
                borderRadius="10px"
                align="center"
                justify="center"
                flexShrink={0}
                bg="#EEF1FF"
                color="#4338CA"
                _dark={{ bg: "#3F447D", color: "#AEB4F4" }}
              >
                <MaterialIcon name="data_usage" size={20} />
              </Flex>
              <Box minW={0}>
                <Text
                  fontSize="11px"
                  fontWeight="700"
                  letterSpacing="0.04em"
                  textTransform="uppercase"
                  color="#687086"
                  _dark={{ color: "#8E95A9" }}
                >
                  Total Traffic
                </Text>
                <Text fontSize="16px" fontWeight="700" lineHeight="1.2" mt={0.5}>
                  {formatBytes(totalTraffic)}
                </Text>
              </Box>
            </Flex>

            <Flex {...cardProps} px={4} py={3.5} align="center" gap={3.5}>
              <Flex
                w="38px"
                h="38px"
                borderRadius="10px"
                align="center"
                justify="center"
                flexShrink={0}
                bg="#DCFCE7"
                color="#15803D"
                _dark={{ bg: "#005236", color: "#6FFBBE" }}
              >
                <MaterialIcon name="south" size={20} />
              </Flex>
              <Box minW={0}>
                <Text
                  fontSize="11px"
                  fontWeight="700"
                  letterSpacing="0.04em"
                  textTransform="uppercase"
                  color="#687086"
                  _dark={{ color: "#8E95A9" }}
                >
                  Download
                </Text>
                <Text fontSize="16px" fontWeight="700" lineHeight="1.2" mt={0.5}>
                  {formatBytes(totalDownlink)}
                </Text>
              </Box>
            </Flex>

            <Flex {...cardProps} px={4} py={3.5} align="center" gap={3.5}>
              <Flex
                w="38px"
                h="38px"
                borderRadius="10px"
                align="center"
                justify="center"
                flexShrink={0}
                bg="#EEF1F8"
                color="#4A5065"
                _dark={{ bg: "#262A35", color: "#C6C5D7" }}
              >
                <MaterialIcon name="north" size={20} />
              </Flex>
              <Box minW={0}>
                <Text
                  fontSize="11px"
                  fontWeight="700"
                  letterSpacing="0.04em"
                  textTransform="uppercase"
                  color="#687086"
                  _dark={{ color: "#8E95A9" }}
                >
                  Upload
                </Text>
                <Text fontSize="16px" fontWeight="700" lineHeight="1.2" mt={0.5}>
                  {formatBytes(totalUplink)}
                </Text>
              </Box>
            </Flex>
          </SimpleGrid>

          {/* Filter Strip */}
          <Flex
            {...cardProps}
            px={5}
            py={3.5}
            justify="space-between"
            align={{ base: "stretch", md: "center" }}
            direction={{ base: "column", md: "row" }}
            gap={3}
          >
            <Text fontSize="13px" fontWeight="600" color="#687086" _dark={{ color: "#9AA3B8" }}>
              {L("Rentang Waktu", "Time Range")}
            </Text>
            <Box w={{ base: "full", md: "auto" }} maxW="520px">
              <UsageFilter
                defaultValue={usageFilter}
                onChange={(filter, query) => {
                  setUsageFilter(filter);
                  fetchUsageWithFilter(query);
                }}
              />
            </Box>
          </Flex>

          {/* 2-Column Trend Chart & Server Breakdown */}
          <Grid
            templateColumns={{ base: "1fr", lg: "1.55fr 1fr" }}
            gap={4}
            alignItems="start"
          >
            {/* Left: Area Trend Chart */}
            <Box {...cardProps} p={5} minW={0} overflow="hidden">
              <Flex justify="space-between" align="center" mb={2} gap={2} flexWrap="wrap">
                <HStack spacing={2}>
                  <MaterialIcon name="show_chart" size={18} />
                  <Text fontSize="14px" fontWeight="700">
                    {L("Grafik Tren Traffic", "Traffic Trend Chart")}
                  </Text>
                </HStack>
                <Box
                  px={2}
                  py="2px"
                  borderRadius="6px"
                  fontSize="11px"
                  fontWeight="600"
                  bg="#EEF1F8"
                  color="#687086"
                  _dark={{ bg: "#232734", color: "#8E95A9" }}
                >
                  {timeseries.granularity === "hour"
                    ? L("Per jam", "Hourly")
                    : L("Per hari", "Daily")}
                </Box>
              </Flex>

              {loading && timeseries.points.length === 0 ? (
                <Flex justify="center" align="center" h="300px">
                  <Spinner />
                </Flex>
              ) : timeseries.points.length === 0 ? (
                <Flex
                  direction="column"
                  justify="center"
                  align="center"
                  h="280px"
                  gap={2}
                  color="#687086"
                  _dark={{ color: "#8E95A9" }}
                >
                  <MaterialIcon name="show_chart" size={36} />
                  <Text fontSize="13.5px" fontWeight="600">
                    {L(
                      "Belum ada data traffic pada rentang waktu ini.",
                      "No traffic data recorded in this time range."
                    )}
                  </Text>
                </Flex>
              ) : (
                <Box w="full" minW={0} pt={1}>
                  <Suspense fallback={<CircularProgress isIndeterminate />}>
                    <ReactApexChart
                      key={`usage-chart-${timeseries.granularity}-${timeseries.points.length}-${isDark ? "d" : "l"}`}
                      options={chartOptions}
                      series={chartSeries}
                      type="area"
                      width="100%"
                      height={320}
                    />
                  </Suspense>
                </Box>
              )}
            </Box>

            {/* Right: Node Breakdown */}
            <Box {...cardProps} p={5} minW={0}>
              <Flex justify="space-between" align="center" mb={3.5}>
                <HStack spacing={2}>
                  <MaterialIcon name="dns" size={18} />
                  <Text fontSize="14px" fontWeight="700">
                    {L("Rincian per Server", "Per-Server Breakdown")}
                  </Text>
                </HStack>
                <Text fontSize="12px" color="#687086" _dark={{ color: "#8E95A9" }}>
                  Xray + SSH
                </Text>
              </Flex>

              {rows.length === 0 ? (
                <Box
                  {...innerCardProps}
                  p={6}
                  textAlign="center"
                  color="#687086"
                  _dark={{ color: "#8E95A9" }}
                >
                  <Text fontSize="13px">
                    {L(
                      "Belum ada statistik penggunaan node yang tercatat.",
                      "No node usage statistics recorded yet."
                    )}
                  </Text>
                </Box>
              ) : (
                <VStack align="stretch" spacing={2.5}>
                  {rows.map((row) => {
                    const pct =
                      totalTraffic > 0
                        ? Math.round((row.total / totalTraffic) * 100)
                        : 0;
                    return (
                      <Box key={row.node_name} {...innerCardProps} p={3.5}>
                        <Flex justify="space-between" align="center" gap={2} mb={1.5}>
                          <Text fontSize="13.5px" fontWeight="700">
                            {row.node_name}
                          </Text>
                          <HStack spacing={2}>
                            <Text fontSize="13px" fontWeight="700" fontFamily="mono">
                              {formatBytes(row.total)}
                            </Text>
                            <Box
                              px={2}
                              py="1px"
                              borderRadius="5px"
                              fontSize="11px"
                              fontWeight="700"
                              bg="#EEF1FF"
                              color="#4338CA"
                              _dark={{ bg: "#2B3052", color: "#AEB4F4" }}
                            >
                              {pct}%
                            </Box>
                          </HStack>
                        </Flex>

                        <Box
                          w="100%"
                          h="5px"
                          borderRadius="full"
                          overflow="hidden"
                          bg="#E2E6F0"
                          _dark={{ bg: "#232734" }}
                          mb={2}
                        >
                          <Box
                            h="100%"
                            w={`${pct}%`}
                            borderRadius="full"
                            bg="#5865F2"
                            transition="width 250ms ease"
                          />
                        </Box>

                        <HStack
                          spacing={4}
                          fontSize="12px"
                          color="#687086"
                          _dark={{ color: "#8E95A9" }}
                        >
                          <Text>↓ {formatBytes(row.downlink)}</Text>
                          <Text>↑ {formatBytes(row.uplink)}</Text>
                        </HStack>
                      </Box>
                    );
                  })}
                </VStack>
              )}
            </Box>
          </Grid>
        </VStack>
      </PagePanelBody>
    </PagePanel>
  );
};
