import {
  Box,
  Button,
  chakra,
  Collapse,
  Flex,
  HStack,
  Menu,
  MenuButton,
  MenuDivider,
  MenuItem,
  MenuList,
  TableProps,
  Text,
  Tooltip,
  VStack,
  useToast,
} from "@chakra-ui/react";
import { ReactComponent as AddFileIcon } from "assets/add_file.svg";
import { resetStrategy } from "constants/UserSettings";
import { useDashboard } from "contexts/DashboardContext";
import { t as i18nT } from "i18next";
import { FC, Fragment, useEffect, useState } from "react";
import CopyToClipboard from "react-copy-to-clipboard";
import { useTranslation } from "react-i18next";
import { User } from "types/User";
import { formatBytes } from "utils/formatByte";
import { copyTextToClipboard, parseProxyLinkMeta } from "utils/proxyLinks";
import { MaterialIcon } from "./MaterialIcon";
import { OnlineBadge } from "./OnlineBadge";
import { OnlineStatus } from "./OnlineStatus";
import { Pagination } from "./Pagination";
import { StatusBadge } from "./StatusBadge";

const EmptySectionIcon = chakra(AddFileIcon);

const getResetStrategy = (strategy: string): string => {
  for (let i = 0; i < resetStrategy.length; i++) {
    const entry = resetStrategy[i];
    if (entry.value === strategy) {
      return entry.title;
    }
  }
  return "No";
};

type UsageBarProps = {
  used: number;
  total: number | null;
  dataLimitResetStrategy: string | null;
  totalUsedTraffic: number;
};

const UsageCompactText: FC<{ used: number; total: number | null }> = ({
  used,
  total,
}) => {
  const isUnlimited = total === 0 || total === null;
  return (
    <Text
      fontSize={{ base: "11.5px", sm: "12px" }}
      lineHeight="16px"
      fontWeight="500"
      color="#4A5065"
      _dark={{ color: "#C6C5D7" }}
      className="tabular-nums"
      whiteSpace="nowrap"
    >
      {formatBytes(used)} /{" "}
      {isUnlimited ? (
        <Text as="span" fontFamily="system-ui">
          ∞
        </Text>
      ) : (
        formatBytes(total)
      )}
    </Text>
  );
};

const UsageBar: FC<UsageBarProps> = ({
  used,
  total,
  dataLimitResetStrategy,
  totalUsedTraffic,
}) => {
  const { t } = useTranslation();
  const isUnlimited = total === 0 || total === null;
  const pct = isUnlimited
    ? used > 0
      ? 100
      : 0
    : Math.min(((used || 0) / total) * 100, 100);
  const isReached = !isUnlimited && pct >= 100;

  return (
    <Flex direction="column" gap={1.5} maxW={{ base: "full", lg: "320px" }} w="full">
      <Box
        w="full"
        h="6px"
        borderRadius="full"
        bg="#E2E7F2"
        _dark={{ bg: "#313540" }}
        overflow="hidden"
      >
        <Box
          h="full"
          borderRadius="full"
          bg={isReached ? "#E53E3E" : "#5865F2"}
          _dark={{ bg: isReached ? "#FFB4AB" : "#5865F2" }}
          w={`${pct}%`}
          minW={used > 0 && pct > 0.2 ? "6px" : undefined}
          transition="width 200ms cubic-bezier(0.2, 0, 0, 1)"
        />
      </Box>
      <Flex
        alignItems="center"
        justifyContent="space-between"
        gap={4}
        fontSize="12px"
        lineHeight="16px"
        letterSpacing="0.1px"
        color="#4A5065"
        _dark={{ color: "#C6C5D7" }}
        className="tabular-nums"
      >
        <Text as="span" whiteSpace="nowrap">
          {formatBytes(used)} /{" "}
          {isUnlimited ? (
            <Text as="span" fontFamily="system-ui">
              ∞
            </Text>
          ) : (
            formatBytes(total) +
            (dataLimitResetStrategy && dataLimitResetStrategy !== "no_reset"
              ? " " +
                t(
                  "userDialog.resetStrategy" +
                    getResetStrategy(dataLimitResetStrategy)
                )
              : "")
          )}
        </Text>
        <Text as="span" whiteSpace="nowrap">
          {t("usersTable.total")}: {formatBytes(totalUsedTraffic)}
        </Text>
      </Flex>
    </Flex>
  );
};

