import {
  Box,
  Flex,
  Text,
  Tooltip,
  VStack,
} from "@chakra-ui/react";
import { ReactComponent as Logo } from "assets/logo.svg";
import { useDashboard } from "contexts/DashboardContext";
import useGetUser from "hooks/useGetUser";
import { FC, useState } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";
import { MaterialIcon } from "./MaterialIcon";

type SidebarProps = {
  collapsed: boolean;
  onToggleCollapse: () => void;
  mobileOpen: boolean;
  onCloseMobile: () => void;
};

type GroupKey = "servers" | "network" | "system";

export const Sidebar: FC<SidebarProps> = ({
  collapsed,
  onToggleCollapse,
  mobileOpen,
  onCloseMobile,
}) => {
  const { userData, getUserIsSuccess, getUserIsPending } = useGetUser();
  const navigate = useNavigate();
  const { t, i18n } = useTranslation();
  const isEn = (i18n.language || "id").toLowerCase().startsWith("en");

  const isSudo = !getUserIsPending && getUserIsSuccess && Boolean(userData?.is_sudo);
  const adminName = (!getUserIsPending && getUserIsSuccess && userData?.username) || "admin";
  const initials = adminName.slice(0, 2).toUpperCase();

  const {
    isShowingSSHServer,
    isShowingXrayServer,
    isShowingMonitor,
    isShowingCFWorkers,
    isShowingDomain,
    isEditingNodes,
    isShowingNodesUsage,
    isEditingCore,
    isShowingBackup,
    isShowingTelegram,
    isShowingGroups,
    isShowingAdmins,
    openOnlyPage,
    onResetAllUsage,
  } = useDashboard();

  const [openGroups, setOpenGroups] = useState<Record<GroupKey, boolean>>(() => ({
    servers:
      isShowingSSHServer ||
      isShowingXrayServer ||
      isShowingMonitor ||
      isShowingCFWorkers,
    network: isShowingDomain || isEditingNodes || isShowingNodesUsage,
    system: isEditingCore || isShowingBackup || isShowingTelegram || isShowingAdmins,
  }));

  const closeAllGroups = () => {
    setOpenGroups({ servers: false, network: false, system: false });
  };

  const toggleGroup = (key: GroupKey) => {
    if (collapsed) {
      onToggleCollapse();
      setOpenGroups((prev) => ({ ...prev, [key]: true }));
      return;
    }
    setOpenGroups((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const runAction = (fn: () => void) => {
    onCloseMobile();
    fn();
  };

  const isUsersActive =
    !isShowingSSHServer &&
    !isShowingXrayServer &&
    !isShowingMonitor &&
    !isShowingCFWorkers &&
    !isShowingDomain &&
    !isEditingNodes &&
    !isShowingNodesUsage &&
    !isEditingCore &&
    !isShowingBackup &&
    !isShowingTelegram &&
    !isShowingGroups &&
    !isShowingAdmins;

  const subItemBase = {
    as: "button" as const,
    type: "button" as const,
    w: "full",
    h: "35px",
    px: 2.5,
    borderRadius: "8px",
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 2.5,
    fontSize: "13px",
    fontWeight: "500",
    transition: "all 120ms ease-out",
    color: "#4A5065",
    _hover: { bg: "#EEF1F8", color: "#141824" },
    _dark: {
      color: "#B8BBD0",
      _hover: { bg: "#232836", color: "#E4E7F5" },
    },
  };

  const railBtnProps = {
    as: "button" as const,
    type: "button" as const,
    w: "40px",
    h: "40px",
    borderRadius: "8px",
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    color: "#4A5065",
    transition: "all 120ms ease-out",
    _hover: { bg: "#EEF1F8", color: "#141824" },
    _dark: {
      color: "#B8BBD0",
      _hover: { bg: "#232836", color: "#E4E7F5" },
    },
  };

  const sidebarContent = (isMobileDrawer: boolean) => {
    const isRail = !isMobileDrawer && collapsed;

    return (
      <Flex
        direction="column"
        h="full"
        w="full"
        bg="#FFFFFF"
        borderRight="1px solid #D5DAE6"
        _dark={{ bg: "#131722", borderColor: "#262C3D" }}
        userSelect="none"
      >
        {/* Brand Header */}
        <Flex
          h="60px"
          px={isRail ? 0 : 3.5}
          align="center"
          justify={isRail ? "center" : "space-between"}
          gap={2}
          borderBottom="1px solid #D5DAE6"
          _dark={{ borderColor: "#262C3D" }}
          flexShrink={0}
        >
          <Flex
            as="button"
            type="button"
            align="center"
            gap={2.5}
            minW={0}
            textAlign="left"
            cursor="pointer"
            borderRadius="8px"
            transition="opacity 120ms ease"
            _hover={{ opacity: 0.85 }}
            onClick={() => {
              onCloseMobile();
              closeAllGroups();
              openOnlyPage("users");
            }}
          >
            <Flex
              w="34px"
              h="34px"
              borderRadius="9px"
              bgGradient="linear(135deg, #5865F2, #3A46C8)"
              color="#FFFFFF"
              align="center"
              justify="center"
              flexShrink={0}
            >
              <Box as={Logo} w="22px" h="22px" color="#FFFFFF" />
            </Flex>
            {!isRail && (
              <Flex direction="column" minW={0}>
                <Text
                  fontFamily="heading"
                  fontSize="16px"
                  fontWeight="700"
                  lineHeight="1.15"
                  color="#141824"
                  _dark={{ color: "#FFFFFF" }}
                  isTruncated
                >
                  A2vpn
                </Text>
                <Text
                  fontSize="9.5px"
                  fontWeight="600"
                  letterSpacing="0.12em"
                  textTransform="uppercase"
                  color="#687086"
                  _dark={{ color: "#7F849C" }}
                >
                  Admin Panel
                </Text>
              </Flex>
            )}
          </Flex>

          {!isRail && (
            <Box
              as="button"
              type="button"
              aria-label={isMobileDrawer ? "Close navigation" : "Collapse sidebar"}
              onClick={isMobileDrawer ? onCloseMobile : onToggleCollapse}
              w="28px"
              h="28px"
              borderRadius="6px"
              display="inline-flex"
              alignItems="center"
              justifyContent="center"
              color="#687086"
              _hover={{ bg: "#EEF1F8", color: "#141824" }}
              _dark={{
                color: "#7F849C",
                _hover: { bg: "#232836", color: "#E4E7F5" },
              }}
            >
              <MaterialIcon
                name={isMobileDrawer ? "close" : "chevron_left"}
                size={18}
              />
            </Box>
          )}
        </Flex>

        {/* Expand chevron row when in collapsed rail mode */}
        {isRail && (
          <Flex justify="center" pt={2} pb={1}>
            <Tooltip label={isEn ? "Expand sidebar" : "Perlebar sidebar"} placement="right">
              <Box
                as="button"
                type="button"
                aria-label="Expand sidebar"
                onClick={onToggleCollapse}
                w="36px"
                h="28px"
                borderRadius="6px"
                display="inline-flex"
                alignItems="center"
                justifyContent="center"
                color="#687086"
                _hover={{ bg: "#EEF1F8", color: "#141824" }}
                _dark={{
                  color: "#7F849C",
                  _hover: { bg: "#232836", color: "#E4E7F5" },
                }}
              >
                <MaterialIcon name="chevron_right" size={18} />
              </Box>
            </Tooltip>
          </Flex>
        )}

        {/* Navigation Items */}
        <VStack
          as="nav"
          aria-label="Panel navigation"
          flex="1"
          overflowY="auto"
          align={isRail ? "center" : "stretch"}
          spacing={1}
          px={isRail ? 1.5 : 2.5}
          py={3}
        >
          {!isRail && (
            <Text
              fontSize="10px"
              fontWeight="600"
              letterSpacing="0.1em"
              textTransform="uppercase"
              color="#687086"
              _dark={{ color: "#7F849C" }}
              px={2.5}
              pb={1}
            >
              {isEn ? "Main Menu" : "Menu Utama"}
            </Text>
          )}

          {/* Primary: Dashboard */}
          <Tooltip
            label="Dashboard"
            placement="right"
            isDisabled={!isRail}
          >
            <Box
              as="button"
              type="button"
              w={isRail ? "40px" : "full"}
              h="38px"
              px={isRail ? 0 : 2.5}
              borderRadius="8px"
              display="flex"
              alignItems="center"
              justifyContent={isRail ? "center" : "flex-start"}
              gap={2.5}
              position="relative"
              fontSize="13.5px"
              fontWeight="600"
              transition="all 120ms ease-out"
              bg={isUsersActive ? "#EEF1FF" : "transparent"}
              color={isUsersActive ? "#343D9B" : "#4A5065"}
              _hover={{ bg: isUsersActive ? "#E4E8FF" : "#EEF1F8" }}
              _dark={{
                bg: isUsersActive
                  ? "rgba(88, 101, 242, 0.2)"
                  : "transparent",
                color: isUsersActive ? "#FFFFFF" : "#B8BBD0",
                _hover: {
                  bg: isUsersActive ? "rgba(88, 101, 242, 0.28)" : "#232836",
                  color: "#FFFFFF",
                },
              }}
              sx={
                isUsersActive && !isRail
                  ? {
                      "&::before": {
                        content: '""',
                        position: "absolute",
                        left: 0,
                        top: "6px",
                        bottom: "6px",
                        width: "3px",
                        borderRadius: "0 3px 3px 0",
                        bg: "#5865F2",
                        _dark: { bg: "#7C87FF" },
                      },
                    }
                  : undefined
              }
              onClick={() =>
                runAction(() => {
                  closeAllGroups();
                  openOnlyPage("users");
                })
              }
            >
              <Box
                display="inline-flex"
                color={isUsersActive ? "#5865F2" : "inherit"}
                _dark={{ color: isUsersActive ? "#BEC2FF" : "inherit" }}
              >
                <MaterialIcon name="dashboard" size={19} />
              </Box>
              {!isRail && <Text isTruncated>Dashboard</Text>}
            </Box>
          </Tooltip>

          {/* Groups */}
          <Tooltip label={isEn ? "Groups" : "Grup"} placement="right" isDisabled={!isRail}>
            <Box
              as="button"
              type="button"
              w="full"
              h="40px"
              px={isRail ? 0 : 2.5}
              borderRadius="8px"
              display="flex"
              alignItems="center"
              justifyContent={isRail ? "center" : "flex-start"}
              gap={2.5}
              fontSize="13.5px"
              fontWeight={isShowingGroups ? "600" : "500"}
              position="relative"
              transition="all 120ms ease-out"
              bg={isShowingGroups ? "rgba(88, 101, 242, 0.14)" : "transparent"}
              color={isShowingGroups ? "#4338CA" : "#4A5065"}
              _hover={{
                bg: isShowingGroups ? "rgba(88, 101, 242, 0.18)" : "#EEF1F8",
                color: isShowingGroups ? "#4338CA" : "#141824",
              }}
              _dark={{
                bg: isShowingGroups ? "rgba(88, 101, 242, 0.18)" : "transparent",
                color: isShowingGroups ? "#FFFFFF" : "#B8BBD0",
                _hover: {
                  bg: isShowingGroups ? "rgba(88, 101, 242, 0.24)" : "#232836",
                  color: "#FFFFFF",
                },
              }}
              _before={
                isShowingGroups && !isRail
                  ? {
                      content: '""',
                      position: "absolute",
                      left: 0,
                      top: "6px",
                      bottom: "6px",
                      width: "3px",
                      borderRadius: "0 3px 3px 0",
                      bg: "#5865F2",
                      _dark: { bg: "#7C87FF" },
                    }
                  : undefined
              }
              onClick={() => runAction(() => openOnlyPage("groups"))}
            >
              <Box
                display="inline-flex"
                color={isShowingGroups ? "#5865F2" : "inherit"}
                _dark={{ color: isShowingGroups ? "#BEC2FF" : "inherit" }}
              >
                <MaterialIcon name="groups" size={19} />
              </Box>
              {!isRail && <Text isTruncated>{isEn ? "Groups" : "Grup"}</Text>}
            </Box>
          </Tooltip>

          {/* Sudo Admin Groups */}
          {isSudo && !isRail && (
            <>
              {/* Group 1: Servers */}
              <Box pt={1.5}>
                <Box
                  as="button"
                  type="button"
                  w="full"
                  h="34px"
                  px={2.5}
                  borderRadius="8px"
                  display="flex"
                  alignItems="center"
                  justifyContent="space-between"
                  fontSize="12.5px"
                  fontWeight="600"
                  color="#4A5065"
                  _hover={{ bg: "#EEF1F8", color: "#141824" }}
                  _dark={{
                    color: "#B8BBD0",
                    _hover: { bg: "rgba(35, 40, 54, 0.65)", color: "#E4E7F5" },
                  }}
                  onClick={() => toggleGroup("servers")}
                >
                  <Flex align="center" gap={2.5}>
                    <Box display="inline-flex" color="#5865F2" _dark={{ color: "#BEC2FF" }}>
                      <MaterialIcon name="dns" size={18} />
                    </Box>
                    <span>Servers</span>
                  </Flex>
                  <Box
                    display="inline-flex"
                    color="#687086"
                    _dark={{ color: "#7F849C" }}
                    transform={openGroups.servers ? "rotate(0deg)" : "rotate(180deg)"}
                    transition="transform 150ms ease"
                  >
                    <MaterialIcon name="expand_less" size={17} />
                  </Box>
                </Box>

                {openGroups.servers && (
                  <VStack align="stretch" spacing={0.5} pl={3.5} mt={0.5}>
                    <Box
                      {...subItemBase}
                      bg={isShowingSSHServer ? "rgba(88, 101, 242, 0.16)" : undefined}
                      onClick={() => runAction(() => openOnlyPage("ssh"))}
                    >
                      <Flex align="center" gap={2.5}>
                        <MaterialIcon name="terminal" size={17} />
                        <span>{t("header.sshServer")}</span>
                      </Flex>
                      <Box w="7px" h="7px" borderRadius="full" bg="#4EDEA3" />
                    </Box>
                    <Box
                      {...subItemBase}
                      bg={isShowingXrayServer ? "rgba(88, 101, 242, 0.16)" : undefined}
                      onClick={() => runAction(() => openOnlyPage("xray"))}
                    >
                      <Flex align="center" gap={2.5}>
                        <MaterialIcon name="hub" size={17} />
                        <span>{t("header.xrayServer")}</span>
                      </Flex>
                      <Box w="7px" h="7px" borderRadius="full" bg="#4EDEA3" />
                    </Box>
                    <Box
                      {...subItemBase}
                      bg={isShowingMonitor ? "rgba(88, 101, 242, 0.16)" : undefined}
                      onClick={() => runAction(() => openOnlyPage("monitor"))}
                    >
                      <Flex align="center" gap={2.5}>
                        <MaterialIcon name="monitoring" size={17} />
                        <span>Monitor</span>
                      </Flex>
                    </Box>
                    <Box
                      {...subItemBase}
                      bg={isShowingCFWorkers ? "rgba(88, 101, 242, 0.16)" : undefined}
                      onClick={() => runAction(() => openOnlyPage("cf-workers"))}
                    >
                      <Flex align="center" gap={2.5}>
                        <MaterialIcon name="cloud_queue" size={17} />
                        <span>CF Workers</span>
                      </Flex>
                    </Box>
                  </VStack>
                )}
              </Box>

              {/* Group 2: Network */}
              <Box pt={0.5}>
                <Box
                  as="button"
                  type="button"
                  w="full"
                  h="34px"
                  px={2.5}
                  borderRadius="8px"
                  display="flex"
                  alignItems="center"
                  justifyContent="space-between"
                  fontSize="12.5px"
                  fontWeight="600"
                  color="#4A5065"
                  _hover={{ bg: "#EEF1F8", color: "#141824" }}
                  _dark={{
                    color: "#B8BBD0",
                    _hover: { bg: "rgba(35, 40, 54, 0.65)", color: "#E4E7F5" },
                  }}
                  onClick={() => toggleGroup("network")}
                >
                  <Flex align="center" gap={2.5}>
                    <MaterialIcon name="language" size={18} />
                    <span>{isEn ? "Network" : "Jaringan"}</span>
                  </Flex>
                  <Box
                    display="inline-flex"
                    color="#687086"
                    _dark={{ color: "#7F849C" }}
                    transform={openGroups.network ? "rotate(0deg)" : "rotate(180deg)"}
                    transition="transform 150ms ease"
                  >
                    <MaterialIcon name="expand_less" size={17} />
                  </Box>
                </Box>

                {openGroups.network && (
                  <VStack align="stretch" spacing={0.5} pl={3.5} mt={0.5}>
                    <Box
                      {...subItemBase}
                      bg={isShowingDomain ? "rgba(88, 101, 242, 0.16)" : undefined}
                      onClick={() => runAction(() => openOnlyPage("domain"))}
                    >
                      <Flex align="center" gap={2.5}>
                        <MaterialIcon name="verified_user" size={17} />
                        <span>{t("header.domain", { defaultValue: "Domain & SSL" })}</span>
                      </Flex>
                    </Box>
                    <Box
                      {...subItemBase}
                      bg={isEditingNodes ? "rgba(88, 101, 242, 0.16)" : undefined}
                      onClick={() => runAction(() => openOnlyPage("nodes"))}
                    >
                      <Flex align="center" gap={2.5}>
                        <MaterialIcon name="lan" size={17} />
                        <span>{t("header.nodeSettings")}</span>
                      </Flex>
                    </Box>
                    <Box
                      {...subItemBase}
                      bg={isShowingNodesUsage ? "rgba(88, 101, 242, 0.16)" : undefined}
                      onClick={() => runAction(() => openOnlyPage("nodes-usage"))}
                    >
                      <Flex align="center" gap={2.5}>
                        <MaterialIcon name="donut_large" size={17} />
                        <span>{t("header.nodesUsage")}</span>
                      </Flex>
                    </Box>
                  </VStack>
                )}
              </Box>

              {/* Group 3: System */}
              <Box pt={0.5}>
                <Box
                  as="button"
                  type="button"
                  w="full"
                  h="34px"
                  px={2.5}
                  borderRadius="8px"
                  display="flex"
                  alignItems="center"
                  justifyContent="space-between"
                  fontSize="12.5px"
                  fontWeight="600"
                  color="#4A5065"
                  _hover={{ bg: "#EEF1F8", color: "#141824" }}
                  _dark={{
                    color: "#B8BBD0",
                    _hover: { bg: "rgba(35, 40, 54, 0.65)", color: "#E4E7F5" },
                  }}
                  onClick={() => toggleGroup("system")}
                >
                  <Flex align="center" gap={2.5}>
                    <MaterialIcon name="tune" size={18} />
                    <span>{isEn ? "System" : "Sistem"}</span>
                  </Flex>
                  <Box
                    display="inline-flex"
                    color="#687086"
                    _dark={{ color: "#7F849C" }}
                    transform={openGroups.system ? "rotate(0deg)" : "rotate(180deg)"}
                    transition="transform 150ms ease"
                  >
                    <MaterialIcon name="expand_less" size={17} />
                  </Box>
                </Box>

                {openGroups.system && (
                  <VStack align="stretch" spacing={0.5} pl={3.5} mt={0.5}>
                    <Box
                      {...subItemBase}
                      bg={isShowingAdmins ? "rgba(88, 101, 242, 0.16)" : undefined}
                      onClick={() => runAction(() => openOnlyPage("admins"))}
                    >
                      <Flex align="center" gap={2.5}>
                        <MaterialIcon name="admin_panel_settings" size={17} />
                        <span>{isEn ? "Admins" : "Admin"}</span>
                      </Flex>
                    </Box>
                    <Box
                      {...subItemBase}
                      bg={isEditingCore ? "rgba(88, 101, 242, 0.16)" : undefined}
                      onClick={() => runAction(() => openOnlyPage("core"))}
                    >
                      <Flex align="center" gap={2.5}>
                        <MaterialIcon name="settings" size={17} />
                        <span>Core Settings</span>
                      </Flex>
                    </Box>
                    <Box
                      {...subItemBase}
                      bg={isShowingBackup ? "rgba(88, 101, 242, 0.16)" : undefined}
                      onClick={() => runAction(() => openOnlyPage("backup"))}
                    >
                      <Flex align="center" gap={2.5}>
                        <MaterialIcon name="backup" size={17} />
                        <span>{t("header.backup", { defaultValue: "Backup" })}</span>
                      </Flex>
                    </Box>
                    <Box
                      {...subItemBase}
                      bg={isShowingTelegram ? "rgba(88, 101, 242, 0.16)" : undefined}
                      onClick={() => runAction(() => openOnlyPage("telegram"))}
                    >
                      <Flex align="center" gap={2.5}>
                        <MaterialIcon name="send" size={17} />
                        <span>{t("header.telegram", { defaultValue: "Telegram" })}</span>
                      </Flex>
                    </Box>
                    <Box
                      {...subItemBase}
                      color="#B91C1C"
                      _hover={{ bg: "#FEE2E2", color: "#991B1B" }}
                      _dark={{
                        color: "#FFB4AB",
                        _hover: { bg: "rgba(147, 0, 10, 0.45)", color: "#FFDAD6" },
                      }}
                      onClick={() => runAction(() => onResetAllUsage(true))}
                    >
                      <Flex align="center" gap={2.5}>
                        <MaterialIcon name="restart_alt" size={17} />
                        <span>{t("resetAllUsage")}</span>
                      </Flex>
                    </Box>
                  </VStack>
                )}
              </Box>
            </>
          )}

          {/* Collapsed Icon Rail Quick Actions */}
          {isSudo && isRail && (
            <VStack
              spacing={1}
              pt={2}
              mt={1}
              borderTop="1px solid #D5DAE6"
              _dark={{ borderColor: "#262C3D" }}
            >
              <Tooltip label={t("header.sshServer")} placement="right">
                <Box
                  {...railBtnProps}
                  onClick={() => runAction(() => openOnlyPage("ssh"))}
                >
                  <MaterialIcon name="terminal" size={19} />
                </Box>
              </Tooltip>
              <Tooltip label={t("header.xrayServer")} placement="right">
                <Box
                  {...railBtnProps}
                  onClick={() => runAction(() => openOnlyPage("xray"))}
                >
                  <MaterialIcon name="hub" size={19} />
                </Box>
              </Tooltip>
              <Tooltip label="Monitor" placement="right">
                <Box
                  {...railBtnProps}
                  onClick={() => runAction(() => openOnlyPage("monitor"))}
                >
                  <MaterialIcon name="monitoring" size={19} />
                </Box>
              </Tooltip>
              <Tooltip label="CF Workers" placement="right">
                <Box
                  {...railBtnProps}
                  onClick={() => runAction(() => openOnlyPage("cf-workers"))}
                >
                  <MaterialIcon name="cloud_queue" size={19} />
                </Box>
              </Tooltip>
              <Tooltip label={t("header.domain", { defaultValue: "Domain & SSL" })} placement="right">
                <Box
                  {...railBtnProps}
                  onClick={() => runAction(() => openOnlyPage("domain"))}
                >
                  <MaterialIcon name="verified_user" size={19} />
                </Box>
              </Tooltip>
              <Tooltip label={t("header.nodeSettings")} placement="right">
                <Box
                  {...railBtnProps}
                  onClick={() => runAction(() => openOnlyPage("nodes"))}
                >
                  <MaterialIcon name="lan" size={19} />
                </Box>
              </Tooltip>
              <Tooltip label={t("header.backup", { defaultValue: "Backup" })} placement="right">
                <Box
                  {...railBtnProps}
                  onClick={() => runAction(() => openOnlyPage("backup"))}
                >
                  <MaterialIcon name="backup" size={19} />
                </Box>
              </Tooltip>
              <Tooltip label={t("header.telegram", { defaultValue: "Telegram" })} placement="right">
                <Box
                  {...railBtnProps}
                  onClick={() => runAction(() => openOnlyPage("telegram"))}
                >
                  <MaterialIcon name="send" size={19} />
                </Box>
              </Tooltip>
              <Tooltip label="Admins" placement="right">
                <Box
                  {...railBtnProps}
                  onClick={() => runAction(() => openOnlyPage("admins"))}
                >
                  <MaterialIcon name="admin_panel_settings" size={19} />
                </Box>
              </Tooltip>
              <Tooltip label="Core Settings" placement="right">
                <Box
                  {...railBtnProps}
                  onClick={() => runAction(() => openOnlyPage("core"))}
                >
                  <MaterialIcon name="settings" size={19} />
                </Box>
              </Tooltip>
            </VStack>
          )}
        </VStack>

        {/* Bottom Admin Profile + Logout */}
        <Box
          p={2.5}
          borderTop="1px solid #D5DAE6"
          _dark={{ borderColor: "#262C3D" }}
          flexShrink={0}
        >
          {isRail ? (
            <VStack spacing={1.5}>
              <Tooltip label={`${adminName} (${isSudo ? "Sudo Admin" : "Admin"})`} placement="right">
                <Flex
                  w="34px"
                  h="34px"
                  borderRadius="full"
                  bg="#EEF1FF"
                  color="#4338CA"
                  _dark={{ bg: "#3F447D", color: "#BEC2FF" }}
                  fontSize="11px"
                  fontWeight="700"
                  align="center"
                  justify="center"
                >
                  {initials}
                </Flex>
              </Tooltip>
              <Tooltip label={t("header.logout")} placement="right">
                <Box
                  as="button"
                  type="button"
                  aria-label="Log out"
                  w="34px"
                  h="34px"
                  borderRadius="8px"
                  display="inline-flex"
                  alignItems="center"
                  justifyContent="center"
                  color="#B91C1C"
                  _hover={{ bg: "#FEE2E2", color: "#991B1B" }}
                  _dark={{
                    color: "#FFB4AB",
                    _hover: { bg: "#93000A", color: "#FFDAD6" },
                  }}
                  onClick={() => runAction(() => navigate("/login"))}
                >
                  <MaterialIcon name="logout" size={18} />
                </Box>
              </Tooltip>
            </VStack>
          ) : (
            <Flex
              p={2}
              borderRadius="10px"
              bg="#F7F8FC"
              border="1px solid #D5DAE6"
              _dark={{ bg: "#161A25", borderColor: "#262C3D" }}
              align="center"
              justify="space-between"
              gap={2}
            >
              <Flex
            as="button"
            type="button"
            align="center"
            gap={2.5}
            minW={0}
            textAlign="left"
            cursor="pointer"
            borderRadius="8px"
            transition="opacity 120ms ease"
            _hover={{ opacity: 0.85 }}
            onClick={() => {
              onCloseMobile();
              closeAllGroups();
              openOnlyPage("users");
            }}
          >
                <Flex
                  w="32px"
                  h="32px"
                  borderRadius="full"
                  bg="#EEF1FF"
                  color="#4338CA"
                  _dark={{ bg: "#3F447D", color: "#BEC2FF" }}
                  fontSize="11px"
                  fontWeight="700"
                  align="center"
                  justify="center"
                  flexShrink={0}
                >
                  {initials}
                </Flex>
                <Flex direction="column" minW={0}>
                  <Text
                    fontSize="13px"
                    fontWeight="600"
                    color="#141824"
                    _dark={{ color: "#E4E7F5" }}
                    isTruncated
                  >
                    {adminName}
                  </Text>
                  <Text
                    fontSize="11px"
                    color="#687086"
                    _dark={{ color: "#7F849C" }}
                    isTruncated
                  >
                    {isSudo ? "Sudo Admin" : "Admin"}
                  </Text>
                </Flex>
              </Flex>

              <Tooltip label={t("header.logout")} placement="top">
                <Box
                  as="button"
                  type="button"
                  aria-label="Log out"
                  w="30px"
                  h="30px"
                  borderRadius="7px"
                  display="inline-flex"
                  alignItems="center"
                  justifyContent="center"
                  flexShrink={0}
                  color="#B91C1C"
                  _hover={{ bg: "#FEE2E2", color: "#991B1B" }}
                  _dark={{
                    color: "#FFB4AB",
                    _hover: { bg: "#93000A", color: "#FFDAD6" },
                  }}
                  onClick={() => runAction(() => navigate("/login"))}
                >
                  <MaterialIcon name="logout" size={17} />
                </Box>
              </Tooltip>
            </Flex>
          )}
        </Box>
      </Flex>
    );
  };

  return (
    <>
      {/* Desktop Sticky Collapsible Sidebar */}
      <Box
        as="aside"
        display={{ base: "none", lg: "block" }}
        position="sticky"
        top={0}
        h="100vh"
        w={collapsed ? "66px" : "240px"}
        flexShrink={0}
        transition="width 200ms cubic-bezier(0.2, 0, 0, 1)"
        zIndex={30}
      >
        {sidebarContent(false)}
      </Box>

      {/* Mobile Slide-over Drawer */}
      {mobileOpen && (
        <Box
          display={{ base: "block", lg: "none" }}
          position="fixed"
          inset={0}
          bg="blackAlpha.600"
          backdropFilter="blur(4px)"
          zIndex={1399}
          onClick={onCloseMobile}
        />
      )}
      <Box
        as="aside"
        display={{ base: "block", lg: "none" }}
        position="fixed"
        top={0}
        bottom={0}
        left={0}
        w="256px"
        zIndex={1400}
        transform={mobileOpen ? "translateX(0)" : "translateX(-100%)"}
        transition="transform 200ms cubic-bezier(0.2, 0, 0, 1)"
        boxShadow={mobileOpen ? "0 16px 40px rgba(0, 0, 0, 0.5)" : "none"}
      >
        {sidebarContent(true)}
      </Box>
    </>
  );
};
