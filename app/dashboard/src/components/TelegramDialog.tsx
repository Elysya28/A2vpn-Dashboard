import { PagePanel, PagePanelBody } from "./PagePanel";
import {
  Box,
  Button,
  Flex,
  FormControl,
  FormLabel,
  Grid,
  HStack,
  Input,
  Spinner,
  Switch,
  Text,
  VStack,
  useToast,
} from "@chakra-ui/react";
import { useDashboard } from "contexts/DashboardContext";
import { FC, useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { fetch } from "service/http";
import { MaterialIcon } from "./MaterialIcon";

type TelegramStatus = {
  enabled: boolean;
  configured: boolean;
  token_set: boolean;
  bot_running?: boolean;
  admin_ids: number[];
  logger_channel_id: number;
  notify_backup: boolean;
  send_backup_file: boolean;
  notify_service: boolean;
  notify_users: boolean;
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

const inputProps = {
  h: "38px",
  fontSize: "13px",
  fontFamily: "mono",
  borderRadius: "8px",
  bg: "#FFFFFF",
  borderColor: "#D5DAE6",
  _hover: { borderColor: "#9AA3B8" },
  _focus: {
    borderColor: "#5865F2",
    boxShadow: "0 0 0 1px #5865F2",
  },
  _dark: {
    bg: "#12151E",
    borderColor: "#32384A",
    color: "#E4E7F5",
    _placeholder: { color: "#687086" },
    _hover: { borderColor: "#485069" },
    _focus: {
      borderColor: "#5865F2",
      boxShadow: "0 0 0 1px #5865F2",
    },
  },
};

const labelProps = {
  fontSize: "11px",
  fontWeight: "700",
  letterSpacing: "0.04em",
  textTransform: "uppercase" as const,
  color: "#687086",
  mb: 1.5,
  _dark: { color: "#9AA3B8" },
};

const secondaryBtnProps = {
  h: "36px",
  px: 3.5,
  fontSize: "13px",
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

const errorMessage = (error: any, fallback: string) =>
  error?.response?._data?.detail || error?.data?.detail || error?.message || fallback;

export const TelegramDialog: FC = () => {
  const { isShowingTelegram } = useDashboard();
  const { i18n } = useTranslation();
  const isEn = (i18n.language || "id").toLowerCase().startsWith("en");
  const L = (idText: string, enText: string) => (isEn ? enText : idText);
  const toast = useToast();
  const [status, setStatus] = useState<TelegramStatus | null>(null);
  const [loading, setLoading] = useState(false);
  const [enabled, setEnabled] = useState(false);
  const [botToken, setBotToken] = useState("");
  const [adminIds, setAdminIds] = useState("");
  const [loggerChannelId, setLoggerChannelId] = useState("");
  const [notifyBackup, setNotifyBackup] = useState(true);
  const [sendBackupFile, setSendBackupFile] = useState(true);
  const [notifyService, setNotifyService] = useState(true);
  const [notifyUsers, setNotifyUsers] = useState(true);
  const [busy, setBusy] = useState("");

  const applyStatus = (result: TelegramStatus) => {
    setStatus(result);
    setEnabled(result.enabled);
    setAdminIds(result.admin_ids.join(", "));
    setLoggerChannelId(result.logger_channel_id ? String(result.logger_channel_id) : "");
    setNotifyBackup(result.notify_backup);
    setSendBackupFile(result.send_backup_file);
    setNotifyService(result.notify_service);
    setNotifyUsers(result.notify_users);
    setBotToken("");
  };

  const load = useCallback(async () => {
    setLoading(true);
    try {
      applyStatus(await fetch("/telegram"));
    } catch (error: any) {
      toast({
        title: errorMessage(error, "Gagal memuat pengaturan Telegram"),
        status: "error",
        isClosable: true,
        position: "top",
      });
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    if (isShowingTelegram) load();
  }, [isShowingTelegram, load]);

  const run = async (key: string, action: () => Promise<any>, success: string) => {
    setBusy(key);
    try {
      const result = await action();
      toast({ title: success, status: "success", isClosable: true, position: "top" });
      return result;
    } catch (error: any) {
      toast({
        title: errorMessage(error, "Operasi Telegram gagal"),
        status: "error",
        isClosable: true,
        position: "top",
      });
    } finally {
      setBusy("");
    }
  };

  const save = () =>
    run(
      "save",
      async () => {
        const result = await fetch("/telegram", {
          method: "PUT",
          body: {
            enabled,
            bot_token: botToken,
            admin_ids: adminIds
              .split(/[,\s]+/)
              .filter(Boolean)
              .map((value) => Number(value)),
            logger_channel_id: loggerChannelId ? Number(loggerChannelId) : 0,
            notify_backup: notifyBackup,
            send_backup_file: sendBackupFile,
            notify_service: notifyService,
            notify_users: notifyUsers,
          },
        });
        applyStatus(result);
      },
      "Pengaturan Telegram berhasil disimpan"
    );

  const renderToggleRow = (
    icon: string,
    label: string,
    description: string,
    checked: boolean,
    onChange: (value: boolean) => void
  ) => (
    <Flex
      {...innerCardProps}
      px={4}
      py={3}
      justify="space-between"
      align="center"
      gap={3}
    >
      <HStack spacing={3} minW={0}>
        <Flex
          w="32px"
          h="32px"
          borderRadius="8px"
          align="center"
          justify="center"
          flexShrink={0}
          bg="#EEF1FF"
          color="#4338CA"
          _dark={{ bg: "#2B3052", color: "#AEB4F4" }}
        >
          <MaterialIcon name={icon} size={17} />
        </Flex>
        <Box minW={0}>
          <Text fontSize="13.5px" fontWeight="700">
            {label}
          </Text>
          <Text fontSize="12px" color="#687086" _dark={{ color: "#8E95A9" }}>
            {description}
          </Text>
        </Box>
      </HStack>
      <Switch
        colorScheme="primary"
        isChecked={checked}
        onChange={(event) => onChange(event.target.checked)}
      />
    </Flex>
  );

  return (
    <PagePanel isOpen={isShowingTelegram}>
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
            <MaterialIcon name="send" size={19} />
          </Flex>
          <Text fontFamily="heading" fontSize="18px" fontWeight="600">
            Telegram
          </Text>
          <Box
            px={2.5}
            py="2px"
            borderRadius="full"
            fontSize="11px"
            fontWeight="700"
            textTransform="uppercase"
            bg={status?.configured ? "#DCFCE7" : "#EEF1F8"}
            color={status?.configured ? "#15803D" : "#687086"}
            _dark={{
              bg: status?.configured ? "#005236" : "#262A35",
              color: status?.configured ? "#6FFBBE" : "#8E95A9",
            }}
          >
            {status?.configured ? L("Terkonfigurasi", "Configured") : L("Belum Diatur", "Not Configured")}
          </Box>
          {status?.token_set && (
            <Box
              px={2.5}
              py="2px"
              borderRadius="full"
              fontSize="11px"
              fontWeight="700"
              textTransform="uppercase"
              bg={status?.bot_running ? "#E0E7FF" : "#FEF3C7"}
              color={status?.bot_running ? "#3730A3" : "#92400E"}
              _dark={{
                bg: status?.bot_running ? "#3F447D" : "#451A03",
                color: status?.bot_running ? "#BEC2FF" : "#FCD34D",
              }}
            >
              {status?.bot_running ? L("Bot Aktif", "Bot Active") : L("Bot Idle", "Bot Idle")}
            </Box>
          )}
        </HStack>

        <Button
          {...refreshBtnProps}
          leftIcon={<MaterialIcon name="refresh" size={16} />}
          isLoading={loading}
          onClick={load}
        >
          Refresh
        </Button>
      </Flex>

      <PagePanelBody px={{ base: 3.5, md: 6 }} py={{ base: 4, md: 5 }}>
        {loading && !status ? (
          <Flex justify="center" py={12}>
            <Spinner />
          </Flex>
        ) : (
          <VStack align="stretch" spacing={4}>
            <Text fontSize="13px" color="#687086" _dark={{ color: "#9AA3B8" }}>
              {L(
                "Buat bot di @BotFather, masukkan Bot Token dan Admin Telegram ID di sini. Setelah disimpan, Bot Admin interaktif langsung aktif (kirim /id ke bot untuk cek ID Anda, lalu /start untuk membuka menu manajemen penuh panel).",
                "Create a bot with @BotFather, enter your Bot Token and Admin Telegram ID here. Once saved, the interactive Admin Bot starts immediately (send /id to check your ID, then /start to open the full panel menu)."
              )}
            </Text>

            {/* 2-Column Layout */}
            <Grid
              templateColumns={{ base: "1fr", lg: "1fr 1.1fr" }}
              gap={4}
              alignItems="start"
            >
              {/* Left Column: Bot Credentials */}
              <VStack align="stretch" spacing={4}>
                {/* Master Enable Card */}
                <Flex
                  {...cardProps}
                  px={5}
                  py={4}
                  justify="space-between"
                  align="center"
                  gap={4}
                >
                  <Box>
                    <Text fontSize="14px" fontWeight="700">
                      {L("Aktifkan Notifikasi Telegram", "Enable Telegram Notifications")}
                    </Text>
                    <Text fontSize="12.5px" color="#687086" _dark={{ color: "#8E95A9" }} mt={0.5}>
                      {L(
                        "Nyalakan atau matikan seluruh pengiriman notifikasi bot Telegram.",
                        "Turn all Telegram bot notifications on or off."
                      )}
                    </Text>
                  </Box>
                  <Switch
                    colorScheme="primary"
                    size="md"
                    isChecked={enabled}
                    onChange={(event) => setEnabled(event.target.checked)}
                  />
                </Flex>

                {/* Credentials Card */}
                <Box {...cardProps} p={5}>
                  <HStack justify="space-between" mb={4}>
                    <HStack spacing={2}>
                      <MaterialIcon name="key" size={18} />
                      <Text fontSize="14px" fontWeight="700">
                        {L("Kredensial Bot", "Bot Credentials")}
                      </Text>
                    </HStack>
                    {status?.token_set && (
                      <Box
                        px={2}
                        py="2px"
                        borderRadius="6px"
                        fontSize="11px"
                        fontWeight="700"
                        bg="#DCFCE7"
                        color="#15803D"
                        _dark={{ bg: "#005236", color: "#6FFBBE" }}
                      >
                        {L("Token tersimpan", "Token saved")}
                      </Box>
                    )}
                  </HStack>

                  <VStack align="stretch" spacing={4}>
                    <FormControl>
                      <FormLabel {...labelProps}>Bot Token</FormLabel>
                      <Input
                        {...inputProps}
                        name="a2vpn-telegram-bot-token"
                        autoComplete="new-password"
                        type="password"
                        placeholder={
                          status?.token_set
                            ? L("Token tersimpan — kosongkan jika tidak ingin mengubah", "Token saved — leave blank to keep it")
                            : "123456789:ABCdefGHI..."
                        }
                        value={botToken}
                        onChange={(event) => setBotToken(event.target.value)}
                      />
                    </FormControl>

                    <FormControl>
                      <FormLabel {...labelProps}>Admin Telegram IDs</FormLabel>
                      <Input
                        {...inputProps}
                        name="a2vpn-telegram-admin-ids"
                        autoComplete="off"
                        placeholder="123456789, 987654321"
                        value={adminIds}
                        onChange={(event) => setAdminIds(event.target.value)}
                      />
                      <Text fontSize="11.5px" color="#687086" _dark={{ color: "#8E95A9" }} mt={1}>
                        {L("Pisahkan dengan koma jika lebih dari satu admin.", "Separate multiple admin IDs with commas.")}
                      </Text>
                    </FormControl>

                    <FormControl>
                      <FormLabel {...labelProps}>{L("Logger Channel ID (Opsional)", "Logger Channel ID (Optional)")}</FormLabel>
                      <Input
                        {...inputProps}
                        name="a2vpn-telegram-logger-channel-id"
                        autoComplete="off"
                        placeholder="-1001234567890"
                        value={loggerChannelId}
                        onChange={(event) => setLoggerChannelId(event.target.value)}
                      />
                      <Text fontSize="11.5px" color="#687086" _dark={{ color: "#8E95A9" }} mt={1}>
                        {L("Kosongkan jika notifikasi cukup dikirim ke chat admin.", "Leave empty to send notifications only to admin chats.")}
                      </Text>
                    </FormControl>
                  </VStack>
                </Box>
              </VStack>

              {/* Right Column: Notification Preferences */}
              <Box {...cardProps} p={5}>
                <HStack spacing={2} mb={1}>
                  <MaterialIcon name="notifications_active" size={18} />
                  <Text fontSize="14px" fontWeight="700">
                    {L("Jenis Notifikasi", "Notification Types")}
                  </Text>
                </HStack>
                <Text fontSize="12.5px" color="#687086" _dark={{ color: "#8E95A9" }} mb={3.5}>
                  {L(
                    "Pilih laporan dan peringatan yang ingin dikirim otomatis ke Telegram.",
                    "Choose which alerts and reports are sent automatically to Telegram."
                  )}
                </Text>

                <VStack align="stretch" spacing={2.5}>
                  {renderToggleRow(
                    "cloud_done",
                    L("Notifikasi Backup", "Backup Notifications"),
                    L("Beri tahu setelah backup harian otomatis selesai dibuat.", "Notify after the daily automatic backup completes."),
                    notifyBackup,
                    setNotifyBackup
                  )}
                  {renderToggleRow(
                    "folder_zip",
                    L("Kirim File ZIP Backup", "Send Backup ZIP File"),
                    L("Lampirkan langsung file arsip ZIP backup ke pesan Telegram.", "Attach the backup ZIP archive directly to the Telegram message."),
                    sendBackupFile,
                    setSendBackupFile
                  )}
                  {renderToggleRow(
                    "monitor_heart",
                    L("Peringatan Layanan", "Service Alerts"),
                    L("Notifikasi jika SSH, Xray, Nginx down/pulih atau disk > 85%.", "Alert when SSH, Xray, or Nginx goes down/recovers or disk > 85%."),
                    notifyService,
                    setNotifyService
                  )}
                  {renderToggleRow(
                    "group",
                    L("Peringatan User", "User Alerts"),
                    L("User akan kedaluwarsa dalam 3 hari atau kuota mencapai 90%.", "Users expiring within 3 days or reaching 90% data quota."),
                    notifyUsers,
                    setNotifyUsers
                  )}
                </VStack>
              </Box>
            </Grid>

            {/* Bottom Action Bar */}
            <Flex
              {...cardProps}
              px={{ base: 3.5, md: 5 }}
              py={3.5}
              justify="space-between"
              align={{ base: "stretch", md: "center" }}
              direction={{ base: "column", md: "row" }}
              gap={3}
            >
              <Flex gap={2} flexWrap="wrap">
                <Button
                  {...secondaryBtnProps}
                  flex={{ base: "1", sm: "initial" }}
                  leftIcon={<MaterialIcon name="mark_chat_read" size={16} />}
                  onClick={() =>
                    run(
                      "test",
                      () => fetch("/telegram/test", { method: "POST" }),
                      "Pesan tes berhasil dikirim"
                    )
                  }
                  isLoading={busy === "test"}
                >
                  {L("Kirim Pesan Tes", "Send Test Message")}
                </Button>
                <Button
                  {...secondaryBtnProps}
                  flex={{ base: "1", sm: "initial" }}
                  leftIcon={<MaterialIcon name="backup" size={16} />}
                  onClick={() =>
                    run(
                      "backup",
                      () => fetch("/telegram/send-latest-backup", { method: "POST" }),
                      L("File backup terbaru berhasil dikirim", "Latest backup sent")
                    )
                  }
                  isLoading={busy === "backup"}
                >
                  {L("Kirim Backup Terbaru", "Send Latest Backup")}
                </Button>
              </Flex>

              <Button
                h="36px"
                px={5}
                fontSize="13px"
                fontWeight="600"
                borderRadius="8px"
                bg="#5865F2"
                color="#FFFFFF"
                _hover={{ bg: "#4752C4" }}
                _active={{ bg: "#3C45A5" }}
                leftIcon={<MaterialIcon name="save" size={16} />}
                onClick={save}
                isLoading={busy === "save"}
              >
                {L("Simpan Pengaturan", "Save Settings")}
              </Button>
            </Flex>
          </VStack>
        )}
      </PagePanelBody>
    </PagePanel>
  );
};
