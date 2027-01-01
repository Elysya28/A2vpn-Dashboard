import {
  Alert,
  AlertDescription,
  AlertIcon,
  Box,
  Button,
  Flex,
  FormControl,
  FormLabel,
  HStack,
  Input,
  InputGroup,
  InputRightElement,
  Menu,
  MenuButton,
  MenuDivider,
  MenuItem,
  MenuList,
  Modal,
  ModalBody,
  ModalCloseButton,
  ModalContent,
  ModalFooter,
  ModalHeader,
  ModalOverlay,
  Text,
  useColorMode,
  useDisclosure,
  useToast,
  VStack,
} from "@chakra-ui/react";
import { useDashboard } from "contexts/DashboardContext";
import differenceInDays from "date-fns/differenceInDays";
import isValid from "date-fns/isValid";
import useGetUser from "hooks/useGetUser";
import { FC, ReactNode, useState } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";
import { fetch } from "service/http";
import { updateThemeColor } from "utils/themeColor";
import { Language } from "./Language";
import { MaterialIcon } from "./MaterialIcon";

type HeaderProps = {
  actions?: ReactNode;
  onOpenMobileMenu?: () => void;
};

const NOTIFICATION_KEY = "a2vpn-menu-notification";
const LEGACY_NOTIFICATION_KEY = "marzban-menu-notification";

export const shouldShowDonation = (): boolean => {
  const date =
    localStorage.getItem(NOTIFICATION_KEY) ||
    localStorage.getItem(LEGACY_NOTIFICATION_KEY);
  if (!date) return true;
  try {
    if (date && isValid(parseInt(date))) {
      if (differenceInDays(new Date(), new Date(parseInt(date))) >= 7)
        return true;
      return false;
    }
    return true;
  } catch (err) {
    return true;
  }
};

const topIconBtnProps = {
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
  w: "36px",
  h: "36px",
  borderRadius: "8px",
  bg: "#F7F8FC",
  border: "1px solid #D5DAE6",
  color: "#4A5065",
  cursor: "pointer",
  transition: "all 120ms ease-out",
  _hover: { bg: "#EEF1F8", color: "#141824" },
  _focusVisible: {
    outline: "none",
    boxShadow: "0 0 0 2px #BEC2FF",
  },
  _dark: {
    bg: "#1B1F2A",
    borderColor: "#32384A",
    color: "#C6C5D7",
    _hover: { bg: "#262A35", color: "#DFE2F1" },
  },
};

