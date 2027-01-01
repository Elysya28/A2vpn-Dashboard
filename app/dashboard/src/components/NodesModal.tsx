import { PagePanel, PagePanelBody } from "./PagePanel";
import {
  Accordion,
  AccordionButton,
  AccordionIcon,
  AccordionItem,
  AccordionPanel,
  Box,
  Button,
  ButtonProps,
  Checkbox,
  Collapse,
  Flex,
  FormControl,
  FormErrorMessage,
  FormLabel,
  Grid,
  HStack,
  IconButton,
  Input,
  SimpleGrid,
  Spinner,
  Switch,
  Text,
  Tooltip,
  useToast,
  VStack,
} from "@chakra-ui/react";
import { zodResolver } from "@hookform/resolvers/zod";
import {
  FetchNodesQueryKey,
  getNodeDefaultValues,
  NodeSchema,
  NodeType,
  useNodes,
  useNodesQuery,
} from "contexts/NodesContext";
import { FC, ReactNode, useState } from "react";
import { Controller, useForm, UseFormReturn } from "react-hook-form";
import { useTranslation } from "react-i18next";
import {
  UseMutateFunction,
  useMutation,
  useQuery,
  useQueryClient,
} from "react-query";
import { fetch } from "service/http";
import { Status } from "types/User";
import {
  generateErrorMessage,
  generateSuccessMessage,
} from "utils/toastHandler";
import { useDashboard } from "../contexts/DashboardContext";
import { DeleteNodeModal } from "./DeleteNodeModal";
import { MaterialIcon } from "./MaterialIcon";
import { NodeModalStatusBadge } from "./NodeModalStatusBadge";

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
  h: "36px",
  fontSize: "13px",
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
  mb: 1,
  _dark: { color: "#9AA3B8" },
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

type NodeFormType = FC<{
  form: UseFormReturn<NodeType>;
  mutate: UseMutateFunction<unknown, unknown, any>;
  isLoading: boolean;
  submitBtnText: string;
  btnProps?: Partial<ButtonProps>;
  btnLeftAdornment?: ReactNode;
  addAsHost?: boolean;
}>;

