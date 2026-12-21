import {
  Badge,
  Box,
  Button,
  Flex,
  HStack,
  Input,
  Select,
  SimpleGrid,
  Spinner,
  Text,
  Textarea,
  VStack,
  useToast,
} from "@chakra-ui/react";
import { useDashboard } from "contexts/DashboardContext";
import { FC, useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { fetch } from "service/http";
import { MaterialIcon } from "./MaterialIcon";

type SSHHostItem = {
  remark: string;
  address: string;
  port?: number | null;
  sni?: string | null;
  host?: string | null;
  path?: string | null;
  security: string;
  alpn?: string;
  fingerprint?: string;
  allowinsecure?: boolean | null;
  is_disabled?: boolean | null;
};

type SSHPayloadPreset = {
  id: number;
  name: string;
  mode: string;
  bug_host: string;
  proxy: string;
  port?: number | null;
  sni: string;
  payload: string;
  is_disabled: boolean;
};

const DEFAULT_PAYLOAD =
  "GET / HTTP/1.1[crlf]Host: {HOST}[crlf]Upgrade: websocket[crlf][crlf]";

const PAYLOAD_VARS = ["{HOST}", "{BUG}", "{PROXY}", "{SNI}", "{PORT}", "{USER}", "{PASS}"];

const fieldInputProps = {
  size: "sm" as const,
  h: "34px",
  borderRadius: "8px",
  fontSize: "12.5px",
  bg: "#FFFFFF",
  borderColor: "#D5DAE6",
  color: "#141824",
  _dark: {
    bg: "#1B1F2A",
    borderColor: "#32384A",
    color: "#DFE2F1",
  },
};

export const SSHHostsPayloadsSection: FC = () => {
  const { refetchUsers } = useDashboard();
  const { i18n } = useTranslation();
  const isEn = (i18n.language || "id").toLowerCase().startsWith("en");
  const L = (idText: string, enText: string) => (isEn ? enText : idText);
  const toast = useToast();

  // SSH Hosts state (/api/hosts -> SSH)
  const [sshHosts, setSshHosts] = useState<SSHHostItem[]>([]);
  const [loadingHosts, setLoadingHosts] = useState(false);
  const [editingHostIdx, setEditingHostIdx] = useState<number | null>(null); // -1 = new
  const [hostDraft, setHostDraft] = useState<SSHHostItem>({
    remark: "",
    address: "",
    port: 443,
    security: "tls",
    is_disabled: false,
  });
  const [savingHost, setSavingHost] = useState(false);

  // SSH Payload Presets state (/api/ssh-payloads)
  const [presets, setPresets] = useState<SSHPayloadPreset[]>([]);
  const [loadingPresets, setLoadingPresets] = useState(false);
  const [editingPresetId, setEditingPresetId] = useState<number | null>(null); // -1 = new
  const [presetDraft, setPresetDraft] = useState({
    name: "",
    mode: "WS TLS",
    bug_host: "",
    proxy: "",
    port: "443",
    sni: "",
    payload: DEFAULT_PAYLOAD,
    is_disabled: false,
  });
  const [savingPreset, setSavingPreset] = useState(false);

  const loadAll = useCallback(async () => {
    setLoadingHosts(true);
    setLoadingPresets(true);
    try {
      const [hostsRes, presetsRes] = await Promise.all([
        fetch<Record<string, SSHHostItem[]>>("/hosts").catch(() => ({} as Record<string, SSHHostItem[]>)),
        fetch<{ presets?: SSHPayloadPreset[] }>("/ssh-payloads").catch(() => ({
          presets: [],
        })),
      ]);
      setSshHosts(Array.isArray(hostsRes?.SSH) ? hostsRes.SSH : []);
      setPresets(Array.isArray(presetsRes?.presets) ? presetsRes.presets : []);
    } finally {
      setLoadingHosts(false);
      setLoadingPresets(false);
    }
  }, []);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  // --- SSH Host CRUD ---
  const openAddHost = () => {
    const firstAddr = sshHosts[0]?.address || "";
    setEditingHostIdx(-1);
    setHostDraft({
      remark: "[{USERNAME}] SSH WS TLS",
      address: firstAddr,
      port: 443,
      security: "tls",
      sni: firstAddr,
      host: firstAddr,
      is_disabled: false,
    });
  };

  const openEditHost = (idx: number) => {
    const h = sshHosts[idx];
    if (!h) return;
    setEditingHostIdx(idx);
    setHostDraft({
      remark: h.remark || "",
      address: h.address || "",
      port: h.port ?? 443,
      security: h.security || "inbound_default",
      sni: h.sni || "",
      host: h.host || "",
      is_disabled: Boolean(h.is_disabled),
    });
  };

  const saveHost = async () => {
    if (!hostDraft.remark.trim() || !hostDraft.address.trim()) {
      toast({
        title: L("Remark dan Address wajib diisi", "Remark and Address are required"),
        status: "warning",
        duration: 2500,
        isClosable: true,
      });
      return;
    }
    setSavingHost(true);
    try {
      const latest = await fetch<Record<string, SSHHostItem[]>>("/hosts");
      const list = Array.isArray(latest?.SSH) ? [...latest.SSH] : [];
      const addr = hostDraft.address.trim();
      const cleaned: SSHHostItem = {
        ...hostDraft,
        remark: hostDraft.remark.trim(),
        address: addr,
        port: hostDraft.port ? Number(hostDraft.port) : null,
        security: hostDraft.security || "inbound_default",
        sni: hostDraft.security === "tls" ? hostDraft.sni?.trim() || addr : null,
        host: hostDraft.host?.trim() || addr,
        is_disabled: Boolean(hostDraft.is_disabled),
      };
      if (editingHostIdx === -1) {
        list.push(cleaned);
      } else if (editingHostIdx !== null) {
        list[editingHostIdx] = { ...(list[editingHostIdx] || {}), ...cleaned };
      }
      await fetch("/hosts", { method: "PUT", body: { ...latest, SSH: list } });
      setEditingHostIdx(null);
      toast({
        title: L("Host SSH disimpan", "SSH host saved"),
        status: "success",
        duration: 2500,
        isClosable: true,
      });
      refetchUsers();
      await loadAll();
    } catch {
      toast({
        title: L("Gagal menyimpan host SSH", "Failed to save SSH host"),
        status: "error",
        duration: 3000,
        isClosable: true,
      });
    } finally {
      setSavingHost(false);
    }
  };

  const toggleHostDisabled = async (idx: number) => {
    try {
      const latest = await fetch<Record<string, SSHHostItem[]>>("/hosts");
      const list = Array.isArray(latest?.SSH) ? [...latest.SSH] : [];
      if (!list[idx]) return;
      list[idx] = { ...list[idx], is_disabled: !list[idx].is_disabled };
      await fetch("/hosts", { method: "PUT", body: { ...latest, SSH: list } });
      refetchUsers();
      await loadAll();
    } catch {
      toast({
        title: L("Gagal mengubah status host", "Failed to toggle host"),
        status: "error",
        duration: 2500,
        isClosable: true,
      });
    }
  };

  const deleteHost = async (idx: number) => {
    try {
      const latest = await fetch<Record<string, SSHHostItem[]>>("/hosts");
      const list = Array.isArray(latest?.SSH) ? [...latest.SSH] : [];
      list.splice(idx, 1);
      await fetch("/hosts", { method: "PUT", body: { ...latest, SSH: list } });
      toast({
        title: L("Host SSH dihapus", "SSH host deleted"),
        status: "info",
        duration: 2000,
        isClosable: true,
      });
      refetchUsers();
      await loadAll();
    } catch {
      toast({
        title: L("Gagal menghapus host SSH", "Failed to delete SSH host"),
        status: "error",
        duration: 3000,
        isClosable: true,
      });
    }
  };

  // --- SSH Payload Presets CRUD ---
  const openAddPreset = () => {
    setEditingPresetId(-1);
    setPresetDraft({
      name: "",
      mode: "WS TLS",
      bug_host: "",
    proxy: "",
      port: "443",
      sni: "",
      payload: DEFAULT_PAYLOAD,
      is_disabled: false,
    });
  };

  const openEditPreset = (p: SSHPayloadPreset) => {
    setEditingPresetId(p.id);
    setPresetDraft({
      name: p.name,
      mode: p.mode || "WS TLS",
      bug_host: p.bug_host || "",
      proxy: p.proxy || "",
      port: p.port ? String(p.port) : "",
      sni: p.sni || "",
      payload: p.payload,
      is_disabled: Boolean(p.is_disabled),
    });
  };

  const savePreset = async () => {
    if (!presetDraft.name.trim() || !presetDraft.payload.trim()) {
      toast({
        title: L("Nama dan Payload wajib diisi", "Name and Payload are required"),
        status: "warning",
        duration: 2500,
        isClosable: true,
      });
      return;
    }
    setSavingPreset(true);
    try {
      const parsedPort = parseInt(presetDraft.port, 10);
      const body = {
        name: presetDraft.name.trim(),
        mode: presetDraft.mode || "WS TLS",
        bug_host: presetDraft.bug_host.trim() || null,
        proxy: presetDraft.proxy.trim() || null,
        port: Number.isFinite(parsedPort) && parsedPort > 0 ? parsedPort : null,
        sni: presetDraft.sni.trim() || null,
        payload: presetDraft.payload.trim(),
        is_disabled: Boolean(presetDraft.is_disabled),
      };
      if (editingPresetId === -1) {
        await fetch("/ssh-payloads", { method: "POST", body });
      } else if (editingPresetId !== null) {
        await fetch(`/ssh-payloads/${editingPresetId}`, { method: "PUT", body });
      }
      setEditingPresetId(null);
      toast({
        title: L("Preset payload disimpan", "Payload preset saved"),
        status: "success",
        duration: 2500,
        isClosable: true,
      });
      await loadAll();
    } catch (err: any) {
      toast({
        title: L("Gagal menyimpan preset payload", "Failed to save payload preset"),
        description: err?.data?.detail || err?.message,
        status: "error",
        duration: 3500,
        isClosable: true,
      });
    } finally {
      setSavingPreset(false);
    }
  };

  const togglePresetDisabled = async (p: SSHPayloadPreset) => {
    try {
      await fetch(`/ssh-payloads/${p.id}`, {
        method: "PUT",
        body: { is_disabled: !p.is_disabled },
      });
      await loadAll();
    } catch {
      toast({
        title: L("Gagal mengubah status preset", "Failed to toggle preset"),
        status: "error",
        duration: 2500,
        isClosable: true,
      });
    }
  };

  const deletePreset = async (id: number) => {
    try {
      await fetch(`/ssh-payloads/${id}`, { method: "DELETE" });
      toast({
        title: L("Preset payload dihapus", "Payload preset deleted"),
        status: "info",
        duration: 2000,
        isClosable: true,
      });
      await loadAll();
    } catch {
      toast({
        title: L("Gagal menghapus preset", "Failed to delete preset"),
        status: "error",
        duration: 3000,
        isClosable: true,
      });
    }
  };

  const appendVar = (v: string) => {
    setPresetDraft((d) => ({ ...d, payload: d.payload + v }));
  };

  return (
    <VStack align="stretch" spacing={4} w="full">
      {/* 1. SSH Hosts & Ports Settings */}
      <Box
        bg="#FFFFFF"
        border="1px solid #D5DAE6"
        borderRadius="12px"
        p={4}
        _dark={{ bg: "#1B1F2A", borderColor: "#32384A" }}
      >
        <Flex justify="space-between" align="center" gap={2} wrap="wrap" mb={3}>
          <Box>
            <Text
              fontSize="15px"
              fontWeight="600"
              color="#141824"
              _dark={{ color: "#DFE2F1" }}
            >
              {L("Host & Port SSH (Subscription)", "SSH Host & Port Settings")}
            </Text>
            <Text fontSize="12px" color="#687086" _dark={{ color: "#8F8FA0" }}>
              {L(
                "Atur domain & port yang tampil di blok SSH Account (TLS 443, NTLS 80, WS 8880).",
                "Configure domains & ports shown in the SSH Account block (TLS 443, NTLS 80, WS 8880)."
              )}
            </Text>
          </Box>
          <Button
            size="xs"
            h="30px"
            px={3}
            borderRadius="8px"
            bg="#5865F2"
            color="#FFFFFF"
            _hover={{ bg: "#4752D6" }}
            leftIcon={<MaterialIcon name="add" size={15} />}
            onClick={openAddHost}
          >
            {L("Tambah Host", "Add Host")}
          </Button>
        </Flex>

        {loadingHosts ? (
          <Flex py={4} justify="center">
            <Spinner size="xs" color="#5865F2" />
          </Flex>
        ) : (
          <VStack align="stretch" spacing={2}>
            {sshHosts.map((h, idx) => (
              <Flex
                key={`${h.remark}-${idx}`}
                justify="space-between"
                align="center"
                gap={2}
                wrap="wrap"
                p={2.5}
                borderRadius="8px"
                bg="#F7F9FC"
                border="1px solid #E2E6F0"
                opacity={h.is_disabled ? 0.55 : 1}
                _dark={{ bg: "#141823", borderColor: "#282E40" }}
              >
                <Box minW={0}>
                  <Text
                    fontSize="12.5px"
                    fontWeight="600"
                    color="#141824"
                    _dark={{ color: "#DFE2F1" }}
                    noOfLines={1}
                  >
                    {h.remark || "(tanpa remark)"}
                  </Text>
                  <Text
                    fontFamily="mono"
                    fontSize="11px"
                    color="#687086"
                    _dark={{ color: "#8F8FA0" }}
                  >
                    {h.address}:{h.port || "-"} · {h.security}
                  </Text>
                </Box>
                <HStack spacing={1.5}>
                  <Button
                    size="xs"
                    h="24px"
                    px={2.5}
                    borderRadius="full"
                    fontSize="11px"
                    bg={h.is_disabled ? "#EEF1F8" : "#DCFCE7"}
                    color={h.is_disabled ? "#4A5065" : "#15803D"}
                    _dark={{
                      bg: h.is_disabled ? "#262A35" : "#005236",
                      color: h.is_disabled ? "#8F8FA0" : "#6FFBBE",
                    }}
                    onClick={() => toggleHostDisabled(idx)}
                  >
                    {h.is_disabled ? L("Nonaktif", "Off") : L("Aktif", "Active")}
                  </Button>
                  <Button
                    size="xs"
                    h="24px"
                    px={2}
                    borderRadius="6px"
                    bg="#EEF1F8"
                    color="#4A5065"
                    _dark={{ bg: "#262A35", color: "#C6C5D7" }}
                    onClick={() => openEditHost(idx)}
                  >
                    Edit
                  </Button>
                  <Button
                    size="xs"
                    h="24px"
                    px={2}
                    borderRadius="6px"
                    bg="#FEE2E2"
                    color="#B91C1C"
                    _dark={{ bg: "rgba(147,0,10,0.55)", color: "#FCA5A5" }}
                    onClick={() => deleteHost(idx)}
                  >
                    {L("Hapus", "Delete")}
                  </Button>
                </HStack>
              </Flex>
            ))}

            {editingHostIdx !== null && (
              <Box
                p={3}
                mt={1}
                borderRadius="10px"
                bg="#F4F6FB"
                border="1px solid #C7D2FE"
                _dark={{ bg: "#121622", borderColor: "#3D4670" }}
              >
                <SimpleGrid columns={{ base: 1, md: 2 }} spacing={2.5}>
                  <Box>
                    <Text fontSize="11px" fontWeight="600" mb={1} color="#687086">
                      Remark
                    </Text>
                    <Input
                      {...fieldInputProps}
                      placeholder="[{USERNAME}] SSH WS TLS"
                      value={hostDraft.remark}
                      onChange={(e) =>
                        setHostDraft((d) => ({ ...d, remark: e.target.value }))
                      }
                    />
                  </Box>
                  <Box>
                    <Text fontSize="11px" fontWeight="600" mb={1} color="#687086">
                      Address / Domain
                    </Text>
                    <Input
                      {...fieldInputProps}
                      fontFamily="mono"
                      placeholder="ssh.a2vpn.my.id"
                      value={hostDraft.address}
                      onChange={(e) =>
                        setHostDraft((d) => ({ ...d, address: e.target.value }))
                      }
                    />
                  </Box>
                  <Box>
                    <Text fontSize="11px" fontWeight="600" mb={1} color="#687086">
                      Port
                    </Text>
                    <Input
                      {...fieldInputProps}
                      type="number"
                      placeholder="443 / 80 / 8880"
                      value={hostDraft.port ?? ""}
                      onChange={(e) =>
                        setHostDraft((d) => ({
                          ...d,
                          port: e.target.value ? Number(e.target.value) : null,
                        }))
                      }
                    />
                  </Box>
                  <Box>
                    <Text fontSize="11px" fontWeight="600" mb={1} color="#687086">
                      Type / Security
                    </Text>
                    <Select
                      {...fieldInputProps}
                      value={hostDraft.security}
                      onChange={(e) =>
                        setHostDraft((d) => ({ ...d, security: e.target.value }))
                      }
                    >
                      <option value="tls">TLS (Port TLS)</option>
                      <option value="none">None (Port NTLS)</option>
                      <option value="inbound_default">Direct WS (Port WS)</option>
                    </Select>
                  </Box>
                </SimpleGrid>
                <Flex justify="flex-end" gap={2} mt={3}>
                  <Button
                    size="xs"
                    h="30px"
                    variant="ghost"
                    onClick={() => setEditingHostIdx(null)}
                  >
                    {L("Batal", "Cancel")}
                  </Button>
                  <Button
                    size="xs"
                    h="30px"
                    px={3.5}
                    bg="#5865F2"
                    color="#FFFFFF"
                    _hover={{ bg: "#4752D6" }}
                    isLoading={savingHost}
                    onClick={saveHost}
                  >
                    {L("Simpan Host", "Save Host")}
                  </Button>
                </Flex>
              </Box>
            )}
          </VStack>
        )}
      </Box>

      {/* 2. SSH Payload Presets for Subscription Page */}
      <Box
        bg="#FFFFFF"
        border="1px solid #D5DAE6"
        borderRadius="12px"
        p={4}
        _dark={{ bg: "#1B1F2A", borderColor: "#32384A" }}
      >
        <Flex justify="space-between" align="center" gap={2} wrap="wrap" mb={3}>
          <Box>
            <Text
              fontSize="15px"
              fontWeight="600"
              color="#141824"
              _dark={{ color: "#DFE2F1" }}
            >
              {L("Preset Payload SSH (Subscription)", "SSH Payload Presets (Subscription)")}
            </Text>
            <Text fontSize="12px" color="#687086" _dark={{ color: "#8F8FA0" }}>
              {L(
                "Setiap preset aktif otomatis tampil sebagai card terpisah dengan tombol Copy di halaman Subscription akun SSH.",
                "Each active preset appears as a dedicated card with 1-click Copy on SSH account Subscription pages."
              )}
            </Text>
          </Box>
          <Button
            size="xs"
            h="30px"
            px={3}
            borderRadius="8px"
            bg="#5865F2"
            color="#FFFFFF"
            _hover={{ bg: "#4752D6" }}
            leftIcon={<MaterialIcon name="add" size={15} />}
            onClick={openAddPreset}
          >
            {L("Tambah Payload", "Add Payload")}
          </Button>
        </Flex>

        {loadingPresets ? (
          <Flex py={4} justify="center">
            <Spinner size="xs" color="#5865F2" />
          </Flex>
        ) : (
          <VStack align="stretch" spacing={2.5}>
            {presets.length === 0 && editingPresetId === null && (
              <Text
                fontSize="12px"
                color="#687086"
                _dark={{ color: "#8F8FA0" }}
                textAlign="center"
                py={4}
              >
                {L(
                  "Belum ada preset payload custom. Klik 'Tambah Payload' untuk membuat (misal XL EDU, Flexy Hallo, dll).",
                  "No custom payload presets yet. Click 'Add Payload' to create one."
                )}
              </Text>
            )}

            {presets.map((p) => (
              <Box
                key={p.id}
                p={3}
                borderRadius="10px"
                bg="#F7F9FC"
                border="1px solid #E2E6F0"
                opacity={p.is_disabled ? 0.55 : 1}
                _dark={{ bg: "#141823", borderColor: "#282E40" }}
              >
                <Flex justify="space-between" align="flex-start" gap={2} wrap="wrap" mb={2}>
                  <Box minW={0}>
                    <HStack spacing={2} flexWrap="wrap">
                      <Badge
                        px={2}
                        py={0.5}
                        borderRadius="6px"
                        fontSize="12px"
                        fontWeight="700"
                        textTransform="none"
                        bg="rgba(88, 101, 242, 0.14)"
                        color="#4338CA"
                        border="1px solid rgba(88, 101, 242, 0.35)"
                        _dark={{ color: "#C7D2FE" }}
                      >
                        {p.name}
                      </Badge>
                      <Badge fontSize="10.5px" borderRadius="md" textTransform="none">
                        {p.mode}
                        {p.port ? ` :${p.port}` : ""}
                      </Badge>
                      {p.bug_host && (
                        <Text fontFamily="mono" fontSize="11px" color="#687086" _dark={{ color: "#94A3B8" }}>
                          Bug: {p.bug_host}
                        </Text>
                      )}
                      {p.proxy && (
                        <Text fontFamily="mono" fontSize="11px" color="#687086" _dark={{ color: "#94A3B8" }}>
                          Proxy: {p.proxy}
                        </Text>
                      )}
                      {p.sni && (
                        <Text fontFamily="mono" fontSize="11px" color="#687086" _dark={{ color: "#94A3B8" }}>
                          SNI: {p.sni}
                        </Text>
                      )}
                    </HStack>
                  </Box>
                  <HStack spacing={1.5}>
                    <Button
                      size="xs"
                      h="24px"
                      px={2.5}
                      borderRadius="full"
                      fontSize="11px"
                      bg={p.is_disabled ? "#EEF1F8" : "#DCFCE7"}
                      color={p.is_disabled ? "#4A5065" : "#15803D"}
                      _dark={{
                        bg: p.is_disabled ? "#262A35" : "#005236",
                        color: p.is_disabled ? "#8F8FA0" : "#6FFBBE",
                      }}
                      onClick={() => togglePresetDisabled(p)}
                    >
                      {p.is_disabled ? L("Nonaktif", "Off") : L("Aktif", "Active")}
                    </Button>
                    <Button
                      size="xs"
                      h="24px"
                      px={2}
                      borderRadius="6px"
                      bg="#EEF1F8"
                      color="#4A5065"
                      _dark={{ bg: "#262A35", color: "#C6C5D7" }}
                      onClick={() => openEditPreset(p)}
                    >
                      Edit
                    </Button>
                    <Button
                      size="xs"
                      h="24px"
                      px={2}
                      borderRadius="6px"
                      bg="#FEE2E2"
                      color="#B91C1C"
                      _dark={{ bg: "rgba(147,0,10,0.55)", color: "#FCA5A5" }}
                      onClick={() => deletePreset(p.id)}
                    >
                      {L("Hapus", "Delete")}
                    </Button>
                  </HStack>
                </Flex>

                <Box
                  p={2.5}
                  borderRadius="8px"
                  bg="#FFFFFF"
                  border="1px solid #E2E6F0"
                  fontFamily="mono"
                  fontSize="11.5px"
                  color="#334155"
                  whiteSpace="pre-wrap"
                  wordBreak="break-all"
                  _dark={{ bg: "#0A0E18", borderColor: "#282E40", color: "#CBD5E1" }}
                >
                  {p.payload}
                </Box>
              </Box>
            ))}

            {editingPresetId !== null && (
              <Box
                p={3.5}
                borderRadius="10px"
                bg="#F4F6FB"
                border="1px solid #C7D2FE"
                _dark={{ bg: "#121622", borderColor: "#3D4670" }}
              >
                <SimpleGrid columns={{ base: 1, md: 2 }} spacing={2.5} mb={2.5}>
                  <Box>
                    <Text fontSize="11px" fontWeight="600" mb={1} color="#687086">
                      {L("Nama Paket / Remark", "Preset Name / Remark")} *
                    </Text>
                    <Input
                      {...fieldInputProps}
                      placeholder="Contoh: XL EDU / Flexy Hallo"
                      value={presetDraft.name}
                      onChange={(e) =>
                        setPresetDraft((d) => ({ ...d, name: e.target.value }))
                      }
                    />
                  </Box>
                  <SimpleGrid columns={2} spacing={2}>
                    <Box>
                      <Text fontSize="11px" fontWeight="600" mb={1} color="#687086">
                        Mode
                      </Text>
                      <Select
                        {...fieldInputProps}
                        value={presetDraft.mode}
                        onChange={(e) =>
                          setPresetDraft((d) => ({ ...d, mode: e.target.value }))
                        }
                      >
                        <option value="WS TLS">WS TLS</option>
                        <option value="WS NTLS">WS NTLS</option>
                        <option value="WS Direct">WS Direct</option>
                        <option value="SSL">SSL</option>
                      </Select>
                    </Box>
                    <Box>
                      <Text fontSize="11px" fontWeight="600" mb={1} color="#687086">
                        Port ({L("opsional", "optional")})
                      </Text>
                      <Input
                        {...fieldInputProps}
                        type="number"
                        placeholder="443 / 80 / 8880"
                        value={presetDraft.port}
                        onChange={(e) =>
                          setPresetDraft((d) => ({ ...d, port: e.target.value }))
                        }
                      />
                    </Box>
                  </SimpleGrid>
                  <Box>
                    <Text fontSize="11px" fontWeight="600" mb={1} color="#687086">
                      Bug / Server ({L("opsional", "optional")})
                    </Text>
                    <Input
                      {...fieldInputProps}
                      fontFamily="mono"
                      placeholder="104.17.2.81 / support.zoom.us"
                      value={presetDraft.bug_host}
                      onChange={(e) =>
                        setPresetDraft((d) => ({ ...d, bug_host: e.target.value }))
                      }
                    />
                  </Box>
                  <Box>
                    <Text fontSize="11px" fontWeight="600" mb={1} color="#687086">
                      SNI ({L("opsional", "optional")})
                    </Text>
                    <Input
                      {...fieldInputProps}
                      fontFamily="mono"
                      placeholder="support.zoom.us"
                      value={presetDraft.sni}
                      onChange={(e) =>
                        setPresetDraft((d) => ({ ...d, sni: e.target.value }))
                      }
                    />
                  </Box>
                  <Box>
                    <Text fontSize="11px" fontWeight="600" mb={1} color="#687086">
                      Proxy ({L("opsional", "optional")})
                    </Text>
                    <Input
                      {...fieldInputProps}
                      fontFamily="mono"
                      placeholder="104.17.2.81:80 / proxy.host:8080"
                      value={presetDraft.proxy}
                      onChange={(e) =>
                        setPresetDraft((d) => ({ ...d, proxy: e.target.value }))
                      }
                    />
                  </Box>
                </SimpleGrid>

                <Box mb={2}>
                  <Flex justify="space-between" align="center" mb={1} flexWrap="wrap" gap={1}>
                    <Text fontSize="11px" fontWeight="600" color="#687086">
                      Payload WS *
                    </Text>
                    <Flex gap={1} flexWrap="wrap">
                      {PAYLOAD_VARS.map((v) => (
                        <Box
                          key={v}
                          as="button"
                          type="button"
                          px={1.5}
                          py={0.5}
                          borderRadius="4px"
                          fontSize="10px"
                          fontFamily="mono"
                          bg="rgba(88,101,242,0.14)"
                          color="#818CF8"
                          _hover={{ bg: "rgba(88,101,242,0.25)" }}
                          onClick={() => appendVar(v)}
                        >
                          {v}
                        </Box>
                      ))}
                    </Flex>
                  </Flex>
                  <Textarea
                    rows={3}
                    fontFamily="mono"
                    fontSize="12px"
                    borderRadius="8px"
                    bg="#FFFFFF"
                    borderColor="#D5DAE6"
                    _dark={{ bg: "#0A0E18", borderColor: "#32384A", color: "#DFE2F1" }}
                    value={presetDraft.payload}
                    onChange={(e) =>
                      setPresetDraft((d) => ({ ...d, payload: e.target.value }))
                    }
                  />
                </Box>

                <Flex justify="flex-end" gap={2} mt={2}>
                  <Button
                    size="xs"
                    h="30px"
                    variant="ghost"
                    onClick={() => setEditingPresetId(null)}
                  >
                    {L("Batal", "Cancel")}
                  </Button>
                  <Button
                    size="xs"
                    h="30px"
                    px={3.5}
                    bg="#5865F2"
                    color="#FFFFFF"
                    _hover={{ bg: "#4752D6" }}
                    isLoading={savingPreset}
                    onClick={savePreset}
                  >
                    {L("Simpan Payload", "Save Payload")}
                  </Button>
                </Flex>
              </Box>
            )}
          </VStack>
        )}
      </Box>
    </VStack>
  );
};
