import { PagePanel, PagePanelBody } from "./PagePanel";
import {
  Box,
  Button,
  Flex,
  HStack,
  SimpleGrid,
  Spinner,
  Text,
  VStack,
  useToast,
} from "@chakra-ui/react";
import { useDashboard } from "contexts/DashboardContext";
import { FC, useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { fetch } from "service/http";
import { getAuthToken } from "utils/authStorage";
import { MaterialIcon } from "./MaterialIcon";

type LocalBackup = { name: string; created_at: string; size: number };
type BackupStatus = {
  local: LocalBackup[];
  auto_backup: boolean;
  retention: number;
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

const formatSize = (size: number) => {
  if (size < 1024) return `${size} B`;
  if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KB`;
  return `${(size / 1024 / 1024).toFixed(2)} MB`;
};

const formatDate = (value: string) => {
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? value
    : date.toLocaleString("id-ID", {
        day: "2-digit",
        month: "short",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      });
};

const apiBase = String(import.meta.env.VITE_BASE_API || "/api").replace(/\/$/, "");

const errorMessage = (error: any, fallback: string) =>
  error?.response?._data?.detail || error?.data?.detail || error?.message || fallback;

export const BackupDialog: FC = () => {
  const { isShowingBackup } = useDashboard();
  const { i18n } = useTranslation();
  const isEn = (i18n.language || "id").toLowerCase().startsWith("en");
  const L = (idText: string, enText: string) => (isEn ? enText : idText);
  const toast = useToast();
  const [status, setStatus] = useState<BackupStatus | null>(null);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState("");
  const fileInput = useRef<HTMLInputElement | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setStatus(await fetch("/backup"));
    } catch (error: any) {
      toast({
        title: errorMessage(error, "Gagal memuat daftar backup"),
        status: "error",
        isClosable: true,
        position: "top",
      });
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    if (isShowingBackup) load();
  }, [isShowingBackup, load]);

  const run = async (key: string, action: () => Promise<any>, success: string) => {
    setBusy(key);
    try {
      await action();
      toast({ title: success, status: "success", isClosable: true, position: "top" });
      await load();
    } catch (error: any) {
      toast({
        title: errorMessage(error, "Operasi backup gagal"),
        status: "error",
        isClosable: true,
        position: "top",
      });
    } finally {
      setBusy("");
    }
  };

  const download = async (name: string) => {
    setBusy(`download-${name}`);
    try {
      const response = await window.fetch(
        `${apiBase}/backup/download/${encodeURIComponent(name)}`,
        { headers: { Authorization: `Bearer ${getAuthToken()}` } }
      );
      if (!response.ok) throw new Error(`Gagal mengunduh: HTTP ${response.status}`);
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = name;
      link.click();
      URL.revokeObjectURL(url);
    } catch (error: any) {
      toast({ title: error.message, status: "error", isClosable: true, position: "top" });
    } finally {
      setBusy("");
    }
  };

  const restore = (backup: LocalBackup) => {
    if (
      !window.confirm(
        `Restore dari ${backup.name}? Data panel saat ini akan di-backup otomatis terlebih dahulu sebelum diganti.`
      )
    ) {
      return;
    }
    run(
      `restore-${backup.name}`,
      async () => {
        await fetch(`/backup/restore/${encodeURIComponent(backup.name)}`, {
          method: "POST",
        });
        window.setTimeout(() => window.location.reload(), 1000);
      },
      "Backup berhasil di-restore"
    );
  };

  const uploadRestore = async (file?: File) => {
    if (!file) return;
    if (!window.confirm(`Restore backup dari file ${file.name}?`)) return;
    const form = new FormData();
    form.append("file", file);
    await run(
      "upload-restore",
      async () => {
        const response = await window.fetch(`${apiBase}/backup/upload-restore`, {
          method: "POST",
          headers: { Authorization: `Bearer ${getAuthToken()}` },
          body: form,
        });
        if (!response.ok) {
          const data = await response.json().catch(() => ({}));
          throw new Error(data.detail || `Restore gagal: HTTP ${response.status}`);
        }
        window.setTimeout(() => window.location.reload(), 1000);
      },
      "Backup berhasil di-restore"
    );
    if (fileInput.current) fileInput.current.value = "";
  };

  const backups = status?.local || [];
  const totalSize = backups.reduce((sum, item) => sum + item.size, 0);

  return (
    <PagePanel isOpen={isShowingBackup}>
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
            <MaterialIcon name="cloud_download" size={20} />
          </Flex>
          <Text fontFamily="heading" fontSize="18px" fontWeight="600">
            Backup & Restore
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
            {backups.length} {L("arsip", "archives")}
          </Box>
        </HStack>

        <Flex gap={2} flexWrap="wrap" align="center" w={{ base: "full", md: "auto" }}>
          <Button
            {...secondaryBtnProps}
            flex={{ base: "1", sm: "initial" }}
            h="36px"
            px={3.5}
            fontSize="13px"
            leftIcon={<MaterialIcon name="upload_file" size={16} />}
            onClick={() => fileInput.current?.click()}
            isLoading={busy === "upload-restore"}
          >
            {L("Restore dari File", "Restore from File")}
          </Button>
          <Button
            flex={{ base: "1", sm: "initial" }}
            h="36px"
            px={4}
            fontSize="13px"
            fontWeight="600"
            borderRadius="8px"
            bg="#5865F2"
            color="#FFFFFF"
            _hover={{ bg: "#4752C4" }}
            _active={{ bg: "#3C45A5" }}
            leftIcon={<MaterialIcon name="add_circle" size={16} />}
            onClick={() =>
              run(
                "create",
                () => fetch("/backup/create", { method: "POST", body: {} }),
                L("Backup baru berhasil dibuat", "New backup created")
              )
            }
            isLoading={busy === "create"}
          >
            {L("Buat Backup", "Create Backup")}
          </Button>
          <Button
            {...refreshBtnProps}
            leftIcon={<MaterialIcon name="refresh" size={16} />}
            isLoading={loading}
            onClick={load}
          >
            Refresh
          </Button>
          <input
            ref={fileInput}
            type="file"
            accept=".zip,application/zip"
            hidden
            onChange={(event) => uploadRestore(event.target.files?.[0])}
          />
        </Flex>
      </Flex>

      <PagePanelBody px={{ base: 3.5, md: 6 }} py={{ base: 4, md: 5 }}>
        <VStack align="stretch" spacing={4}>
          {/* 3 Uniform Compact Stat Cards */}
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
                <MaterialIcon name="folder_zip" size={20} />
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
                  {L("Total Backup", "Total Backups")}
                </Text>
                <HStack spacing={2} align="baseline" mt={0.5}>
                  <Text fontSize="16px" fontWeight="700" lineHeight="1.2">
                    {backups.length}
                  </Text>
                  <Text fontSize="12.5px" color="#687086" _dark={{ color: "#8E95A9" }}>
                    {formatSize(totalSize)}
                  </Text>
                </HStack>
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
                bg={status?.auto_backup ? "#DCFCE7" : "#EEF1F8"}
                color={status?.auto_backup ? "#15803D" : "#4A5065"}
                _dark={{
                  bg: status?.auto_backup ? "#005236" : "#262A35",
                  color: status?.auto_backup ? "#6FFBBE" : "#C6C5D7",
                }}
              >
                <MaterialIcon name="schedule" size={20} />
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
                  Auto Backup
                </Text>
                <HStack spacing={2} align="baseline" mt={0.5}>
                  <Text fontSize="16px" fontWeight="700" lineHeight="1.2">
                    {status?.auto_backup ? L("Aktif", "Active") : L("Nonaktif", "Off")}
                  </Text>
                  {status?.auto_backup && (
                    <Text fontSize="12.5px" color="#687086" _dark={{ color: "#8E95A9" }} isTruncated>
                      {L("harian 03:00 UTC", "daily 03:00 UTC")}
                    </Text>
                  )}
                </HStack>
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
                <MaterialIcon name="inventory_2" size={20} />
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
                  {L("Retensi Lokal", "Local Retention")}
                </Text>
                <HStack spacing={2} align="baseline" mt={0.5}>
                  <Text fontSize="16px" fontWeight="700" lineHeight="1.2">
                    {status?.retention || 7}
                  </Text>
                  <Text fontSize="12.5px" color="#687086" _dark={{ color: "#8E95A9" }}>
                    {L("file terbaru disimpan", "latest files kept")}
                  </Text>
                </HStack>
              </Box>
            </Flex>
          </SimpleGrid>

          {/* Privacy Notice */}
          <Flex
            px={3.5}
            py={3}
            borderRadius="10px"
            align="flex-start"
            gap={2.5}
            bg="#FFF7ED"
            border="1px solid #FDBA74"
            color="#9A3412"
            _dark={{
              bg: "rgba(187, 90, 0, 0.14)",
              borderColor: "rgba(251, 146, 60, 0.3)",
              color: "#FDBA74",
            }}
          >
            <Box flexShrink={0} mt="2px">
              <MaterialIcon name="lock" size={18} />
            </Box>
            <Text fontSize="12.5px">
              {L(
                "Arsip backup berisi database panel, konfigurasi Xray, dan password SSH — simpan file hasil unduhan di tempat yang aman dan pribadi.",
                "Backup archives contain panel database, Xray config, and SSH passwords — keep downloaded files private and secure."
              )}
            </Text>
          </Flex>

          {/* Backup List Card */}
          <Box {...cardProps} p={{ base: 3.5, md: 5 }}>
            <Flex justify="space-between" align="center" mb={3.5} gap={2} flexWrap="wrap">
              <HStack spacing={2}>
                <MaterialIcon name="storage" size={18} />
                <Text fontSize="14px" fontWeight="700">
                  {L("Daftar Backup Lokal", "Local Backups")}
                </Text>
              </HStack>
              <Text fontSize="12px" color="#687086" _dark={{ color: "#8E95A9" }}>
                /var/lib/a2vpn/backups
              </Text>
            </Flex>

            {loading && !status ? (
              <Flex justify="center" py={10}>
                <Spinner />
              </Flex>
            ) : backups.length === 0 ? (
              <Box {...innerCardProps} p={8} textAlign="center">
                <Box color="#687086" _dark={{ color: "#8E95A9" }} mb={2}>
                  <MaterialIcon name="folder_zip" size={32} />
                </Box>
                <Text fontSize="14px" fontWeight="700" mb={1}>
                  {L("Belum ada arsip backup lokal", "No local backup archives yet")}
                </Text>
                <Text fontSize="12.5px" color="#687086" _dark={{ color: "#8E95A9" }}>
                  {L(
                    "Klik tombol Buat Backup di kanan atas untuk membuat cadangan data panel sekarang.",
                    "Click Create Backup in the top right to back up panel data now."
                  )}
                </Text>
              </Box>
            ) : (
              <VStack align="stretch" spacing={2.5}>
                {backups.map((backup) => (
                  <Flex
                    key={backup.name}
                    {...innerCardProps}
                    px={4}
                    py={3}
                    justify="space-between"
                    align={{ base: "stretch", md: "center" }}
                    direction={{ base: "column", md: "row" }}
                    gap={3}
                  >
                    <HStack spacing={3} minW={0}>
                      <Flex
                        w="34px"
                        h="34px"
                        borderRadius="8px"
                        align="center"
                        justify="center"
                        flexShrink={0}
                        bg="#EEF1FF"
                        color="#4338CA"
                        _dark={{ bg: "#2B3052", color: "#AEB4F4" }}
                      >
                        <MaterialIcon name="folder_zip" size={18} />
                      </Flex>
                      <Box minW={0}>
                        <Text
                          fontSize="13.5px"
                          fontWeight="700"
                          fontFamily="mono"
                          wordBreak="break-all"
                        >
                          {backup.name}
                        </Text>
                        <Text fontSize="12px" color="#687086" _dark={{ color: "#8E95A9" }}>
                          {formatDate(backup.created_at)} · {formatSize(backup.size)}
                        </Text>
                      </Box>
                    </HStack>

                    <Flex gap={2} flexShrink={0} justify={{ base: "flex-start", md: "flex-end" }} flexWrap="wrap">
                      <Button
                        {...secondaryBtnProps}
                        flex={{ base: "1", sm: "initial" }}
                        h="30px"
                        px={2.5}
                        fontSize="12px"
                        leftIcon={<MaterialIcon name="download" size={15} />}
                        onClick={() => download(backup.name)}
                        isLoading={busy === `download-${backup.name}`}
                      >
                        {L("Unduh", "Download")}
                      </Button>
                      <Button
                        {...secondaryBtnProps}
                        flex={{ base: "1", sm: "initial" }}
                        h="30px"
                        px={2.5}
                        fontSize="12px"
                        leftIcon={<MaterialIcon name="restore" size={15} />}
                        onClick={() => restore(backup)}
                        isLoading={busy === `restore-${backup.name}`}
                      >
                        Restore
                      </Button>
                      <Button
                        flex={{ base: "1", sm: "initial" }}
                        h="30px"
                        px={2.5}
                        fontSize="12px"
                        fontWeight="600"
                        borderRadius="8px"
                        bg="#FEE2E2"
                        border="1px solid #FCA5A5"
                        color="#B91C1C"
                        _hover={{ bg: "#FECACA" }}
                        _dark={{
                          bg: "rgba(147, 0, 10, 0.25)",
                          borderColor: "rgba(255, 218, 214, 0.25)",
                          color: "#FFDAD6",
                          _hover: { bg: "rgba(147, 0, 10, 0.45)" },
                        }}
                        leftIcon={<MaterialIcon name="delete" size={15} />}
                        isLoading={busy === `delete-${backup.name}`}
                        onClick={() =>
                          window.confirm(`Hapus file backup ${backup.name}?`) &&
                          run(
                            `delete-${backup.name}`,
                            () =>
                              fetch(`/backup/${encodeURIComponent(backup.name)}`, {
                                method: "DELETE",
                              }),
                            "Backup berhasil dihapus"
                          )
                        }
                      >
                        {L("Hapus", "Delete")}
                      </Button>
                    </Flex>
                  </Flex>
                ))}
              </VStack>
            )}
          </Box>
        </VStack>
      </PagePanelBody>
    </PagePanel>
  );
};