const NodeForm: NodeFormType = ({
  form,
  mutate,
  isLoading,
  submitBtnText,
  btnProps = {},
  btnLeftAdornment,
  addAsHost = false,
}) => {
  const { t, i18n } = useTranslation();
  const isEn = (i18n.language || "id").toLowerCase().startsWith("en");
  const L = (idText: string, enText: string) => (isEn ? enText : idText);
  const errors = form.formState?.errors;

  return (
    <form onSubmit={form.handleSubmit((v) => mutate(v))}>
      <VStack align="stretch" spacing={3.5}>
        <Flex gap={3} align="flex-end">
          <FormControl isInvalid={Boolean(errors?.name)} flex="1">
            <FormLabel {...labelProps}>{L("Nama Node", "Node Name")}</FormLabel>
            <Input
              {...inputProps}
              placeholder={L("Contoh: SG-1", "e.g. SG-1")}
              {...form.register("name")}
            />
            <FormErrorMessage fontSize="11.5px">
              {errors?.name?.message as string}
            </FormErrorMessage>
          </FormControl>

          <Controller
            name="status"
            control={form.control}
            render={({ field }) => (
              <Tooltip
                key={field.value}
                placement="top"
                label={
                  field.value !== "disabled" ? "Status: Aktif" : "Status: Nonaktif"
                }
              >
                <HStack
                  h="36px"
                  px={3}
                  borderRadius="8px"
                  bg="#FFFFFF"
                  border="1px solid #D5DAE6"
                  _dark={{ bg: "#12151E", borderColor: "#32384A" }}
                >
                  <Text fontSize="12px" fontWeight="600" color="#687086" _dark={{ color: "#9AA3B8" }}>
                    {L("Aktif", "Active")}
                  </Text>
                  <Switch
                    size="sm"
                    colorScheme="primary"
                    isChecked={field.value !== "disabled"}
                    onChange={(e) => {
                      field.onChange(e.target.checked ? "connecting" : "disabled");
                    }}
                  />
                </HStack>
              </Tooltip>
            )}
          />
        </Flex>

        <FormControl isInvalid={Boolean(errors?.address)}>
          <FormLabel {...labelProps}>{L("Alamat IP / Domain", "IP Address / Domain")}</FormLabel>
          <Input
            {...inputProps}
            fontFamily="mono"
            placeholder={L("sg.domainkamu.com atau 103.x.x.x", "sg.yourdomain.com or 103.x.x.x")}
            {...form.register("address")}
          />
          <FormErrorMessage fontSize="11.5px">
            {errors?.address?.message as string}
          </FormErrorMessage>
        </FormControl>

        <SimpleGrid columns={3} spacing={3}>
          <FormControl isInvalid={Boolean(errors?.port)}>
            <FormLabel {...labelProps}>Service Port</FormLabel>
            <Input
              {...inputProps}
              fontFamily="mono"
              placeholder="62050"
              {...form.register("port")}
            />
            <FormErrorMessage fontSize="11.5px">
              {errors?.port?.message as string}
            </FormErrorMessage>
          </FormControl>

          <FormControl isInvalid={Boolean(errors?.api_port)}>
            <FormLabel {...labelProps}>API Port</FormLabel>
            <Input
              {...inputProps}
              fontFamily="mono"
              placeholder="62051"
              {...form.register("api_port")}
            />
            <FormErrorMessage fontSize="11.5px">
              {errors?.api_port?.message as string}
            </FormErrorMessage>
          </FormControl>

          <FormControl isInvalid={Boolean(errors?.usage_coefficient)}>
            <FormLabel {...labelProps}>{L("Koefisien", "Ratio")}</FormLabel>
            <Input
              {...inputProps}
              fontFamily="mono"
              placeholder="1"
              {...form.register("usage_coefficient")}
            />
            <FormErrorMessage fontSize="11.5px">
              {errors?.usage_coefficient?.message as string}
            </FormErrorMessage>
          </FormControl>
        </SimpleGrid>

        {addAsHost && (
          <Checkbox
            colorScheme="primary"
            size="sm"
            {...form.register("add_as_new_host")}
          >
            <Text fontSize="12.5px" color="#4A5065" _dark={{ color: "#C6C5D7" }}>
              {t("nodes.addHostForEveryInbound")}
            </Text>
          </Checkbox>
        )}

        <HStack spacing={2} pt={1}>
          {btnLeftAdornment}
          <Button
            flex="1"
            type="submit"
            h="36px"
            fontSize="13px"
            fontWeight="600"
            borderRadius="8px"
            bg="#5865F2"
            color="#FFFFFF"
            _hover={{ bg: "#4752C4" }}
            _active={{ bg: "#3C45A5" }}
            isLoading={isLoading}
            {...btnProps}
          >
            {submitBtnText}
          </Button>
        </HStack>
      </VStack>
    </form>
  );
};

type AccordionInboundType = {
  toggleAccordion: () => void;
  node: NodeType;
};