export const Header: FC<HeaderProps> = ({ onOpenMobileMenu }) => {
  const { userData, getUserIsSuccess, getUserIsPending } = useGetUser();
  const isSudo =
    !getUserIsPending && getUserIsSuccess && Boolean(userData?.is_sudo);
  const adminName =
    (!getUserIsPending && getUserIsSuccess && userData?.username) || "admin";
  const initials = adminName.slice(0, 2).toUpperCase();
  const { t, i18n } = useTranslation();
  const isEn = (i18n.language || "id").toLowerCase().startsWith("en");
  const L = (idText: string, enText: string) => (isEn ? enText : idText);
  const { colorMode, toggleColorMode } = useColorMode();
  const navigate = useNavigate();
  const toast = useToast();
  const {
    isOpen: isPwdOpen,
    onOpen: onPwdOpen,
    onClose: onPwdClose,
  } = useDisclosure();
  const [curPwd, setCurPwd] = useState("");
  const [newPwd, setNewPwd] = useState("");
  const [confirmPwd, setConfirmPwd] = useState("");
  const [showPwd, setShowPwd] = useState(false);
  const [pwdError, setPwdError] = useState("");
  const [pwdSaving, setPwdSaving] = useState(false);

  const openChangePassword = () => {
    setCurPwd("");
    setNewPwd("");
    setConfirmPwd("");
    setPwdError("");
    setShowPwd(false);
    onPwdOpen();
  };

  const handleChangePassword = async () => {
    setPwdError("");
    if (!curPwd || !newPwd || !confirmPwd) {
      setPwdError(L("Semua kolom wajib diisi.", "All fields are required."));
      return;
    }
    if (!newPwd.trim()) {
      setPwdError(
        L("Password baru tidak boleh kosong.", "New password cannot be empty.")
      );
      return;
    }
    if (newPwd !== confirmPwd) {
      setPwdError(
        L("Konfirmasi password baru tidak cocok.", "New password confirmation does not match.")
      );
      return;
    }
    setPwdSaving(true);
    try {
      await fetch("/admin/password", {
        method: "POST",
        body: { current_password: curPwd, new_password: newPwd },
      });
      toast({
        title: L("Password berhasil diubah", "Password updated successfully"),
        status: "success",
        duration: 3500,
        isClosable: true,
        position: "top",
      });
      onPwdClose();
    } catch (err: any) {
      const detail = err?.response?._data?.detail || err?.data?.detail;
      setPwdError(
        detail === "Current password is incorrect"
          ? L("Password saat ini salah.", "Current password is incorrect.")
          : detail || L("Gagal mengubah password.", "Failed to update password.")
      );
    } finally {
      setPwdSaving(false);
    }
  };

  const {
    isShowingSSHServer,
    isShowingXrayServer,
    isShowingMonitor,
    isShowingCFWorkers,
    isShowingGroups,
    isShowingAdmins,
    isShowingDomain,
    isEditingNodes,
    isShowingNodesUsage,
    isEditingCore,
    isShowingBackup,
    isShowingTelegram,
    openOnlyPage,
  } = useDashboard();

  const pageMeta = (() => {
    if (isShowingSSHServer) return { section: "Servers", title: t("header.sshServer") };
    if (isShowingXrayServer) return { section: "Servers", title: t("header.xrayServer") };
    if (isShowingMonitor) return { section: "Servers", title: "Monitor" };
    if (isShowingCFWorkers) return { section: "Servers", title: "CF Workers" };
    if (isShowingGroups) return { section: "Main Menu", title: "Groups" };
    if (isShowingAdmins) return { section: "System", title: "Admins" };
    if (isShowingDomain) return { section: isEn ? "Network" : "Jaringan", title: t("header.domain", { defaultValue: "Domain & SSL" }) };
    if (isEditingNodes) return { section: isEn ? "Network" : "Jaringan", title: t("header.nodeSettings") };
    if (isShowingNodesUsage) return { section: isEn ? "Network" : "Jaringan", title: t("header.nodesUsage") };
    if (isEditingCore) return { section: isEn ? "System" : "Sistem", title: t("core.title") };
    if (isShowingBackup) return { section: isEn ? "System" : "Sistem", title: t("header.backup", { defaultValue: "Backup" }) };
    if (isShowingTelegram) return { section: isEn ? "System" : "Sistem", title: t("header.telegram", { defaultValue: "Telegram" }) };
    return { section: isEn ? "Main Menu" : "Menu Utama", title: "Dashboard" };
  })();

  return (
    <Flex
      as="header"
      position="sticky"
      top={0}
      zIndex={20}
      h="60px"
      px={{ base: 4, lg: 6 }}
      alignItems="center"
      justifyContent="space-between"
      gap={4}
      w="full"
      bg="#FFFFFF"
      borderBottom="1px solid #D5DAE6"
      _dark={{ bg: "#131722", borderColor: "#262C3D" }}
      flexShrink={0}
    >
      {/* Left: Mobile Drawer Button + Dynamic Section Breadcrumb */}
      <Flex alignItems="center" gap={3} minW={0}>
        <Box
          as="button"
          type="button"
          aria-label="Open navigation menu"
          onClick={onOpenMobileMenu}
          {...topIconBtnProps}
          display={{ base: "inline-flex", lg: "none" }}
        >
          <MaterialIcon name="menu" size={20} />
        </Box>

        <Flex direction="column" minW={0}>
          <Text
            fontSize="10px"
            fontWeight="700"
            letterSpacing="0.12em"
            textTransform="uppercase"
            color="#687086"
            _dark={{ color: "#7F849C" }}
            lineHeight="1.2"
          >
            {pageMeta.section}
          </Text>
          <Text
            as="h1"
            fontFamily="heading"
            fontSize="16px"
            lineHeight="1.25"
            fontWeight="700"
            color="#141824"
            _dark={{ color: "#E4E7F5" }}
            isTruncated
          >
            {pageMeta.title}
          </Text>
        </Flex>
      </Flex>

      {/* Right: Theme Toggle + Language Switcher + Admin Pill */}
      <HStack spacing={2.5}>
        <Box
          as="button"
          type="button"
          aria-label="Toggle theme"
          onClick={() => {
            updateThemeColor(colorMode === "dark" ? "light" : "dark");
            toggleColorMode();
          }}
          {...topIconBtnProps}
        >
          <MaterialIcon
            name={colorMode === "dark" ? "light_mode" : "dark_mode"}
            size={18}
          />
        </Box>

        <Language />

        <Menu placement="bottom-end" isLazy>
          <MenuButton
            as={Box}
            role="button"
            tabIndex={0}
            aria-label="Admin menu"
            h="36px"
            pl="6px"
            pr="10px"
            borderRadius="full"
            bg="#F7F8FC"
            border="1px solid #D5DAE6"
            color="#141824"
            cursor="pointer"
            transition="all 120ms ease-out"
            _hover={{ bg: "#EEF1F8" }}
            _dark={{
              bg: "#1B1F2A",
              borderColor: "#32384A",
              color: "#E4E7F5",
              _hover: { bg: "#262A35" },
            }}
            sx={{
              "& > span": {
                display: "flex",
                alignItems: "center",
                gap: "8px",
                height: "100%",
              },
            }}
          >
            <Flex
              w="24px"
              h="24px"
              borderRadius="full"
              bg="#EEF1FF"
              color="#4338CA"
              _dark={{ bg: "#3F447D", color: "#BEC2FF" }}
              fontSize="10px"
              fontWeight="700"
              align="center"
              justify="center"
              flexShrink={0}
            >
              {initials}
            </Flex>
            <Text
              display={{ base: "none", sm: "inline" }}
              fontSize="13px"
              fontWeight="600"
              maxW="120px"
              isTruncated
            >
              {adminName}
            </Text>
            <Box
              display="inline-flex"
              color="#687086"
              _dark={{ color: "#7F849C" }}
            >
              <MaterialIcon name="expand_more" size={16} />
            </Box>
          </MenuButton>

          <MenuList
            minW="196px"
            zIndex={9999}
            py={1.5}
            bg="#FFFFFF"
            borderColor="#D5DAE6"
            borderRadius="12px"
            boxShadow="0 12px 32px rgba(20, 24, 36, 0.14)"
            _dark={{
              bg: "#1B1F2A",
              borderColor: "#32384A",
              boxShadow: "0 12px 32px rgba(0, 0, 0, 0.5)",
            }}
          >
            <Box px={3.5} py={2}>
              <Text
                fontSize="13px"
                fontWeight="600"
                color="#141824"
                _dark={{ color: "#E4E7F5" }}
              >
                {adminName}
              </Text>
              <Text
                fontSize="11px"
                color="#687086"
                _dark={{ color: "#7F849C" }}
              >
                {isSudo ? "Sudo Admin" : "Admin"}
              </Text>
            </Box>

            {isSudo && (
              <>
                <MenuDivider borderColor="#D5DAE6" _dark={{ borderColor: "#262C3D" }} />
                <MenuItem
                  fontSize="13px"
                  fontWeight="500"
                  bg="transparent"
                  _hover={{ bg: "#EEF1F8" }}
                  _focus={{ bg: "#EEF1F8" }}
                  _dark={{
                    bg: "transparent",
                    color: "#DFE2F1",
                    _hover: { bg: "#262B3A", color: "#FFFFFF" },
                    _focus: { bg: "#262B3A", color: "#FFFFFF" },
                  }}
                  icon={<MaterialIcon name="backup" size={17} />}
                  onClick={() => openOnlyPage("backup")}
                >
                  {t("header.backup", { defaultValue: "Backup" })}
                </MenuItem>
                <MenuItem
                  fontSize="13px"
                  fontWeight="500"
                  bg="transparent"
                  _hover={{ bg: "#EEF1F8" }}
                  _focus={{ bg: "#EEF1F8" }}
                  _dark={{
                    bg: "transparent",
                    color: "#DFE2F1",
                    _hover: { bg: "#262B3A", color: "#FFFFFF" },
                    _focus: { bg: "#262B3A", color: "#FFFFFF" },
                  }}
                  icon={<MaterialIcon name="send" size={17} />}
                  onClick={() => openOnlyPage("telegram")}
                >
                  {t("header.telegram", { defaultValue: "Telegram" })}
                </MenuItem>
              </>
            )}

            <MenuDivider borderColor="#D5DAE6" _dark={{ borderColor: "#262C3D" }} />
            <MenuItem
              fontSize="13px"
              fontWeight="500"
              bg="transparent"
              _hover={{ bg: "#EEF1F8" }}
              _focus={{ bg: "#EEF1F8" }}
              _dark={{
                bg: "transparent",
                color: "#DFE2F1",
                _hover: { bg: "#262B3A", color: "#FFFFFF" },
                _focus: { bg: "#262B3A", color: "#FFFFFF" },
              }}
              icon={<MaterialIcon name="key" size={17} />}
              onClick={openChangePassword}
            >
              {L("Ubah Password", "Change Password")}
            </MenuItem>
            <MenuItem
              fontSize="13px"
              fontWeight="600"
              bg="transparent"
              color="#B91C1C"
              _hover={{ bg: "#FEE2E2", color: "#991B1B" }}
              _focus={{ bg: "#FEE2E2", color: "#991B1B" }}
              _dark={{
                bg: "transparent",
                color: "#FFB4AB",
                _hover: { bg: "#93000A", color: "#FFDAD6" },
                _focus: { bg: "#93000A", color: "#FFDAD6" },
              }}
              icon={<MaterialIcon name="logout" size={17} />}
              onClick={() => navigate("/login")}
            >
              {t("header.logout")}
            </MenuItem>
          </MenuList>
        </Menu>
      </HStack>

      {/* Change Admin Password Modal */}
      <Modal isOpen={isPwdOpen} onClose={onPwdClose} isCentered size="md">
        <ModalOverlay bg="blackAlpha.600" backdropFilter="blur(2px)" />
        <ModalContent
          mx={3}
          borderRadius="14px"
          bg="#FFFFFF"
          border="1px solid #D5DAE6"
          _dark={{ bg: "#1B1F2A", borderColor: "#32384A" }}
        >
          <ModalHeader fontFamily="heading" fontSize="17px" fontWeight="700" pb={2}>
            <HStack spacing={2.5}>
              <Flex
                w="32px"
                h="32px"
                borderRadius="8px"
                align="center"
                justify="center"
                bg="#EEF1FF"
                color="#4338CA"
                _dark={{ bg: "#3F447D", color: "#BEC2FF" }}
              >
                <MaterialIcon name="key" size={18} />
              </Flex>
              <Text>{L("Ubah Password Admin", "Change Admin Password")}</Text>
            </HStack>
          </ModalHeader>
          <ModalCloseButton top={3.5} right={3.5} />
          <ModalBody pb={4}>
            <VStack align="stretch" spacing={3.5}>
              <FormControl>
                <FormLabel fontSize="12px" fontWeight="600" mb={1}>
                  {L("Password Saat Ini", "Current Password")}
                </FormLabel>
                <Input
                  type={showPwd ? "text" : "password"}
                  h="38px"
                  fontSize="13.5px"
                  borderRadius="8px"
                  value={curPwd}
                  onChange={(e) => setCurPwd(e.target.value)}
                  placeholder="••••••••"
                  autoComplete="current-password"
                  bg="#F7F8FC"
                  borderColor="#D5DAE6"
                  _dark={{ bg: "#12151E", borderColor: "#32384A" }}
                />
              </FormControl>

              <FormControl>
                <FormLabel fontSize="12px" fontWeight="600" mb={1}>
                  {L("Password Baru", "New Password")}
                </FormLabel>
                <InputGroup>
                  <Input
                    type={showPwd ? "text" : "password"}
                    h="38px"
                    fontSize="13.5px"
                    borderRadius="8px"
                    pr="40px"
                    value={newPwd}
                    onChange={(e) => setNewPwd(e.target.value)}
                    placeholder={L("Masukkan password baru", "Enter new password")}
                    autoComplete="new-password"
                    bg="#F7F8FC"
                    borderColor="#D5DAE6"
                    _dark={{ bg: "#12151E", borderColor: "#32384A" }}
                  />
                  <InputRightElement h="38px">
                    <Box
                      as="button"
                      type="button"
                      onClick={() => setShowPwd((v) => !v)}
                      color="#8F8FA0"
                      _hover={{ color: "#141824" }}
                      _dark={{ _hover: { color: "#FFFFFF" } }}
                    >
                      <MaterialIcon name={showPwd ? "visibility_off" : "visibility"} size={17} />
                    </Box>
                  </InputRightElement>
                </InputGroup>
              </FormControl>

              <FormControl>
                <FormLabel fontSize="12px" fontWeight="600" mb={1}>
                  {L("Konfirmasi Password Baru", "Confirm New Password")}
                </FormLabel>
                <Input
                  type={showPwd ? "text" : "password"}
                  h="38px"
                  fontSize="13.5px"
                  borderRadius="8px"
                  value={confirmPwd}
                  onChange={(e) => setConfirmPwd(e.target.value)}
                  placeholder={L("Ulangi password baru", "Repeat new password")}
                  autoComplete="new-password"
                  bg="#F7F8FC"
                  borderColor="#D5DAE6"
                  _dark={{ bg: "#12151E", borderColor: "#32384A" }}
                />
              </FormControl>

              {pwdError && (
                <Alert status="error" borderRadius="8px" fontSize="12.5px" py={2}>
                  <AlertIcon />
                  <AlertDescription>{pwdError}</AlertDescription>
                </Alert>
              )}
            </VStack>
          </ModalBody>
          <ModalFooter gap={2} pt={1}>
            <Button
              size="sm"
              h="36px"
              px={4}
              borderRadius="8px"
              variant="ghost"
              onClick={onPwdClose}
            >
              {L("Batal", "Cancel")}
            </Button>
            <Button
              size="sm"
              h="36px"
              px={4}
              borderRadius="8px"
              bg="#5865F2"
              color="#FFFFFF"
              _hover={{ bg: "#4752C4" }}
              isLoading={pwdSaving}
              onClick={handleChangePassword}
            >
              {L("Simpan Password", "Save Password")}
            </Button>
          </ModalFooter>
        </ModalContent>
      </Modal>
    </Flex>
  );
};
