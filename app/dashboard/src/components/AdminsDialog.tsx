import { PagePanel, PagePanelBody } from "./PagePanel";
import {
  Badge,
  Box,
  Button,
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
  Switch,
  Text,
  Tooltip,
  VStack,
  useColorMode,
  useDisclosure,
  useToast,
} from "@chakra-ui/react";
import { useDashboard } from "contexts/DashboardContext";
import useGetUser from "hooks/useGetUser";
import { FC, useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { fetch } from "service/http";
import { formatBytes } from "utils/formatByte";
import { MaterialIcon } from "./MaterialIcon";

type AdminItem = {
  username: string;
  is_sudo: boolean;
  telegram_id?: number | null;
  discord_webhook?: string | null;
  users_usage?: number | null;
};

export const AdminsDialog: FC = () => {
  const { isShowingAdmins } = useDashboard();
  const { userData: currentAdmin } = useGetUser();
  const { colorMode } = useColorMode();
  const { i18n } = useTranslation();
  const isEn = (i18n.language || "en").startsWith("en");
  const isDark = colorMode === "dark";
  const toast = useToast();

  const [admins, setAdmins] = useState<AdminItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [confirmDeleteUser, setConfirmDeleteUser] = useState<string | null>(null);
  const [busyUser, setBusyUser] = useState<string | null>(null);

  // Create / Edit modal state
  const { isOpen, onOpen, onClose } = useDisclosure();
  const [editingAdmin, setEditingAdmin] = useState<AdminItem | null>(null);
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [isSudo, setIsSudo] = useState(false);
  const [telegramId, setTelegramId] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [saving, setSaving] = useState(false);

  const cardBg = isDark ? "#171B26" : "#FFFFFF";
  const cardBorder = isDark ? "#282E40" : "#E2E8F0";
  const subBg = isDark ? "#111520" : "#F8FAFC";
  const textPrimary = isDark ? "#F1F5F9" : "#0F172A";
  const textMuted = isDark ? "#94A3B8" : "#64748B";

  const loadAdmins = useCallback(async () => {
    setLoading(true);
    try {
      const res = (await fetch("/admins")) as AdminItem[];
      setAdmins(Array.isArray(res) ? res : []);
    } catch (err: any) {
      toast({
        title: isEn ? "Failed to load admins" : "Gagal memuat daftar admin",
        description: err?.data?.detail || err?.message,
        status: "error",
        duration: 4000,
        isClosable: true,
      });
    } finally {
      setLoading(false);
    }
  }, [toast, isEn]);

  useEffect(() => {
    if (!isShowingAdmins) return;
    loadAdmins();
  }, [isShowingAdmins, loadAdmins]);

  const openCreateModal = () => {
    setEditingAdmin(null);
    setUsername("");
    setPassword("");
    setIsSudo(false);
    setTelegramId("");
    setShowPassword(false);
    onOpen();
  };

  const openEditModal = (item: AdminItem) => {
    setEditingAdmin(item);
    setUsername(item.username);
    setPassword("");
    setIsSudo(Boolean(item.is_sudo));
    setTelegramId(item.telegram_id ? String(item.telegram_id) : "");
    setShowPassword(false);
    onOpen();
  };

  const handleSave = async () => {
    const cleanUser = username.trim();
    const cleanPass = password.trim();
    const parsedTg = telegramId.trim() ? parseInt(telegramId.trim(), 10) : null;

    if (!editingAdmin) {
      if (cleanUser.length < 3) {
        toast({
          title: isEn
            ? "Username must be at least 3 characters"
            : "Username minimal 3 karakter",
          status: "warning",
          duration: 3000,
          isClosable: true,
        });
        return;
      }
      if (!cleanPass) {
        toast({
          title: isEn
            ? "Password is required"
            : "Password wajib diisi",
          status: "warning",
          duration: 3000,
          isClosable: true,
        });
        return;
      }
    }

    setSaving(true);
    try {
      if (!editingAdmin) {
        await fetch("/admin", {
          method: "POST",
          body: {
            username: cleanUser,
            password: cleanPass,
            is_sudo: isSudo,
            telegram_id: Number.isFinite(parsedTg) ? parsedTg : null,
          },
        });
        toast({
          title: isEn ? "Admin created" : "Admin baru berhasil dibuat",
          description: cleanUser,
          status: "success",
          duration: 3000,
          isClosable: true,
        });
      } else {
        const body: Record<string, any> = {
          is_sudo: isSudo,
          telegram_id: Number.isFinite(parsedTg) ? parsedTg : null,
        };
        if (cleanPass) body.password = cleanPass;
        await fetch(`/admin/${encodeURIComponent(editingAdmin.username)}`, {
          method: "PUT",
          body,
        });
        toast({
          title: isEn ? "Admin updated" : "Data admin diperbarui",
          description: editingAdmin.username,
          status: "success",
          duration: 3000,
          isClosable: true,
        });
      }
      onClose();
      loadAdmins();
    } catch (err: any) {
      toast({
        title: isEn ? "Failed to save admin" : "Gagal menyimpan admin",
        description: err?.data?.detail || err?.message,
        status: "error",
        duration: 4500,
        isClosable: true,
      });
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (uname: string) => {
    setBusyUser(uname);
    try {
      await fetch(`/admin/${encodeURIComponent(uname)}`, { method: "DELETE" });
      toast({
        title: isEn ? "Admin deleted" : "Admin dihapus",
        description: uname,
        status: "info",
        duration: 2500,
        isClosable: true,
      });
      setConfirmDeleteUser(null);
      loadAdmins();
    } catch (err: any) {
      toast({
        title: isEn ? "Failed to delete admin" : "Gagal menghapus admin",
        description: err?.data?.detail || err?.message,
        status: "error",
        duration: 4500,
        isClosable: true,
      });
    } finally {
      setBusyUser(null);
    }
  };

  const handleResetUsage = async (uname: string) => {
    setBusyUser(uname);
    try {
      await fetch(`/admin/${encodeURIComponent(uname)}/usage/reset`, {
        method: "POST",
      });
      toast({
        title: isEn ? "Admin usage reset" : "Trafik admin direset",
        description: uname,
        status: "success",
        duration: 2500,
        isClosable: true,
      });
      loadAdmins();
    } catch (err: any) {
      toast({
        title: isEn ? "Failed to reset usage" : "Gagal mereset trafik",
        description: err?.data?.detail || err?.message,
        status: "error",
        duration: 4000,
        isClosable: true,
      });
    } finally {
      setBusyUser(null);
    }
  };

  const sudoCount = admins.filter((a) => a.is_sudo).length;

  return (
    <PagePanel isOpen={isShowingAdmins}>
      <PagePanelBody>
        <VStack align="stretch" spacing={4} w="full">
          {/* Header */}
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
                bg="rgba(88, 101, 242, 0.14)"
                color="#5865F2"
                align="center"
                justify="center"
                flexShrink={0}
              >
                <MaterialIcon name="admin_panel_settings" size={22} />
              </Flex>
              <Box>
                <HStack spacing={2}>
                  <Text fontSize="18px" fontWeight="700" color={textPrimary}>
                    {isEn ? "Admins" : "Kelola Admin"}
                  </Text>
                  <Badge
                    px={2}
                    py={0.5}
                    borderRadius="full"
                    fontSize="11px"
                    bg="rgba(88, 101, 242, 0.14)"
                    color="#818CF8"
                    textTransform="none"
                  >
                    {admins.length} {isEn ? "total" : "akun"} • {sudoCount} Sudo
                  </Badge>
                </HStack>
                <Text fontSize="12px" color={textMuted}>
                  {isEn
                    ? "Create and manage panel administrators and reseller accounts."
                    : "Buat dan kelola akun Sudo Admin serta Admin/Reseller panel."}
                </Text>
              </Box>
            </HStack>

            <Flex gap={2} flexWrap="wrap">
              <Button
                size="sm"
                h="34px"
                variant="outline"
                borderColor={cardBorder}
                bg={cardBg}
                color={textPrimary}
                fontSize="12px"
                isLoading={loading}
                leftIcon={<MaterialIcon name="refresh" size={16} />}
                onClick={loadAdmins}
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
                leftIcon={<MaterialIcon name="person_add" size={16} />}
                onClick={openCreateModal}
              >
                {isEn ? "Add Admin" : "Tambah Admin"}
              </Button>
            </Flex>
          </Flex>

          {loading && admins.length === 0 ? (
            <Flex
              py={12}
              justify="center"
              align="center"
              bg={cardBg}
              borderRadius="14px"
              border="1px solid"
              borderColor={cardBorder}
            >
              <Spinner size="sm" color="#5865F2" />
            </Flex>
          ) : (
            <SimpleGrid columns={{ base: 1, md: 2, xl: 3 }} spacing={4}>
              {admins.map((item) => {
                const isMe = currentAdmin?.username === item.username;
                const canEdit = isMe || !item.is_sudo;
                const canDelete = !isMe && !item.is_sudo;
                const isConfirming = confirmDeleteUser === item.username;

                return (
                  <Box
                    key={item.username}
                    p={4}
                    bg={cardBg}
                    borderRadius="14px"
                    border="1px solid"
                    borderColor={cardBorder}
                    display="flex"
                    flexDirection="column"
                    justifyContent="space-between"
                    gap={3}
                  >
                    <VStack align="stretch" spacing={2.5}>
                      <Flex justify="space-between" align="flex-start" gap={2}>
                        <HStack spacing={2.5} minW={0}>
                          <Flex
                            w="36px"
                            h="36px"
                            borderRadius="10px"
                            bg={
                              item.is_sudo
                                ? "rgba(88, 101, 242, 0.16)"
                                : "rgba(148, 163, 184, 0.16)"
                            }
                            color={item.is_sudo ? "#818CF8" : textMuted}
                            align="center"
                            justify="center"
                            fontSize="13px"
                            fontWeight="700"
                            flexShrink={0}
                          >
                            {item.username.slice(0, 2).toUpperCase()}
                          </Flex>
                          <Box minW={0}>
                            <HStack spacing={1.5}>
                              <Text
                                fontSize="15px"
                                fontWeight="700"
                                color={textPrimary}
                                isTruncated
                              >
                                {item.username}
                              </Text>
                              {isMe && (
                                <Badge
                                  fontSize="10px"
                                  px={1.5}
                                  borderRadius="full"
                                  bg="rgba(34, 197, 94, 0.14)"
                                  color="#22C55E"
                                  textTransform="none"
                                >
                                  {isEn ? "You" : "Kamu"}
                                </Badge>
                              )}
                            </HStack>
                            <Text fontSize="11px" color={textMuted}>
                              {item.telegram_id
                                ? `TG: ${item.telegram_id}`
                                : isEn
                                  ? "No Telegram ID"
                                  : "Tanpa Telegram ID"}
                            </Text>
                          </Box>
                        </HStack>

                        <Badge
                          px={2}
                          py={0.5}
                          borderRadius="full"
                          fontSize="11px"
                          textTransform="none"
                          bg={
                            item.is_sudo
                              ? "rgba(88, 101, 242, 0.16)"
                              : "rgba(148, 163, 184, 0.16)"
                          }
                          color={item.is_sudo ? "#818CF8" : textMuted}
                          flexShrink={0}
                        >
                          {item.is_sudo ? "Sudo Admin" : "Admin"}
                        </Badge>
                      </Flex>

                      <Flex
                        p={2.5}
                        borderRadius="10px"
                        bg={subBg}
                        border="1px solid"
                        borderColor={cardBorder}
                        justify="space-between"
                        align="center"
                      >
                        <Text fontSize="12px" color={textMuted}>
                          {isEn ? "Users Traffic" : "Total Trafik User"}
                        </Text>
                        <Text
                          fontSize="13px"
                          fontWeight="700"
                          color={textPrimary}
                          className="tabular-nums"
                        >
                          {formatBytes(item.users_usage || 0)}
                        </Text>
                      </Flex>
                    </VStack>

                    <Flex
                      pt={2.5}
                      borderTop="1px solid"
                      borderColor={cardBorder}
                      justify="space-between"
                      align="center"
                      gap={2}
                      flexWrap="wrap"
                    >
                      <HStack spacing={1.5}>
                        <Tooltip
                          label={
                            !canEdit
                              ? isEn
                                ? "Other sudo accounts can only be edited via a2vpn-cli"
                                : "Akun Sudo lain hanya bisa diubah via a2vpn-cli"
                              : ""
                          }
                        >
                          <Button
                            size="xs"
                            variant="outline"
                            borderColor={cardBorder}
                            isDisabled={!canEdit}
                            leftIcon={<MaterialIcon name="edit" size={14} />}
                            onClick={() => openEditModal(item)}
                          >
                            {isEn ? "Edit" : "Ubah"}
                          </Button>
                        </Tooltip>
                        <Button
                          size="xs"
                          variant="ghost"
                          color={textMuted}
                          isLoading={busyUser === item.username}
                          onClick={() => handleResetUsage(item.username)}
                        >
                          {isEn ? "Reset Usage" : "Reset Trafik"}
                        </Button>
                      </HStack>

                      {isConfirming ? (
                        <HStack spacing={1}>
                          <Button
                            size="xs"
                            colorScheme="red"
                            isLoading={busyUser === item.username}
                            onClick={() => handleDelete(item.username)}
                          >
                            {isEn ? "Confirm" : "Hapus"}
                          </Button>
                          <Button
                            size="xs"
                            variant="ghost"
                            onClick={() => setConfirmDeleteUser(null)}
                          >
                            {isEn ? "Cancel" : "Batal"}
                          </Button>
                        </HStack>
                      ) : (
                        <Tooltip
                          label={
                            !canDelete
                              ? isEn
                                ? "Sudo accounts cannot be deleted from dashboard"
                                : "Akun Sudo tidak bisa dihapus dari dashboard"
                              : isEn
                                ? "Delete admin"
                                : "Hapus admin"
                          }
                        >
                          <IconButton
                            aria-label="Delete admin"
                            size="xs"
                            variant="ghost"
                            isDisabled={!canDelete}
                            color={textMuted}
                            _hover={{
                              color: "#F87171",
                              bg: "rgba(239,68,68,0.12)",
                            }}
                            icon={<MaterialIcon name="delete_outline" size={16} />}
                            onClick={() => setConfirmDeleteUser(item.username)}
                          />
                        </Tooltip>
                      )}
                    </Flex>
                  </Box>
                );
              })}
            </SimpleGrid>
          )}
        </VStack>

        {/* Create / Edit Admin Modal */}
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
              {editingAdmin
                ? isEn
                  ? `Edit Admin: ${editingAdmin.username}`
                  : `Ubah Admin: ${editingAdmin.username}`
                : isEn
                  ? "Create New Admin"
                  : "Buat Admin Baru"}
            </ModalHeader>
            <ModalCloseButton />
            <ModalBody>
              <VStack spacing={3.5} align="stretch">
                {!editingAdmin && (
                  <FormControl isRequired>
                    <FormLabel fontSize="12px" color={textMuted} mb={1}>
                      Username
                    </FormLabel>
                    <Input
                      size="sm"
                      h="38px"
                      borderRadius="8px"
                      placeholder={isEn ? "e.g. reseller1" : "Contoh: reseller1"}
                      value={username}
                      onChange={(e) => setUsername(e.target.value)}
                      bg={subBg}
                      borderColor={cardBorder}
                    />
                  </FormControl>
                )}

                <FormControl isRequired={!editingAdmin}>
                  <FormLabel fontSize="12px" color={textMuted} mb={1}>
                    {editingAdmin
                      ? isEn
                        ? "New Password (leave blank to keep current)"
                        : "Password Baru (kosongkan jika tidak diubah)"
                      : "Password"}
                  </FormLabel>
                  <InputGroup size="sm">
                    <Input
                      h="38px"
                      borderRadius="8px"
                      type={showPassword ? "text" : "password"}
                      placeholder={
                        editingAdmin
                          ? isEn
                            ? "Leave blank to keep current"
                            : "Kosongkan jika tidak diubah"
                          : isEn
                            ? "Enter password"
                            : "Masukkan password"
                      }
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      bg={subBg}
                      borderColor={cardBorder}
                    />
                    <InputRightElement h="38px">
                      <IconButton
                        aria-label="Toggle password"
                        size="xs"
                        variant="ghost"
                        icon={
                          <MaterialIcon
                            name={showPassword ? "visibility_off" : "visibility"}
                            size={16}
                          />
                        }
                        onClick={() => setShowPassword((v) => !v)}
                      />
                    </InputRightElement>
                  </InputGroup>
                </FormControl>

                <FormControl>
                  <FormLabel fontSize="12px" color={textMuted} mb={1}>
                    Telegram ID ({isEn ? "optional" : "opsional"})
                  </FormLabel>
                  <Input
                    size="sm"
                    h="38px"
                    borderRadius="8px"
                    type="number"
                    placeholder="123456789"
                    value={telegramId}
                    onChange={(e) => setTelegramId(e.target.value)}
                    bg={subBg}
                    borderColor={cardBorder}
                  />
                </FormControl>

                <Flex
                  p={3}
                  borderRadius="10px"
                  bg={subBg}
                  border="1px solid"
                  borderColor={cardBorder}
                  justify="space-between"
                  align="center"
                  gap={3}
                >
                  <Box>
                    <Text fontSize="13px" fontWeight="600" color={textPrimary}>
                      Sudo Admin
                    </Text>
                    <Text fontSize="11px" color={textMuted}>
                      {isEn
                        ? "Full access to all users, servers, and settings. Leave off for regular reseller/operator."
                        : "Akses penuh ke semua user, server, dan pengaturan. Matikan untuk akun reseller/operator biasa."}
                    </Text>
                  </Box>
                  <Switch
                    colorScheme="purple"
                    isChecked={isSudo}
                    isDisabled={editingAdmin?.username === currentAdmin?.username}
                    onChange={(e) => setIsSudo(e.target.checked)}
                  />
                </Flex>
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
                isLoading={saving}
                onClick={handleSave}
              >
                {isEn ? "Save" : "Simpan"}
              </Button>
            </ModalFooter>
          </ModalContent>
        </Modal>
      </PagePanelBody>
    </PagePanel>
  );
};
