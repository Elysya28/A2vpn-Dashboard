import { Box, BoxProps, Flex, Grid, GridItem, Text } from "@chakra-ui/react";
import { useDashboard } from "contexts/DashboardContext";
import { FC, ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { useQuery } from "react-query";
import { fetch } from "service/http";
import { formatBytes, numberWithCommas } from "utils/formatByte";
import { MaterialIcon } from "./MaterialIcon";

type StatisticCardProps = {
  title: string;
  content: ReactNode;
  iconName: string;
};

const StatisticCard: FC<StatisticCardProps> = ({ title, content, iconName }) => {
  return (
    <Flex
      as="article"
      h="full"
      w="full"
      bg="#FFFFFF"
      border="1px solid #D5DAE6"
      _dark={{ bg: "#1B1F2A", borderColor: "#32384A" }}
      borderRadius="12px"
      px="14px"
      py="11px"
      alignItems="center"
      gap={3}
    >
      <Flex
        w="36px"
        h="36px"
        borderRadius="8px"
        bg="#E5E8FF"
        color="#343D9B"
        _dark={{ bg: "#3F447D", color: "#AEB4F4" }}
        alignItems="center"
        justifyContent="center"
        flexShrink={0}
      >
        <MaterialIcon name={iconName} size={18} />
      </Flex>
      <Flex direction="column" minW={0}>
        <Text
          as="h2"
          fontSize="12px"
          lineHeight="16px"
          letterSpacing="0.1px"
          color="#4A5065"
          _dark={{ color: "#C6C5D7" }}
          textTransform="capitalize"
          noOfLines={1}
        >
          {title}
        </Text>
        <Box
          fontFamily="heading"
          fontSize={{ base: "16px", sm: "18px" }}
          lineHeight="24px"
          fontWeight="600"
          color="#141824"
          _dark={{ color: "#DFE2F1" }}
          className="tabular-nums"
          whiteSpace="nowrap"
        >
          {content}
        </Box>
      </Flex>
    </Flex>
  );
};

export const StatisticsQueryKey = "statistics-query-key";

export const Statistics: FC<BoxProps> = (props) => {
  const { version } = useDashboard();
  const { data: systemData } = useQuery({
    queryKey: StatisticsQueryKey,
    queryFn: () => fetch("/system"),
    refetchInterval: 5000,
    onSuccess: ({ version: currentVersion }) => {
      if (version !== currentVersion)
        useDashboard.setState({ version: currentVersion });
    },
  });
  const { t } = useTranslation();

  const mutedSpanProps = {
    as: "span" as const,
    fontFamily: "body",
    fontSize: "12px",
    lineHeight: "16px",
    fontWeight: "400",
    color: "#4A5065",
    _dark: { color: "#C6C5D7" },
  };

  return (
    <Grid
      as="section"
      aria-label="System and user overview"
      templateColumns={{
        base: "repeat(2, minmax(0, 1fr))",
        sm: "repeat(6, minmax(0, 1fr))",
        lg: "repeat(5, minmax(0, 1fr))",
      }}
      gap={3}
      w="full"
      {...props}
    >
      {/* 1. Active Users */}
      <GridItem colSpan={{ base: 2, sm: 2, lg: 1 }} order={{ base: 1, sm: 1, lg: 1 }}>
        <StatisticCard
          title={t("activeUsers")}
          iconName="group"
          content={
            systemData ? (
              <>
                {numberWithCommas(systemData.users_active)}{" "}
                <Text {...mutedSpanProps}>
                  / {numberWithCommas(systemData.total_user)}
                </Text>
              </>
            ) : (
              "—"
            )
          }
        />
      </GridItem>

      {/* 2. Data Usage */}
      <GridItem colSpan={{ base: 1, sm: 3, lg: 1 }} order={{ base: 4, sm: 4, lg: 2 }}>
        <StatisticCard
          title={t("dataUsage")}
          iconName="bar_chart"
          content={
            systemData
              ? formatBytes(
                  systemData.incoming_bandwidth + systemData.outgoing_bandwidth
                )
              : "—"
          }
        />
      </GridItem>

      {/* 3. Memory Usage */}
      <GridItem colSpan={{ base: 1, sm: 3, lg: 1 }} order={{ base: 5, sm: 5, lg: 3 }}>
        <StatisticCard
          title={t("memoryUsage")}
          iconName="pie_chart"
          content={
            systemData ? (
              <>
                {formatBytes(systemData.mem_used, 1, true)[0]}{" "}
                <Text {...mutedSpanProps}>
                  {formatBytes(systemData.mem_used, 1, true)[1]} /{" "}
                  {formatBytes(systemData.mem_total, 1)}
                </Text>
              </>
            ) : (
              "—"
            )
          }
        />
      </GridItem>

      {/* 4. Xray User */}
      <GridItem colSpan={{ base: 1, sm: 2, lg: 1 }} order={{ base: 2, sm: 2, lg: 4 }}>
        <StatisticCard
          title={t("xrayUsers", { defaultValue: "Xray User" })}
          iconName="hub"
          content={
            systemData ? (
              <>
                {numberWithCommas(systemData.users_xray ?? 0)}{" "}
                <Text {...mutedSpanProps}>
                  / {numberWithCommas(systemData.total_user)}
                </Text>
              </>
            ) : (
              "—"
            )
          }
        />
      </GridItem>

      {/* 5. SSH User */}
      <GridItem colSpan={{ base: 1, sm: 2, lg: 1 }} order={{ base: 3, sm: 3, lg: 5 }}>
        <StatisticCard
          title={t("sshUsers", { defaultValue: "SSH User" })}
          iconName="terminal"
          content={
            systemData ? (
              <>
                {numberWithCommas(systemData.users_ssh ?? 0)}{" "}
                <Text {...mutedSpanProps}>
                  / {numberWithCommas(systemData.total_user)}
                </Text>
              </>
            ) : (
              "—"
            )
          }
        />
      </GridItem>
    </Grid>
  );
};
