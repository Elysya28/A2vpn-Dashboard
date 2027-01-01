import { PagePanel, PagePanelBody } from "./PagePanel";
import {
  Badge,
  Box,
  Button,
  Checkbox,
  Flex,
  FormControl,
  FormLabel,
  HStack,
  IconButton,
  Input,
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
  VStack,
  useColorMode,
  useDisclosure,
  useToast,
} from "@chakra-ui/react";
import { UserGroupItem, useDashboard } from "contexts/DashboardContext";
import useGetUser from "hooks/useGetUser";
import { FC, useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { fetch } from "service/http";
import { formatBytes } from "utils/formatByte";
import { MaterialIcon } from "./MaterialIcon";

const GROUP_COLORS = [
  "#5865F2",
  "#22C55E",
  "#F59E0B",
  "#EF4444",
  "#06B6D4",
  "#A855F7",
  "#EC4899",
  "#64748B",
];

const GB = 1024 * 1024 * 1024;

export const GroupsDialog: FC = () => {
  const {
    isShowingGroups,
    groups,
    fetchGroups,
    filters,
    onFilterChange,
    openOnlyPage,
    refetchUsers,
  } = useDashboard();
  const { userData: currentAdmin } = useGetUser();
  const isSudo = Boolean(currentAdmin?.is_sudo);
  const { colorMode } = useColorMode();
  const { i18n } = useTranslation();
  const isEn = (i18n.language || "en").startsWith("en");
  const isDark = colorMode === "dark";
  const toast = useToast();

  const [loading, setLoading] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null);
  const [deletingId, setDeletingId] = useState<number | null>(null);

  // Create/Edit Group Modal
  const { isOpen, onOpen, onClose } = useDisclosure();
  const [editingGroup, setEditingGroup] = useState<UserGroupItem | null>(null);
  const [name, setName] = useState("");
  const [color, setColor] = useState("#5865F2");
  const [description, setDescription] = useState("");
  const [quotaGb, setQuotaGb] = useState("");
  const [expireDays, setExpireDays] = useState("");
  const [maxIp, setMaxIp] = useState("");
  const [saving, setSaving] = useState(false);

  // Manage Members Modal
  const membersModal = useDisclosure();
  const [membersGroup, setMembersGroup] = useState<UserGroupItem | null>(null);
  const [allUsernames, setAllUsernames] = useState<string[]>([]);
  const [selectedMembers, setSelectedMembers] = useState<Set<string>>(new Set());
  const [memberSearch, setMemberSearch] = useState("");
  const [loadingMembers, setLoadingMembers] = useState(false);
  const [savingMembers, setSavingMembers] = useState(false);

  const cardBg = isDark ? "#171B26" : "#FFFFFF";
  const cardBorder = isDark ? "#282E40" : "#E2E8F0";
  const subBg = isDark ? "#111520" : "#F8FAFC";
  const textPrimary = isDark ? "#F1F5F9" : "#0F172A";
  const textMuted = isDark ? "#94A3B8" : "#64748B";

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      await fetchGroups();
    } finally {
      setLoading(false);
    }
  }, [fetchGroups]);

  useEffect(() => {
    if (!isShowingGroups) return;
    refresh();
  }, [isShowingGroups, refresh]);

  const openCreateModal = () => {
    setEditingGroup(null);
    setName("");
    setColor("#5865F2");
    setDescription("");
    setQuotaGb("");
    setExpireDays("");
    setMaxIp("");
    onOpen();
  };

  const openEditModal = (g: UserGroupItem) => {
    setEditingGroup(g);
    setName(g.name);
    setColor(g.color || "#5865F2");
    setDescription(g.description || "");
    setQuotaGb(
      g.default_data_limit ? String(Math.round(g.default_data_limit / GB)) : ""
    );
    setExpireDays(g.default_expire_days ? String(g.default_expire_days) : "");
    setMaxIp(g.default_max_ip ? String(g.default_max_ip) : "");
    onOpen();
  };

  const handleSaveGroup = async () => {
    const cleanName = name.trim();
    if (!cleanName) {
      toast({
        title: isEn ? "Group name is required" : "Nama grup wajib diisi",
        status: "warning",
        duration: 3000,
        isClosable: true,
      });
      return;
    }

    const parsedGb = parseFloat(quotaGb);
    const parsedDays = parseInt(expireDays, 10);
    const parsedMaxIp = parseInt(maxIp, 10);
    const body = {
      name: cleanName,
      color,
      description: description.trim() || null,
      default_data_limit:
        Number.isFinite(parsedGb) && parsedGb > 0
          ? Math.round(parsedGb * GB)
          : 0,
      default_expire_days:
        Number.isFinite(parsedDays) && parsedDays > 0 ? parsedDays : 0,
      default_max_ip:
        Number.isFinite(parsedMaxIp) && parsedMaxIp > 0 ? parsedMaxIp : 0,
    };

    setSaving(true);
    try {
      if (!editingGroup) {
        await fetch("/groups", { method: "POST", body });
        toast({
          title: isEn ? "Group created" : "Grup berhasil dibuat",
          description: cleanName,
          status: "success",
          duration: 3000,
          isClosable: true,
        });
      } else {
        await fetch(`/groups/${editingGroup.id}`, { method: "PUT", body });
        toast({
          title: isEn ? "Group updated" : "Grup diperbarui",
          description: cleanName,
          status: "success",
          duration: 3000,
          isClosable: true,
        });
      }
      onClose();
      await fetchGroups();
    } catch (err: any) {
      toast({
        title: isEn ? "Failed to save group" : "Gagal menyimpan grup",
        description: err?.data?.detail || err?.message,
        status: "error",
        duration: 4000,
        isClosable: true,
      });
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteGroup = async (id: number) => {
    setDeletingId(id);
    try {
      await fetch(`/groups/${id}`, { method: "DELETE" });
      toast({
        title: isEn ? "Group deleted" : "Grup dihapus",
        status: "info",
        duration: 2500,
        isClosable: true,
      });
      setConfirmDeleteId(null);
      if (filters.group_id === id) {
        onFilterChange({ ...filters, offset: 0, group_id: undefined });
      }
      await fetchGroups();
      refetchUsers();
    } catch (err: any) {
      toast({
        title: isEn ? "Failed to delete group" : "Gagal menghapus grup",
        description: err?.data?.detail || err?.message,
        status: "error",
        duration: 4000,
        isClosable: true,
      });
    } finally {
      setDeletingId(null);
    }
  };

  const openMembersModal = async (g: UserGroupItem) => {
    setMembersGroup(g);
    setSelectedMembers(new Set(g.usernames || []));
    setMemberSearch("");
    membersModal.onOpen();
    setLoadingMembers(true);
    try {
      const res = (await fetch("/users", { query: { limit: 1000 } })) as {
        users?: { username: string }[];
      };
      const names = (res?.users || []).map((u) => u.username);
      setAllUsernames(names);
    } catch {
      setAllUsernames([]);
    } finally {
      setLoadingMembers(false);
    }
  };

  const toggleMember = (uname: string) => {
    setSelectedMembers((prev) => {
      const next = new Set(prev);
      if (next.has(uname)) next.delete(uname);
      else next.add(uname);
      return next;
    });
  };

  const handleSaveMembers = async () => {
    if (!membersGroup) return;
    setSavingMembers(true);
    try {
      await fetch(`/groups/${membersGroup.id}/members`, {
        method: "PUT",
        body: { usernames: Array.from(selectedMembers) },
      });
      toast({
        title: isEn ? "Group members updated" : "Anggota grup diperbarui",
        status: "success",
        duration: 2500,
        isClosable: true,
      });
      membersModal.onClose();
      await fetchGroups();
      refetchUsers();
    } catch (err: any) {
      toast({
        title: isEn ? "Failed to update members" : "Gagal memperbarui anggota",
        description: err?.data?.detail || err?.message,
        status: "error",
        duration: 4000,
        isClosable: true,
      });
    } finally {
      setSavingMembers(false);
    }
  };

  const openInDashboard = (groupId: number) => {
    onFilterChange({ ...filters, offset: 0, group_id: groupId });
    openOnlyPage("users");
  };

  const filteredUsernames = allUsernames.filter((u) =>
    u.toLowerCase().includes(memberSearch.trim().toLowerCase())
  );

  return (
    <PagePanel isOpen={isShowingGroups}>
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
                bg="rgba(34, 197, 94, 0.14)"
                color="#22C55E"
                align="center"
                justify="center"
                flexShrink={0}
              >
                <MaterialIcon name="groups" size={22} />
              </Flex>
              <Box>
                <HStack spacing={2}>
                  <Text fontSize="18px" fontWeight="700" color={textPrimary}>
                    {isEn ? "Groups" : "Grup User"}
                  </Text>
                  <Badge
                    px={2}
                    py={0.5}
                    borderRadius="full"
                    fontSize="11px"
                    bg="rgba(34, 197, 94, 0.14)"
                    color="#22C55E"
                    textTransform="none"
                  >
                    {groups.length} {isEn ? "groups" : "grup"}
                  </Badge>
                </HStack>
                <Text fontSize="12px" color={textMuted}>
                  {isEn
                    ? "Organize users into packages or teams with quota presets and traffic totals."
                    : "Kelompokkan user ke dalam paket/label dengan preset kuota, durasi, & statistik trafik."}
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
                onClick={refresh}
              >
                Refresh
              </Button>
{isSudo && (
              <Button
                size="sm"
                h="34px"
                bg="#5865F2"
                color="#FFFFFF"
                _hover={{ bg: "#4752C4" }}
                fontSize="12px"
                leftIcon={<MaterialIcon name="add" size={16} />}
                onClick={openCreateModal}
              >
                {isEn ? "Create Group" : "Buat Grup"}
              </Button>
              )}
            </Flex>
          </Flex>

          {/* Empty State */}
          {!loading && groups.length === 0 ? (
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
                bg="rgba(34, 197, 94, 0.12)"
                color="#22C55E"
                align="center"
                justify="center"
              >
                <MaterialIcon name="groups" size={28} />
              </Flex>
              <Text fontSize="16px" fontWeight="700" color={textPrimary}>
                {isEn ? "No user groups yet" : "Belum ada grup user"}
              </Text>
              <Text fontSize="13px" color={textMuted} maxW="440px">
                {isEn
                  ? "Create groups like VIP, Family, Trial, or Reseller to filter users in 1 click and track combined traffic."
                  : "Buat grup seperti VIP, Keluarga, Trial, atau Reseller untuk filter user 1 klik dan pantau total trafik per grup."}
              </Text>
{isSudo && (
              <Button
                mt={1}
                size="sm"
                h="36px"
                px={4}
                bg="#5865F2"
                color="#FFFFFF"
                _hover={{ bg: "#4752C4" }}
                leftIcon={<MaterialIcon name="add" size={17} />}
                onClick={openCreateModal}
              >
                {isEn ? "Create First Group" : "Buat Grup Pertama"}
              </Button>
              )}
            </Flex>
          ) : (
            <SimpleGrid columns={{ base: 1, md: 2, xl: 3 }} spacing={4}>
              {groups.map((g) => {
                const isConfirming = confirmDeleteId === g.id;
                return (
                  <Box
                    key={g.id}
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
                    <VStack align="stretch" spacing={3}>
                      <Flex justify="space-between" align="flex-start" gap={2}>
                        <HStack spacing={2.5} minW={0}>
                          <Box
                            w="12px"
                            h="12px"
                            borderRadius="full"
                            bg={g.color || "#5865F2"}
                            flexShrink={0}
                            boxShadow={`0 0 0 3px ${g.color || "#5865F2"}33`}
                          />
                          <Box minW={0}>
                            <Text
                              fontSize="15px"
                              fontWeight="700"
                              color={textPrimary}
                              isTruncated
                            >
                              {g.name}
                            </Text>
                            {g.description && (
                              <Text fontSize="11.5px" color={textMuted} isTruncated>
                                {g.description}
                              </Text>
                            )}
                          </Box>
                        </HStack>
                        <Badge
                          px={2}
                          py={0.5}
                          borderRadius="full"
                          fontSize="11px"
                          textTransform="none"
                          bg={`${g.color || "#5865F2"}22`}
                          color={g.color || "#5865F2"}
                          flexShrink={0}
                        >
                          {g.total_users} {isEn ? "users" : "user"}
                        </Badge>
                      </Flex>

                      {/* Presets if any */}
                      {(g.default_data_limit || g.default_expire_days || g.default_max_ip) && (
                        <Flex gap={1.5} flexWrap="wrap">
                          {g.default_data_limit ? (
                            <Badge
                              fontSize="10.5px"
                              px={2}
                              py={0.5}
                              borderRadius="md"
                              bg={subBg}
                              color={textMuted}
                              border="1px solid"
                              borderColor={cardBorder}
                              textTransform="none"
                            >
                              {isEn ? "Quota" : "Kuota"}:{" "}
                              {formatBytes(g.default_data_limit)}
                            </Badge>
                          ) : null}
                          {g.default_expire_days ? (
                            <Badge
                              fontSize="10.5px"
                              px={2}
                              py={0.5}
                              borderRadius="md"
                              bg={subBg}
                              color={textMuted}
                              border="1px solid"
                              borderColor={cardBorder}
                              textTransform="none"
                            >
                              {isEn ? "Duration" : "Durasi"}:{" "}
                              {g.default_expire_days} {isEn ? "days" : "hari"}
                            </Badge>
                          ) : null}
                          {g.default_max_ip ? (
                            <Badge
                              fontSize="10.5px"
                              px={2}
                              py={0.5}
                              borderRadius="md"
                              bg={subBg}
                              color={textMuted}
                              border="1px solid"
                              borderColor={cardBorder}
                              textTransform="none"
                            >
                              Max IP: {g.default_max_ip}
                            </Badge>
                          ) : null}
                        </Flex>
                      )}

                      {/* Stats box */}
                      <SimpleGrid
                        columns={2}
                        spacing={2}
                        p={2.5}
                        borderRadius="10px"
                        bg={subBg}
                        border="1px solid"
                        borderColor={cardBorder}
                      >
                        <Box>
                          <Text fontSize="10.5px" color={textMuted}>
                            {isEn ? "Active / Total" : "Aktif / Total"}
                          </Text>
                          <Text
                            fontSize="14px"
                            fontWeight="700"
                            color={textPrimary}
                            className="tabular-nums"
                          >
                            <Text as="span" color="#22C55E">
                              {g.active_users}
                            </Text>{" "}
                            / {g.total_users}
                          </Text>
                        </Box>
                        <Box>
                          <Text fontSize="10.5px" color={textMuted}>
                            {isEn ? "Total Traffic" : "Total Trafik"}
                          </Text>
                          <Text
                            fontSize="14px"
                            fontWeight="700"
                            color={textPrimary}
                            className="tabular-nums"
                          >
                            {formatBytes(g.used_traffic || 0)}
                          </Text>
                        </Box>
                      </SimpleGrid>
                    </VStack>

                    {/* Footer Actions */}
                    <Flex
                      pt={2.5}
                      borderTop="1px solid"
                      borderColor={cardBorder}
                      justify="space-between"
                      align="center"
                      gap={2}
                      flexWrap="wrap"
                    >
                      <Flex gap={1.5} flexWrap="wrap">
                        <Button
                          size="xs"
                          bg="rgba(88, 101, 242, 0.14)"
                          color="#818CF8"
                          _hover={{ bg: "rgba(88, 101, 242, 0.24)" }}
                          onClick={() => openInDashboard(g.id)}
                        >
                          {isEn ? "Filter Users" : "Lihat User"}
                        </Button>
                        <Button
                          size="xs"
                          variant="outline"
                          borderColor={cardBorder}
                          onClick={() => openMembersModal(g)}
                        >
                          {isEn ? "Members" : "Anggota"}
                        </Button>
{isSudo && (
                        <IconButton
                          aria-label="Edit group"
                          size="xs"
                          variant="ghost"
                          color={textMuted}
                          icon={<MaterialIcon name="edit" size={15} />}
                          onClick={() => openEditModal(g)}
                        />
                        )}
                      </Flex>

{isSudo && (
                      isConfirming ? (
                        <HStack spacing={1}>
                          <Button
                            size="xs"
                            colorScheme="red"
                            isLoading={deletingId === g.id}
                            onClick={() => handleDeleteGroup(g.id)}
                          >
                            {isEn ? "Confirm" : "Hapus"}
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
                          aria-label="Delete group"
                          size="xs"
                          variant="ghost"
                          color={textMuted}
                          _hover={{
                            color: "#F87171",
                            bg: "rgba(239,68,68,0.12)",
                          }}
                          icon={<MaterialIcon name="delete_outline" size={16} />}
                          onClick={() => setConfirmDeleteId(g.id)}
                        />
                      )
                      )}
                    </Flex>
                  </Box>
                );
              })}
            </SimpleGrid>
          )}
        </VStack>

        {/* Create / Edit Group Modal */}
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
              {editingGroup
                ? isEn
                  ? "Edit Group"
                  : "Ubah Grup"
                : isEn
                  ? "Create Group"
                  : "Buat Grup Baru"}
            </ModalHeader>
            <ModalCloseButton />
            <ModalBody>
              <VStack spacing={3.5} align="stretch">
                <FormControl isRequired>
                  <FormLabel fontSize="12px" color={textMuted} mb={1}>
                    {isEn ? "Group Name" : "Nama Grup"}
                  </FormLabel>
                  <Input
                    size="sm"
                    h="38px"
                    borderRadius="8px"
                    placeholder={
                      isEn ? "e.g. VIP, Family, Trial" : "Contoh: VIP, Keluarga, Trial"
                    }
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    bg={subBg}
                    borderColor={cardBorder}
                  />
                </FormControl>

                <FormControl>
                  <FormLabel fontSize="12px" color={textMuted} mb={1.5}>
                    {isEn ? "Badge Color" : "Warna Badge"}
                  </FormLabel>
                  <Flex gap={2} flexWrap="wrap">
                    {GROUP_COLORS.map((c) => (
                      <Box
                        key={c}
                        as="button"
                        type="button"
                        w="26px"
                        h="26px"
                        borderRadius="full"
                        bg={c}
                        border={color === c ? "2.5px solid #FFFFFF" : "2px solid transparent"}
                        boxShadow={color === c ? `0 0 0 2px ${c}` : "none"}
                        onClick={() => setColor(c)}
                      />
                    ))}
                  </Flex>
                </FormControl>

                <FormControl>
                  <FormLabel fontSize="12px" color={textMuted} mb={1}>
                    {isEn ? "Description (optional)" : "Catatan / Deskripsi (opsional)"}
                  </FormLabel>
                  <Input
                    size="sm"
                    h="38px"
                    borderRadius="8px"
                    placeholder={
                      isEn ? "Short note about this group" : "Keterangan singkat grup ini"
                    }
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    bg={subBg}
                    borderColor={cardBorder}
                  />
                </FormControl>

                <SimpleGrid columns={{ base: 1, sm: 3 }} spacing={3}>
                  <FormControl>
                    <FormLabel fontSize="12px" color={textMuted} mb={1}>
                      {isEn ? "Quota (GB)" : "Kuota (GB)"}
                    </FormLabel>
                    <Input
                      size="sm"
                      h="38px"
                      borderRadius="8px"
                      type="number"
                      min={0}
                      placeholder="Unlimited"
                      value={quotaGb}
                      onChange={(e) => setQuotaGb(e.target.value)}
                      bg={subBg}
                      borderColor={cardBorder}
                    />
                  </FormControl>
                  <FormControl>
                    <FormLabel fontSize="12px" color={textMuted} mb={1}>
                      {isEn ? "Duration (Days)" : "Durasi (Hari)"}
                    </FormLabel>
                    <Input
                      size="sm"
                      h="38px"
                      borderRadius="8px"
                      type="number"
                      min={0}
                      placeholder={isEn ? "Optional" : "Opsional"}
                      value={expireDays}
                      onChange={(e) => setExpireDays(e.target.value)}
                      bg={subBg}
                      borderColor={cardBorder}
                    />
                  </FormControl>
                  <FormControl>
                    <FormLabel fontSize="12px" color={textMuted} mb={1}>
                      {isEn ? "Default Max IP" : "Max IP Default"}
                    </FormLabel>
                    <Input
                      size="sm"
                      h="38px"
                      borderRadius="8px"
                      type="number"
                      min={0}
                      max={100}
                      placeholder="Unlimited"
                      value={maxIp}
                      onChange={(e) => setMaxIp(e.target.value)}
                      bg={subBg}
                      borderColor={cardBorder}
                    />
                  </FormControl>
                </SimpleGrid>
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
                onClick={handleSaveGroup}
              >
                {isEn ? "Save" : "Simpan"}
              </Button>
            </ModalFooter>
          </ModalContent>
        </Modal>

        {/* Manage Members Modal */}
        <Modal
          isOpen={membersModal.isOpen}
          onClose={membersModal.onClose}
          isCentered
          size="md"
        >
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
                ? `Members: ${membersGroup?.name || ""}`
                : `Anggota Grup: ${membersGroup?.name || ""}`}
            </ModalHeader>
            <ModalCloseButton />
            <ModalBody>
              <VStack spacing={3} align="stretch">
                <Input
                  size="sm"
                  h="36px"
                  borderRadius="8px"
                  placeholder={isEn ? "Search username..." : "Cari username..."}
                  value={memberSearch}
                  onChange={(e) => setMemberSearch(e.target.value)}
                  bg={subBg}
                  borderColor={cardBorder}
                />
                {loadingMembers ? (
                  <Flex py={6} justify="center">
                    <Spinner size="sm" color="#5865F2" />
                  </Flex>
                ) : filteredUsernames.length === 0 ? (
                  <Text fontSize="12px" color={textMuted} textAlign="center" py={4}>
                    {isEn ? "No users found." : "Tidak ada user ditemukan."}
                  </Text>
                ) : (
                  <VStack
                    align="stretch"
                    spacing={1.5}
                    maxH="280px"
                    overflowY="auto"
                    p={2}
                    borderRadius="10px"
                    bg={subBg}
                    border="1px solid"
                    borderColor={cardBorder}
                  >
                    {filteredUsernames.map((uname) => (
                      <Checkbox
                        key={uname}
                        size="sm"
                        colorScheme="purple"
                        isChecked={selectedMembers.has(uname)}
                        onChange={() => toggleMember(uname)}
                      >
                        <Text fontSize="13px" color={textPrimary}>
                          {uname}
                        </Text>
                      </Checkbox>
                    ))}
                  </VStack>
                )}
                <Text fontSize="11px" color={textMuted}>
                  {selectedMembers.size}{" "}
                  {isEn ? "users selected" : "user dipilih"}
                </Text>
              </VStack>
            </ModalBody>
            <ModalFooter gap={2}>
              <Button size="sm" variant="ghost" onClick={membersModal.onClose}>
                {isEn ? "Cancel" : "Batal"}
              </Button>
              <Button
                size="sm"
                bg="#5865F2"
                color="#FFFFFF"
                _hover={{ bg: "#4752C4" }}
                isLoading={savingMembers}
                onClick={handleSaveMembers}
              >
                {isEn ? "Save Members" : "Simpan Anggota"}
              </Button>
            </ModalFooter>
          </ModalContent>
        </Modal>
      </PagePanelBody>
    </PagePanel>
  );
};