const NodeAccordion: FC<AccordionInboundType> = ({ toggleAccordion, node }) => {
  const { updateNode, reconnectNode, setDeletingNode } = useNodes();
  const queryClient = useQueryClient();
  const toast = useToast();
  const form = useForm<NodeType>({
    defaultValues: node,
    resolver: zodResolver(NodeSchema),
  });
  const handleDeleteNode = setDeletingNode.bind(null, node);

  const { isLoading, mutate } = useMutation(updateNode, {
    onSuccess: () => {
      generateSuccessMessage("Node berhasil diperbarui", toast);
      queryClient.invalidateQueries(FetchNodesQueryKey);
    },
    onError: (e) => {
      generateErrorMessage(e, toast, form);
    },
  });

  const { isLoading: isReconnecting, mutate: reconnect } = useMutation(
    reconnectNode.bind(null, node),
    {
      onSuccess: () => {
        queryClient.invalidateQueries(FetchNodesQueryKey);
      },
    }
  );

  const nodeStatus: Status = isReconnecting
    ? "connecting"
    : node.status
    ? node.status
    : "error";

  return (
    <AccordionItem {...innerCardProps} border="1px solid" overflow="hidden" w="full">
      <AccordionButton
        px={4}
        py={3}
        _hover={{ bg: "rgba(88, 101, 242, 0.05)" }}
        onClick={toggleAccordion}
      >
        <Flex w="full" justify="space-between" align="center" gap={2} pr={2} flexWrap="wrap">
          <Box textAlign="left" minW={0}>
            <Text fontSize="14px" fontWeight="700">
              {node.name}
            </Text>
            <Text fontSize="11.5px" fontFamily="mono" color="#687086" _dark={{ color: "#8E95A9" }}>
              {node.address}:{node.port}
            </Text>
          </Box>
          <HStack spacing={2}>
            {node.xray_version && (
              <Box
                px={2}
                py="2px"
                borderRadius="6px"
                fontSize="11px"
                fontWeight="700"
                bg="#EEF1FF"
                color="#4338CA"
                _dark={{ bg: "#2B3052", color: "#AEB4F4" }}
              >
                Xray {node.xray_version}
              </Box>
            )}
            {node.status && <NodeModalStatusBadge status={nodeStatus} compact />}
          </HStack>
        </Flex>
        <AccordionIcon />
      </AccordionButton>

      <AccordionPanel
        px={4}
        pb={4}
        pt={2}
        borderTop="1px solid #E2E6F0"
        _dark={{ borderColor: "#282D3D" }}
      >
        {nodeStatus === "error" && (
          <Flex
            mb={3}
            px={3.5}
            py={2.5}
            borderRadius="8px"
            justify="space-between"
            align="center"
            gap={3}
            flexWrap="wrap"
            bg="#FEE2E2"
            color="#991B1B"
            _dark={{ bg: "rgba(147, 0, 10, 0.3)", color: "#FFDAD6" }}
          >
            <HStack spacing={2} minW={0}>
              <MaterialIcon name="error" size={16} />
              <Text fontSize="12.5px">{node.message || "Gagal terhubung ke node."}</Text>
            </HStack>
            <Button
              size="xs"
              h="28px"
              px={3}
              borderRadius="6px"
              bg="#991B1B"
              color="#FFFFFF"
              _hover={{ bg: "#7F1D1D" }}
              leftIcon={<MaterialIcon name="refresh" size={14} />}
              onClick={() => reconnect()}
              isLoading={isReconnecting}
            >
              Hubungkan Ulang
            </Button>
          </Flex>
        )}

        <NodeForm
          form={form}
          mutate={mutate}
          isLoading={isLoading}
          submitBtnText="Simpan Perubahan"
          btnLeftAdornment={
            <Tooltip label="Hapus node" placement="top">
              <IconButton
                h="36px"
                w="36px"
                borderRadius="8px"
                colorScheme="red"
                variant="outline"
                aria-label="Hapus node"
                icon={<MaterialIcon name="delete" size={18} />}
                onClick={handleDeleteNode}
              />
            </Tooltip>
          }
        />
      </AccordionPanel>
    </AccordionItem>
  );
};