const ModeBadges: FC<{ user: User; compact?: boolean }> = ({
  user,
  compact = false,
}) => {
  const keys = Object.keys(user.proxies || {});
  const hasSSH = keys.includes("ssh");
  const hasXray = keys.some((k) => k !== "ssh");
  const dualCompact = compact && hasXray && hasSSH;

  const pillProps = {
    as: "span" as const,
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    h: compact ? "22px" : "24px",
    minW: dualCompact
      ? { base: "28px", sm: "68px" }
      : compact
      ? "68px"
      : "76px",
    px: compact ? 2 : 2.5,
    borderRadius: "full",
  };

  return (
    <HStack spacing={1.5} flexWrap="nowrap" justifyContent="center">
      {hasXray && (
        <HStack
          spacing={1.5}
          bg="#E8EBFF"
          color="#343D9B"
          border="1px solid #C7CEFF"
          _dark={{
            bg: "#282E5C",
            color: "#BEC2FF",
            borderColor: "#464F96",
          }}
          {...pillProps}
        >
          <MaterialIcon name="hub" size={compact ? 13 : 14} />
          <Text
            as="span"
            display={dualCompact ? { base: "none", sm: "inline" } : "inline"}
            fontSize={compact ? "11px" : "12px"}
            lineHeight="1"
            fontWeight="600"
            letterSpacing="0.3px"
          >
            Xray
          </Text>
        </HStack>
      )}
      {hasSSH && (
        <HStack
          spacing={1.5}
          bg="#EEF1F8"
          color="#141824"
          border="1px solid #D5DAE6"
          _dark={{
            bg: "#232836",
            color: "#DFE2F1",
            borderColor: "#3A4258",
          }}
          {...pillProps}
        >
          <MaterialIcon name="terminal" size={compact ? 13 : 14} />
          <Text
            as="span"
            display={dualCompact ? { base: "none", sm: "inline" } : "inline"}
            fontSize={compact ? "11px" : "12px"}
            lineHeight="1"
            fontWeight="600"
            letterSpacing="0.3px"
          >
            SSH
          </Text>
        </HStack>
      )}
      {!hasXray && !hasSSH && (
        <Text fontSize="12px" color="#8F8FA0">
          —
        </Text>
      )}
    </HStack>
  );
};

export type SortType = {
  sort: string;
  column: string;
};

export const Sort: FC<SortType> = ({ sort, column }) => {
  if (!sort.includes(column)) return null;
  return (
    <MaterialIcon
      name={sort.startsWith("-") ? "arrow_downward" : "arrow_upward"}
      size={14}
    />
  );
};

type UsersTableProps = {} & TableProps;

const thBaseProps = {
  as: "th" as const,
  py: 3,
  textTransform: "uppercase" as const,
  fontSize: "11px",
  lineHeight: "14px",
  letterSpacing: "0.5px",
  fontWeight: "600",
  color: "#4A5065",
  _dark: { color: "#C6C5D7" },
  whiteSpace: "nowrap" as const,
  userSelect: "none" as const,
};

type FilterStatus = "active" | "disabled" | "limited" | "expired" | "on_hold";


const GroupBadge: FC<{ group?: { name: string; color: string } }> = ({ group }) => {
  if (!group) return null;
  const c = group.color || "#5865F2";
  return (
    <Box
      as="span"
      display="inline-flex"
      alignItems="center"
      gap="4px"
      px="7px"
      h="18px"
      borderRadius="full"
      fontSize="10.5px"
      fontWeight="600"
      lineHeight="1"
      bg={`${c}1F`}
      color={c}
      border={`1px solid ${c}44`}
      whiteSpace="nowrap"
      flexShrink={0}
    >
      <Box as="span" w="5px" h="5px" borderRadius="full" bg={c} />
      <span>{group.name}</span>
    </Box>
  );
};

export const UsersTable: FC<UsersTableProps> = () => {
  const {
    filters,
    users: { users, total },
    onEditingUser,
    onFilterChange,
    groups,
  } = useDashboard();

  const groupMap = new Map(groups.map((g) => [g.id, g]));
  const { t } = useTranslation();
  const [expandedUser, setExpandedUser] = useState<string | null>(null);

  const isFiltered =
    Boolean(filters.search && filters.search.length > 0) ||
    Boolean(filters.status) ||
    Boolean(filters.mode) ||
    users.length !== total;

  const handleSort = (column: string) => {
    let newSort = filters.sort;
    if (newSort.includes(column)) {
      if (newSort.startsWith("-")) {
        newSort = "-created_at";
      } else {
        newSort = "-" + column;
      }
    } else {
      newSort = column;
    }
    onFilterChange({
      ...filters,
      sort: newSort,
    });
  };

  const setStatusFilter = (status?: FilterStatus) => {
    onFilterChange({
      ...filters,
      offset: 0,
      status,
    });
  };

  const StatusFilterMenu = (
    <Menu placement="bottom-start">
      <MenuButton
        as={Box}
        role="button"
        tabIndex={0}
        cursor="pointer"
        display="inline-flex"
        alignItems="center"
        _hover={{ color: "#BEC2FF" }}
      >
        <HStack spacing={1}>
          <span>
            {t("usersTable.status")}
            {filters.status ? `: ${filters.status}` : ""}
          </span>
        </HStack>
      </MenuButton>
      <MenuList minW="140px" textTransform="none" zIndex={9999}>
        <MenuItem onClick={() => setStatusFilter(undefined)}>
          {t("allStatuses", { defaultValue: "All Statuses" })}
        </MenuItem>
        <MenuItem onClick={() => setStatusFilter("active")}>
          {t("status.active")}
        </MenuItem>
        <MenuItem onClick={() => setStatusFilter("on_hold")}>
          {t("status.on_hold")}
        </MenuItem>
        <MenuItem onClick={() => setStatusFilter("disabled")}>
          {t("status.disabled")}
        </MenuItem>
        <MenuItem onClick={() => setStatusFilter("limited")}>
          {t("status.limited")}
        </MenuItem>
        <MenuItem onClick={() => setStatusFilter("expired")}>
          {t("status.expired")}
        </MenuItem>
      </MenuList>
    </Menu>
  );

  return (
    <Flex
      as="section"
      id="users-table"
      aria-label="Users list"
      direction="column"
      gap={4}
      w="full"
    >
      {/* ================================================================
          1. COMPACT COLLAPSIBLE TABLE (< lg: mobile & split-screen)
             Zero horizontal scrollbar — matches A2vpn ergonomics!
         ================================================================ */}
      <Box
        display={{ base: "block", lg: "none" }}
        w="full"
        bg="#FFFFFF"
        border="1px solid #D5DAE6"
        _dark={{ bg: "#1B1F2A", borderColor: "#32384A" }}
        borderRadius="12px"
        overflow="hidden"
      >
        <Box
          as="table"
          w="full"
          textAlign="left"
          style={{ borderCollapse: "collapse", tableLayout: "auto" }}
        >
          <Box
            as="thead"
            bg="#F4F6FB"
            borderBottom="1px solid #D5DAE6"
            _dark={{ bg: "#171B26", borderColor: "#32384A" }}
          >
            <Box as="tr">
              <Box
                {...thBaseProps}
                pl={{ base: 2.5, sm: 3.5 }}
                pr={{ base: 1, sm: 2 }}
                fontSize={{ base: "10px", sm: "11px" }}
                cursor="pointer"
                onClick={() => handleSort("username")}
              >
                <HStack spacing={1}>
                  <span>{t("users")}</span>
                  <Sort sort={filters.sort} column="username" />
                </HStack>
              </Box>

              <Box
                {...thBaseProps}
                px={{ base: 1, sm: 2 }}
                fontSize={{ base: "10px", sm: "11px" }}
                textAlign="center"
              >
                <span>{t("mode", { defaultValue: "Mode" })}</span>
              </Box>

              <Box
                {...thBaseProps}
                px={{ base: 1, sm: 2 }}
                fontSize={{ base: "10px", sm: "11px" }}
                textAlign="center"
              >
                {StatusFilterMenu}
              </Box>

              <Box
                {...thBaseProps}
                px={{ base: 1, sm: 2 }}
                fontSize={{ base: "10px", sm: "11px" }}
                textAlign="right"
                cursor="pointer"
                onClick={() => handleSort("used_traffic")}
              >
                <HStack spacing={1} justifyContent="flex-end">
                  <span>{t("usersTable.dataUsage")}</span>
                  <Sort sort={filters.sort} column="used_traffic" />
                </HStack>
              </Box>

              <Box
                {...thBaseProps}
                w={{ base: "22px", sm: "32px" }}
                pl={0.5}
                pr={{ base: 1.5, sm: 2 }}
              />
            </Box>
          </Box>

          <Box as="tbody">
            {users?.map((user, idx) => {
              const isOpen = expandedUser === user.username;
              return (
                <Fragment key={user.username}>
                  <Box
                    as="tr"
                    onClick={() =>
                      setExpandedUser(isOpen ? null : user.username)
                    }
                    cursor="pointer"
                    borderTop={idx === 0 ? "none" : "1px solid #D5DAE6"}
                    bg={isOpen ? "#F4F6FB" : "transparent"}
                    transition="background-color 120ms ease-out"
                    _hover={{ bg: "#EEF1F8" }}
                    _dark={{
                      borderColor: "#282D3E",
                      bg: isOpen ? "#202534" : "transparent",
                      _hover: { bg: "#232836" },
                    }}
                  >
                    <Box
                      as="td"
                      pl={{ base: 2.5, sm: 3.5 }}
                      pr={{ base: 1, sm: 2 }}
                      py={{ base: 3, sm: 3.5 }}
                      maxW={{ base: "96px", sm: "180px" }}
                    >
                      <HStack spacing={{ base: 1.5, sm: 2.5 }}>
                        <OnlineBadge lastOnline={user.online_at} />
                        <Text
                          as="span"
                          fontSize={{ base: "13px", sm: "14px" }}
                          fontWeight="500"
                          color="#141824"
                          _dark={{ color: "#DFE2F1" }}
                          isTruncated
                        >
                          {user.username}
                        </Text>
                      </HStack>
                    </Box>

                    <Box
                      as="td"
                      px={{ base: 1, sm: 2 }}
                      py={{ base: 3, sm: 3.5 }}
                      whiteSpace="nowrap"
                      textAlign="center"
                    >
                      <ModeBadges user={user} compact />
                    </Box>

                    <Box
                      as="td"
                      px={{ base: 1, sm: 2 }}
                      py={{ base: 3, sm: 3.5 }}
                      whiteSpace="nowrap"
                      textAlign="center"
                    >
                      <StatusBadge
                        compact
                        showDetail={false}
                        expiryDate={user.expire}
                        status={user.status}
                      />
                    </Box>

                    <Box
                      as="td"
                      px={{ base: 1, sm: 2 }}
                      py={{ base: 3, sm: 3.5 }}
                      whiteSpace="nowrap"
                      textAlign="right"
                    >
                      <UsageCompactText
                        used={user.used_traffic}
                        total={user.data_limit}
                      />
                    </Box>

                    <Box
                      as="td"
                      pl={0.5}
                      pr={{ base: 1.5, sm: 2 }}
                      py={{ base: 3, sm: 3.5 }}
                      textAlign="right"
                      color="#6E748A"
                      _dark={{ color: "#8F8FA0" }}
                    >
                      <Box
                        as="span"
                        display="inline-flex"
                        transition="transform 180ms ease-out"
                        transform={isOpen ? "rotate(180deg)" : "rotate(0deg)"}
                      >
                        <MaterialIcon name="expand_more" size={18} />
                      </Box>
                    </Box>
                  </Box>

                  <Box as="tr">
                    <Box as="td" colSpan={5} p={0} border="none">
                      <Collapse in={isOpen} animateOpacity>
                        <Box
                          px={4}
                          pt={2}
                          pb={4}
                          bg="#F4F6FB"
                          borderTop="1px dashed #D5DAE6"
                          _dark={{
                            bg: "#171B26",
                            borderColor: "#313540",
                          }}
                        >
                          <VStack align="stretch" spacing={3}>
                            <UsageBar
                              used={user.used_traffic}
                              total={user.data_limit}
                              dataLimitResetStrategy={
                                user.data_limit_reset_strategy
                              }
                              totalUsedTraffic={user.lifetime_used_traffic}
                            />
                            <Flex
                              alignItems="center"
                              justifyContent="space-between"
                              flexWrap="wrap"
                              gap={2}
                            >
                              <HStack spacing={2} flexWrap="wrap">
                                <StatusBadge
                                  compact
                                  expiryDate={user.expire}
                                  status={user.status}
                                />
                                <GroupBadge group={user.group_id ? groupMap.get(user.group_id) : undefined} />
                                <OnlineStatus lastOnline={user.online_at} />
                              </HStack>

                              <HStack spacing={1} ml="auto">
                                <ActionButtons user={user} />
                                <Tooltip
                                  label={t("userDialog.editUser")}
                                  placement="top"
                                >
                                  <Box
                                    aria-label={`Edit ${user.username}`}
                                    onClick={(e: React.MouseEvent) => {
                                      e.stopPropagation();
                                      onEditingUser(user);
                                    }}
                                    {...actionBtnProps}
                                  >
                                    <MaterialIcon name="edit" size={18} />
                                  </Box>
                                </Tooltip>
                              </HStack>
                            </Flex>
                          </VStack>
                        </Box>
                      </Collapse>
                    </Box>
                  </Box>
                </Fragment>
              );
            })}

            {users.length === 0 && (
              <Box as="tr">
                <Box as="td" colSpan={5}>
                  <EmptySection isFiltered={isFiltered} />
                </Box>
              </Box>
            )}
          </Box>
        </Box>
      </Box>

      {/* ================================================================
          2. FULL DESKTOP TABLE (>= lg: >= 992px)
             Matches the 5-column desktop mockup 1:1
         ================================================================ */}
      <Box
        display={{ base: "none", lg: "block" }}
        w="full"
        bg="#FFFFFF"
        border="1px solid #D5DAE6"
        _dark={{ bg: "#1B1F2A", borderColor: "#32384A" }}
        borderRadius="12px"
        overflow="hidden"
      >
        <Box
          as="table"
          w="full"
          textAlign="left"
          style={{ borderCollapse: "collapse" }}
        >
          <Box
            as="thead"
            bg="#F4F6FB"
            borderBottom="1px solid #D5DAE6"
            _dark={{ bg: "#171B26", borderColor: "#32384A" }}
          >
            <Box as="tr">
              <Box
                {...thBaseProps}
                px={5}
                cursor="pointer"
                onClick={() => handleSort("username")}
              >
                <HStack spacing={1}>
                  <span>{t("username")}</span>
                  <Sort sort={filters.sort} column="username" />
                </HStack>
              </Box>

              <Box {...thBaseProps} px={5} textAlign="center">
                <span>{t("mode", { defaultValue: "Mode" })}</span>
              </Box>

              <Box {...thBaseProps} px={5}>
                <HStack spacing={1.5}>
                  {StatusFilterMenu}
                  <Text as="span" opacity={0.6}>
                    /
                  </Text>
                  <HStack
                    spacing={1}
                    cursor="pointer"
                    onClick={() => handleSort("expire")}
                    _hover={{ color: "#BEC2FF" }}
                  >
                    <span>
                      {t("sortByExpire", { defaultValue: "Sort by Expire" })}
                    </span>
                    <Sort sort={filters.sort} column="expire" />
                  </HStack>
                </HStack>
              </Box>

              <Box
                {...thBaseProps}
                px={5}
                cursor="pointer"
                onClick={() => handleSort("used_traffic")}
              >
                <HStack spacing={1}>
                  <span>{t("usersTable.dataUsage")}</span>
                  <Sort sort={filters.sort} column="used_traffic" />
                </HStack>
              </Box>

              <Box {...thBaseProps} px={5} textAlign="right">
                <Text as="span" srOnly>
                  Actions
                </Text>
              </Box>
            </Box>
          </Box>

          <Box as="tbody" id="users-table-body">
            {users?.map((user, idx) => (
              <Box
                as="tr"
                key={user.username}
                onClick={() => onEditingUser(user)}
                cursor="pointer"
                borderTop={idx === 0 ? "none" : "1px solid #D5DAE6"}
                transition="background-color 120ms ease-out"
                _hover={{ bg: "#EEF1F8" }}
                _dark={{
                  borderColor: "#282D3E",
                  _hover: { bg: "#232836" },
                }}
              >
                <Box as="td" px={5} py={4} whiteSpace="nowrap">
                  <HStack spacing={2.5}>
                    <OnlineBadge lastOnline={user.online_at} />
                    <Text
                      as="span"
                      fontSize="14px"
                      lineHeight="20px"
                      fontWeight="500"
                      color="#141824"
                      _dark={{ color: "#DFE2F1" }}
                    >
                      {user.username}
                    </Text>
                    <GroupBadge group={user.group_id ? groupMap.get(user.group_id) : undefined} />
                    <OnlineStatus lastOnline={user.online_at} />
                  </HStack>
                </Box>

                <Box as="td" px={5} py={4} whiteSpace="nowrap" textAlign="center">
                  <ModeBadges user={user} />
                </Box>

                <Box as="td" px={5} py={4} whiteSpace="nowrap">
                  <StatusBadge
                    expiryDate={user.expire}
                    status={user.status}
                  />
                </Box>

                <Box as="td" px={5} py={4} minW="240px">
                  <UsageBar
                    used={user.used_traffic}
                    total={user.data_limit}
                    dataLimitResetStrategy={user.data_limit_reset_strategy}
                    totalUsedTraffic={user.lifetime_used_traffic}
                  />
                </Box>

                <Box as="td" px={5} py={4} textAlign="right" whiteSpace="nowrap">
                  <ActionButtons user={user} />
                </Box>
              </Box>
            ))}

            {users.length === 0 && (
              <Box as="tr">
                <Box as="td" colSpan={5}>
                  <EmptySection isFiltered={isFiltered} />
                </Box>
              </Box>
            )}
          </Box>
        </Box>
      </Box>

      <Pagination />
    </Flex>
  );
};