export const NodesDialog: FC = () => {
  const { isEditingNodes } = useDashboard();
  const { i18n } = useTranslation();
  const isEn = (i18n.language || "id").toLowerCase().startsWith("en");
  const L = (idText: string, enText: string) => (isEn ? enText : idText);
  const toast = useToast();
  const queryClient = useQueryClient();
  const [openAccordions, setOpenAccordions] = useState<Record<string, boolean>>({});
  const [showCertificate, setShowCertificate] = useState(false);

  const { data: nodes, isLoading, isFetching } = useNodesQuery();
  const { data: nodeSettings } = useQuery({
    queryKey: "node-settings",
    queryFn: () =>
      fetch<{
        min_node_version: string;
        certificate: string;
      }>("/node/settings"),
    enabled: isEditingNodes,
  });

  const { addNode } = useNodes();
  const addForm = useForm<NodeType>({
    resolver: zodResolver(NodeSchema),
    defaultValues: {
      ...getNodeDefaultValues(),
      add_as_new_host: false,
    },
  });

  const { isLoading: isAdding, mutate: submitAddNode } = useMutation(addNode, {
    onSuccess: () => {
      generateSuccessMessage(
        `Node "${addForm.getValues("name")}" berhasil ditambahkan`,
        toast
      );
      queryClient.invalidateQueries(FetchNodesQueryKey);
      addForm.reset({
        ...getNodeDefaultValues(),
        add_as_new_host: false,
      });
    },
    onError: (e) => {
      generateErrorMessage(e, toast, addForm);
    },
  });

  const toggleAccordion = (index: number | string) => {
    const key = String(index);
    setOpenAccordions((prev) => {
      const next = { ...prev };
      if (next[key]) delete next[key];
      else next[key] = true;
      return next;
    });
  };

  const copyCertificate = async () => {
    if (!nodeSettings?.certificate) return;
    try {
      await navigator.clipboard.writeText(nodeSettings.certificate);
      toast({
        title: "Sertifikat disalin ke clipboard",
        status: "success",
        duration: 2500,
        isClosable: true,
        position: "top",
      });
    } catch {
      toast({
        title: "Gagal menyalin sertifikat",
        status: "error",
        duration: 3000,
        isClosable: true,
        position: "top",
      });
    }
  };

  const nodeList = nodes || [];
  const connectedCount = nodeList.filter((n) => n.status === "connected").length;
  const errorCount = nodeList.filter((n) => n.status === "error").length;

  return (
    <>
      <PagePanel isOpen={isEditingNodes}>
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
              <MaterialIcon name="hub" size={20} />
            </Flex>
            <Text fontFamily="heading" fontSize="18px" fontWeight="600">
              Node Settings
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
              {nodeList.length} node
            </Box>
          </HStack>

          <Button
            {...refreshBtnProps}
            leftIcon={<MaterialIcon name="refresh" size={16} />}
            isLoading={isFetching}
            onClick={() => queryClient.invalidateQueries(FetchNodesQueryKey)}
          >
            Refresh
          </Button>
        </Flex>

        <PagePanelBody px={{ base: 3.5, md: 6 }} py={{ base: 4, md: 5 }}>
          <VStack align="stretch" spacing={4}>
            <Text fontSize="13px" color="#687086" _dark={{ color: "#9AA3B8" }}>
              {L(
                "Kelola server node Xray tambahan untuk mendistribusikan traffic ke lokasi lain. Akun Xray otomatis disinkronkan ke semua node yang aktif.",
                "Manage additional Xray node servers to distribute traffic across locations. Xray accounts sync automatically to all active nodes."
              )}
            </Text>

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
                  <MaterialIcon name="dns" size={20} />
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
                    {L("Total Node", "Total Nodes")}
                  </Text>
                  <HStack spacing={2} align="baseline" mt={0.5}>
                    <Text fontSize="16px" fontWeight="700" lineHeight="1.2">
                      {nodeList.length}
                    </Text>
                    <Text fontSize="12.5px" color="#687086" _dark={{ color: "#8E95A9" }}>
                      {connectedCount} {L("terhubung", "connected")}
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
                  bg={errorCount > 0 ? "#FEE2E2" : "#DCFCE7"}
                  color={errorCount > 0 ? "#B91C1C" : "#15803D"}
                  _dark={{
                    bg: errorCount > 0 ? "#93000A" : "#005236",
                    color: errorCount > 0 ? "#FFDAD6" : "#6FFBBE",
                  }}
                >
                  <MaterialIcon name={errorCount > 0 ? "error" : "check_circle"} size={20} />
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
                    {L("Status Koneksi", "Connection Status")}
                  </Text>
                  <Text fontSize="16px" fontWeight="700" lineHeight="1.2" mt={0.5}>
                    {errorCount > 0
                      ? `${errorCount} ${L("bermasalah", "error")}`
                      : nodeList.length > 0
                      ? L("Semua normal", "All healthy")
                      : L("Server utama", "Main server")}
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
                  <MaterialIcon name="verified_user" size={20} />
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
                    {L("Min. Versi Node", "Min. Node Version")}
                  </Text>
                  <Text fontSize="16px" fontWeight="700" lineHeight="1.2" mt={0.5} fontFamily="mono">
                    {nodeSettings?.min_node_version || "-"}
                  </Text>
                </Box>
              </Flex>
            </SimpleGrid>

            {/* Main 2-Column Layout */}
            <Grid
              templateColumns={{ base: "1fr", lg: "1.15fr 1fr" }}
              gap={4}
              alignItems="start"
            >
              {/* Left Column: Node List + Client Certificate */}
              <VStack align="stretch" spacing={4}>
                <Box {...cardProps} p={5}>
                  <Flex justify="space-between" align="center" mb={3.5}>
                    <HStack spacing={2}>
                      <MaterialIcon name="dns" size={18} />
                      <Text fontSize="14px" fontWeight="700">
                        {L("Daftar Node Xray", "Xray Nodes")}
                      </Text>
                    </HStack>
                    <Text fontSize="12px" color="#687086" _dark={{ color: "#8E95A9" }}>
                      {L("Klik node untuk edit", "Click a node to edit")}
                    </Text>
                  </Flex>

                  {isLoading ? (
                    <Flex justify="center" py={8}>
                      <Spinner />
                    </Flex>
                  ) : nodeList.length === 0 ? (
                    <Box {...innerCardProps} p={6} textAlign="center">
                      <Box color="#687086" _dark={{ color: "#8E95A9" }} mb={2}>
                        <MaterialIcon name="hub" size={30} />
                      </Box>
                      <Text fontSize="14px" fontWeight="700" mb={1}>
                        {L("Belum ada node tambahan", "No additional nodes yet")}
                      </Text>
                      <Text fontSize="12.5px" color="#687086" _dark={{ color: "#8E95A9" }}>
                        {L(
                          "Saat ini Xray berjalan di server utama saja. Isi formulir di sebelah kanan untuk menghubungkan VPS node baru.",
                          "Xray is currently running on the main server only. Fill out the form on the right to connect a new VPS node."
                        )}
                      </Text>
                    </Box>
                  ) : (
                    <Accordion
                      w="full"
                      allowMultiple
                      index={Object.keys(openAccordions).map((i) => parseInt(i, 10))}
                    >
                      <VStack align="stretch" spacing={2.5}>
                        {nodeList.map((node, index) => (
                          <NodeAccordion
                            key={node.name}
                            toggleAccordion={() => toggleAccordion(index)}
                            node={node}
                          />
                        ))}
                      </VStack>
                    </Accordion>
                  )}
                </Box>

                {/* Node Client Certificate Card */}
                {nodeSettings?.certificate && (
                  <Box {...cardProps} p={5}>
                    <Flex
                      justify="space-between"
                      align={{ base: "stretch", sm: "center" }}
                      direction={{ base: "column", sm: "row" }}
                      gap={3}
                    >
                      <Box>
                        <HStack spacing={2}>
                          <MaterialIcon name="key" size={18} />
                          <Text fontSize="14px" fontWeight="700">
                            {L("Sertifikat Klien Node", "Node Client Certificate")}
                          </Text>
                        </HStack>
                        <Text
                          fontSize="12.5px"
                          color="#687086"
                          _dark={{ color: "#8E95A9" }}
                          mt={0.5}
                        >
                          {L(
                            "Pasang file ini di VPS node (ssl_client_cert.pem) sebelum menghubungkan ke panel utama.",
                            "Install this certificate on the node VPS (ssl_client_cert.pem) before connecting to the main panel."
                          )}
                        </Text>
                      </Box>

                      <HStack spacing={2} flexShrink={0}>
                        <Button
                          as="a"
                          {...secondaryBtnProps}
                          leftIcon={<MaterialIcon name="download" size={16} />}
                          download="ssl_client_cert.pem"
                          href={URL.createObjectURL(
                            new Blob([nodeSettings.certificate], {
                              type: "text/plain",
                            })
                          )}
                        >
                          {L("Unduh", "Download")}
                        </Button>
                        <Button
                          {...secondaryBtnProps}
                          leftIcon={<MaterialIcon name="content_copy" size={15} />}
                          onClick={copyCertificate}
                        >
                          {L("Salin", "Copy")}
                        </Button>
                        <IconButton
                          {...secondaryBtnProps}
                          w="34px"
                          px={0}
                          aria-label={showCertificate ? "Sembunyikan sertifikat" : "Tampilkan sertifikat"}
                          icon={
                            <MaterialIcon
                              name={showCertificate ? "visibility_off" : "visibility"}
                              size={16}
                            />
                          }
                          onClick={() => setShowCertificate((v) => !v)}
                        />
                      </HStack>
                    </Flex>

                    <Collapse in={showCertificate} animateOpacity>
                      <Box
                        mt={3}
                        p={3}
                        borderRadius="8px"
                        bg="#FFFFFF"
                        border="1px solid #E2E6F0"
                        _dark={{ bg: "#12151E", borderColor: "#282D3D" }}
                        fontFamily="mono"
                        fontSize="11px"
                        lineHeight="1.35"
                        whiteSpace="pre"
                        overflowX="auto"
                        maxH="180px"
                      >
                        {nodeSettings.certificate}
                      </Box>
                    </Collapse>
                  </Box>
                )}
              </VStack>

              {/* Right Column: Add New Node Form */}
              <Box {...cardProps} p={5}>
                <HStack spacing={2} mb={1}>
                  <MaterialIcon name="add_circle" size={18} />
                  <Text fontSize="14px" fontWeight="700">
                    {L("Tambah Node Baru", "Add New Node")}
                  </Text>
                </HStack>
                <Text
                  fontSize="12.5px"
                  color="#687086"
                  _dark={{ color: "#8E95A9" }}
                  mb={4}
                >
                  {L("Hubungkan VPS node Xray baru ke panel ini.", "Connect a new Xray node VPS to this panel.")}
                </Text>

                <NodeForm
                  form={addForm}
                  mutate={submitAddNode}
                  isLoading={isAdding}
                  submitBtnText={L("Tambah Node", "Add Node")}
                  addAsHost
                />
              </Box>
            </Grid>
          </VStack>
        </PagePanelBody>
      </PagePanel>
      <DeleteNodeModal deleteCallback={() => setOpenAccordions({})} />
    </>
  );
};