type ActionButtonsProps = {
  user: User;
};

const actionBtnProps = {
  as: "button" as const,
  type: "button" as const,
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
  p: "6px",
  borderRadius: "8px",
  color: "#4A5065",
  transition: "all 120ms ease-out",
  _hover: {
    color: "#141824",
    bg: "#E2E7F2",
  },
  _dark: {
    color: "#C6C5D7",
    _hover: {
      color: "#DFE2F1",
      bg: "#353945",
    },
  },
};

const ActionButtons: FC<ActionButtonsProps> = ({ user }) => {
  const { setQRCode, setSubLink, quickRenewUser } = useDashboard();
  const toast = useToast();
  const proxyLinks = user.links.join("\r\n");
  const parsedLinks = user.links
    .filter((lnk) => lnk && !lnk.trim().startsWith("==="))
    .map((lnk) => parseProxyLinkMeta(lnk));
  const tlsLinks = parsedLinks.filter((item) => item.isTls).map((item) => item.raw);
  const ntlsLinks = parsedLinks.filter((item) => item.isNtls).map((item) => item.raw);
  const hasModeOptions = tlsLinks.length > 0 && ntlsLinks.length > 0;
  const [copied, setCopied] = useState<[number, boolean]>([-1, false]);
  const [renewing, setRenewing] = useState(false);

  const handleCopyText = async (text: string, label: string) => {
    const ok = await copyTextToClipboard(text);
    if (ok) {
      setCopied([1, true]);
      toast({
        title: `${label} ${i18nT("usersTable.copied").toLowerCase()}`,
        status: "success",
        duration: 1800,
        isClosable: true,
      });
    }
  };

  const handleQuickRenew = async (days: number) => {
    setRenewing(true);
    try {
      await quickRenewUser(user, days);
      toast({
        title: `${user.username} diperpanjang +${days} hari`,
        status: "success",
        duration: 2500,
        isClosable: true,
      });
    } catch {
      toast({
        title: `Gagal perpanjang ${user.username}`,
        status: "error",
        duration: 2500,
        isClosable: true,
      });
    } finally {
      setRenewing(false);
    }
  };

  useEffect(() => {
    if (copied[1]) {
      const timer = setTimeout(() => {
        setCopied([-1, false]);
      }, 1000);
      return () => clearTimeout(timer);
    }
  }, [copied]);

  const subUrl = user.subscription_url.startsWith("/")
    ? window.location.origin + user.subscription_url
    : user.subscription_url;

  return (
    <HStack
      spacing={1}
      justifyContent="flex-end"
      display="inline-flex"
      onClick={(e) => {
        e.preventDefault();
        e.stopPropagation();
      }}
    >
      <CopyToClipboard text={subUrl} onCopy={() => setCopied([0, true])}>
        <span>
          <Tooltip
            label={
              copied[0] === 0 && copied[1]
                ? i18nT("usersTable.copied")
                : i18nT("usersTable.copyLink")
            }
            placement="top"
          >
            <Box
              aria-label={`Copy subscription link for ${user.username}`}
              {...actionBtnProps}
            >
              {copied[0] === 0 && copied[1] ? (
                <Box as="span" color="#4EDEA3" display="inline-flex">
                  <MaterialIcon name="check" size={18} />
                </Box>
              ) : (
                <MaterialIcon name="link" size={18} />
              )}
            </Box>
          </Tooltip>
        </span>
      </CopyToClipboard>

      {hasModeOptions ? (
        <Menu placement="bottom-end" isLazy>
          <Tooltip
            label={
              copied[0] === 1 && copied[1]
                ? i18nT("usersTable.copied")
                : i18nT("usersTable.copyConfigs")
            }
            placement="top"
          >
            <MenuButton
              {...actionBtnProps}
              as={Box}
              role="button"
              tabIndex={0}
              aria-label={`Copy config options for ${user.username}`}
              sx={{
                "& > span": {
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                },
              }}
            >
              {copied[0] === 1 && copied[1] ? (
                <Box as="span" color="#4EDEA3" display="inline-flex">
                  <MaterialIcon name="check" size={18} />
                </Box>
              ) : (
                <MaterialIcon name="content_copy" size={18} />
              )}
            </MenuButton>
          </Tooltip>
          <MenuList
            minW="220px"
            maxH="320px"
            overflowY="auto"
            zIndex={9999}
            bg="#FFFFFF"
            borderColor="#D5DAE6"
            _dark={{ bg: "#1B1F2A", borderColor: "#32384A" }}
          >
            {tlsLinks.length > 0 && (
              <MenuItem
                fontSize="13px"
                fontWeight="600"
                icon={<MaterialIcon name="lock" size={16} />}
                onClick={() =>
                  handleCopyText(tlsLinks.join("\r\n"), "Link TLS (443)")
                }
              >
                Salin TLS (Port 443)
              </MenuItem>
            )}
            {ntlsLinks.length > 0 && (
              <MenuItem
                fontSize="13px"
                fontWeight="600"
                icon={<MaterialIcon name="lock_open" size={16} />}
                onClick={() =>
                  handleCopyText(ntlsLinks.join("\r\n"), "Link NTLS (80)")
                }
              >
                Salin NTLS (Port 80)
              </MenuItem>
            )}
            <MenuItem
              fontSize="13px"
              fontWeight="500"
              icon={<MaterialIcon name="content_copy" size={16} />}
              onClick={() => handleCopyText(proxyLinks, "Semua Config")}
            >
              Salin Semua Config
            </MenuItem>
            <MenuDivider />
            {parsedLinks.map((item, idx) => (
              <MenuItem
                key={`${item.shortLabel}-${idx}`}
                fontSize="12px"
                icon={
                  <MaterialIcon
                    name={item.isTls ? "shield" : "bolt"}
                    size={15}
                  />
                }
                onClick={() => handleCopyText(item.raw, item.shortLabel)}
              >
                {item.label}
              </MenuItem>
            ))}
          </MenuList>
        </Menu>
      ) : (
        <CopyToClipboard text={proxyLinks} onCopy={() => setCopied([1, true])}>
          <span>
            <Tooltip
              label={
                copied[0] === 1 && copied[1]
                  ? i18nT("usersTable.copied")
                  : i18nT("usersTable.copyConfigs")
              }
              placement="top"
            >
              <Box
                aria-label={`Copy config for ${user.username}`}
                {...actionBtnProps}
              >
                {copied[0] === 1 && copied[1] ? (
                  <Box as="span" color="#4EDEA3" display="inline-flex">
                    <MaterialIcon name="check" size={18} />
                  </Box>
                ) : (
                  <MaterialIcon name="content_copy" size={18} />
                )}
              </Box>
            </Tooltip>
          </span>
        </CopyToClipboard>
      )}

      <Tooltip label="QR Code" placement="top">
        <Box
          aria-label={`Show QR code for ${user.username}`}
          onClick={() => {
            setQRCode(user.links);
            setSubLink(user.subscription_url);
          }}
          {...actionBtnProps}
        >
          <MaterialIcon name="qr_code_2" size={18} />
        </Box>
      </Tooltip>

      <Menu placement="bottom-end" isLazy>
        <Tooltip label="Quick Renew" placement="top">
          <MenuButton
            {...actionBtnProps}
            as={Box}
            role="button"
            tabIndex={0}
            aria-label={`Quick renew ${user.username}`}
            opacity={renewing ? 0.5 : 1}
            pointerEvents={renewing ? "none" : "auto"}
            sx={{
              "& > span": {
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
              },
            }}
          >
            <MaterialIcon name="event_repeat" size={18} />
          </MenuButton>
        </Tooltip>
        <MenuList
          minW="150px"
          zIndex={9999}
          bg="#FFFFFF"
          borderColor="#D5DAE6"
          _dark={{ bg: "#1B1F2A", borderColor: "#32384A" }}
        >
          <MenuItem
            fontSize="13px"
            fontWeight="500"
            icon={<MaterialIcon name="add_circle" size={16} />}
            onClick={() => handleQuickRenew(7)}
          >
            +7 Hari
          </MenuItem>
          <MenuItem
            fontSize="13px"
            fontWeight="500"
            icon={<MaterialIcon name="add_circle" size={16} />}
            onClick={() => handleQuickRenew(30)}
          >
            +30 Hari
          </MenuItem>
          <MenuItem
            fontSize="13px"
            fontWeight="500"
            icon={<MaterialIcon name="add_circle" size={16} />}
            onClick={() => handleQuickRenew(90)}
          >
            +90 Hari
          </MenuItem>
        </MenuList>
      </Menu>
    </HStack>
  );
};

type EmptySectionProps = {
  isFiltered: boolean;
};

const EmptySection: FC<EmptySectionProps> = ({ isFiltered }) => {
  const { onCreateUser } = useDashboard();
  return (
    <Flex
      p={5}
      py={10}
      alignItems="center"
      direction="column"
      gap={4}
      w="full"
    >
      <EmptySectionIcon
        maxHeight="180px"
        maxWidth="180px"
        _dark={{
          'path[fill="#fff"]': {
            fill: "#171B26",
          },
          'path[fill="#f2f2f2"], path[fill="#e6e6e6"], path[fill="#ccc"]': {
            fill: "#262A35",
          },
          'circle[fill="#3182CE"]': {
            fill: "#5865F2",
          },
        }}
        _light={{
          'path[fill="#f2f2f2"], path[fill="#e6e6e6"], path[fill="#ccc"]': {
            fill: "#D5DAE6",
          },
          'circle[fill="#3182CE"]': {
            fill: "#5865F2",
          },
        }}
      />
      <Text
        fontWeight="500"
        fontSize="14px"
        color="#4A5065"
        _dark={{ color: "#C6C5D7" }}
      >
        {isFiltered
          ? i18nT("usersTable.noUserMatched")
          : i18nT("usersTable.noUser")}
      </Text>
      {!isFiltered && (
        <Button
          size="sm"
          colorScheme="primary"
          onClick={() => onCreateUser(true)}
        >
          {i18nT("createUser")}
        </Button>
      )}
    </Flex>
  );
};
