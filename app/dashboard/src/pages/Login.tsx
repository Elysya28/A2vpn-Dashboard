import {
  Alert,
  AlertDescription,
  AlertIcon,
  Box,
  Button,
  Flex,
  FormControl,
  FormErrorMessage,
  FormLabel,
  Grid,
  Heading,
  HStack,
  Input as ChakraInput,
  InputGroup,
  InputLeftElement,
  InputRightElement,
  Text,
  useColorMode,
  VStack,
} from "@chakra-ui/react";
import { zodResolver } from "@hookform/resolvers/zod";
import { ReactComponent as Logo } from "assets/logo.svg";
import { Footer } from "components/Footer";
import { Language } from "components/Language";
import { MaterialIcon } from "components/MaterialIcon";
import { useDashboard } from "contexts/DashboardContext";
import { FC, useEffect, useState } from "react";
import { FieldValues, useForm } from "react-hook-form";
import { useTranslation } from "react-i18next";
import { useLocation, useNavigate } from "react-router-dom";
import { fetch } from "service/http";
import { removeAuthToken, setAuthToken } from "utils/authStorage";
import { updateThemeColor } from "utils/themeColor";
import { z } from "zod";

const schema = z.object({
  username: z.string().min(1, "login.fieldRequired"),
  password: z.string().min(1, "login.fieldRequired"),
});

export const Login: FC = () => {
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const navigate = useNavigate();
  const { t, i18n } = useTranslation();
  const isEn = (i18n.language || "id").toLowerCase().startsWith("en");
  const L = (idText: string, enText: string) => (isEn ? enText : idText);
  const { colorMode, toggleColorMode } = useColorMode();
  const { version } = useDashboard();
  const location = useLocation();
  const {
    register,
    formState: { errors },
    handleSubmit,
  } = useForm({
    resolver: zodResolver(schema),
  });

  useEffect(() => {
    removeAuthToken();
    if (location.pathname !== "/login") {
      navigate("/login", { replace: true });
    }
  }, []);

  const login = (values: FieldValues) => {
    setError("");
    const formData = new FormData();
    formData.append("username", values.username);
    formData.append("password", values.password);
    formData.append("grant_type", "password");
    setLoading(true);
    fetch("/admin/token", { method: "post", body: formData })
      .then(({ access_token: token }) => {
        setAuthToken(token);
        navigate("/");
      })
      .catch((err) => {
        setError(
          err?.response?._data?.detail ||
            L("Login gagal, periksa username & password", "Login failed")
        );
      })
      .finally(setLoading.bind(null, false));
  };

  const inputStyle = {
    h: "42px",
    fontSize: "14px",
    borderRadius: "8px",
    bg: "#F7F8FC",
    border: "1px solid #D5DAE6",
    color: "#141824",
    _placeholder: { color: "#8F8FA0" },
    _hover: { borderColor: "#9BA3B8" },
    _focus: {
      borderColor: "#5865F2",
      boxShadow: "0 0 0 1px #5865F2",
      bg: "#FFFFFF",
    },
    _dark: {
      bg: "#262A35",
      borderColor: "#454655",
      color: "#DFE2F1",
      _placeholder: { color: "#8F8FA0" },
      _hover: { borderColor: "#5C6075" },
      _focus: {
        borderColor: "#BEC2FF",
        boxShadow: "0 0 0 1px #BEC2FF",
        bg: "#262A35",
      },
    },
  };

  return (
    <Flex
      direction="column"
      justifyContent="space-between"
      minH="100vh"
      w="full"
      bg="#F4F6FB"
      _dark={{ bg: "#0F131E" }}
    >
      <Flex
        direction="column"
        justifyContent="space-between"
        flex="1"
        w="full"
        maxW="1280px"
        mx="auto"
        px={{ base: 4, sm: 6 }}
        py={{ base: 4, sm: 6 }}
      >
        {/* Top Utility Bar */}
        <HStack justifyContent="flex-end" w="full" spacing={2}>
          <Box
            as="button"
            type="button"
            aria-label="Toggle theme"
            onClick={() => {
              updateThemeColor(colorMode === "dark" ? "light" : "dark");
              toggleColorMode();
            }}
            display="inline-flex"
            alignItems="center"
            justifyContent="center"
            w="36px"
            h="36px"
            borderRadius="8px"
            bg="#FFFFFF"
            border="1px solid #D5DAE6"
            color="#4A5065"
            transition="all 120ms ease-out"
            _hover={{ bg: "#EEF1F8", color: "#141824" }}
            _dark={{
              bg: "#1B1F2A",
              borderColor: "#32384A",
              color: "#C6C5D7",
              _hover: { bg: "#262A35", color: "#DFE2F1" },
            }}
          >
            <MaterialIcon
              name={colorMode === "dark" ? "light_mode" : "dark_mode"}
              size={18}
            />
          </Box>
          <Language />
        </HStack>

        {/* Centered Split Card */}
        <Flex
          as="main"
          flex="1"
          w="full"
          justifyContent="center"
          alignItems="center"
          py={{ base: 6, md: 8 }}
        >
          <Grid
            w="full"
            maxW="896px"
            templateColumns={{ base: "1fr", md: "5fr 7fr" }}
            bg="#FFFFFF"
            border="1px solid #D5DAE6"
            _dark={{ bg: "#1B1F2A", borderColor: "#32384A" }}
            borderRadius="16px"
            overflow="hidden"
            boxShadow="0 16px 40px -16px rgba(15, 19, 30, 0.14)"
          >
            {/* Left Brand Showcase Panel */}
            <Flex
              as="aside"
              direction="column"
              justify="space-between"
              gap={8}
              p={{ base: 6, md: 8 }}
              bg="#F7F9FD"
              borderBottom={{ base: "1px solid #D5DAE6", md: "none" }}
              borderRight={{ base: "none", md: "1px solid #D5DAE6" }}
              _dark={{
                bg: "#171B26",
                borderColor: "#32384A",
              }}
            >
              <VStack align="stretch" spacing={6}>
                {/* Brand Mark + Version */}
                <HStack spacing={3}>
                  <Flex
                    w="44px"
                    h="44px"
                    borderRadius="10px"
                    bgGradient="linear(135deg, #5865F2, #3A46C8)"
                    border="1px solid rgba(190, 194, 255, 0.28)"
                    align="center"
                    justify="center"
                    flexShrink={0}
                  >
                    <Box as={Logo} w="28px" h="28px" color="#FFFFFF" />
                  </Flex>
                  <Flex direction="column">
                    <Text
                      fontFamily="heading"
                      fontSize="18px"
                      lineHeight="24px"
                      fontWeight="700"
                      color="#141824"
                      _dark={{ color: "#DFE2F1" }}
                    >
                      A2vpn
                    </Text>
                    <Text
                      fontFamily="mono"
                      fontSize="12px"
                      lineHeight="16px"
                      color="#687086"
                      _dark={{ color: "#8F8FA0" }}
                    >
                      {version ? `v${version}` : "v1.0.14"}
                    </Text>
                  </Flex>
                </HStack>

                <VStack align="stretch" spacing={2}>
                  <Heading
                    as="h2"
                    fontFamily="heading"
                    fontSize="22px"
                    lineHeight="28px"
                    letterSpacing="-0.25px"
                    fontWeight="700"
                    color="#141824"
                    _dark={{ color: "#DFE2F1" }}
                  >
                    {L("Kontrol Node VPN & User", "VPN Node & User Control")}
                  </Heading>
                  <Text
                    fontSize="14px"
                    lineHeight="20px"
                    color="#687086"
                    _dark={{ color: "#8F8FA0" }}
                  >
                    {L(
                      "Kelola akun Xray & SSH, kuota bandwidth, dan telemetri server real-time dalam satu panel.",
                      "Manage Xray & SSH accounts, bandwidth quotas, and real-time server telemetry from one panel."
                    )}
                  </Text>
                </VStack>
              </VStack>

              {/* Feature Status Bullets */}
              <VStack
                align="stretch"
                spacing={2.5}
                pt={4}
                borderTop="1px solid #D5DAE6"
                _dark={{ borderColor: "#32384A" }}
              >
                <HStack spacing={2.5}>
                  <Box
                    w="8px"
                    h="8px"
                    borderRadius="full"
                    bg="#10B981"
                    _dark={{ bg: "#4EDEA3" }}
                    flexShrink={0}
                  />
                  <Text
                    fontSize="12.5px"
                    color="#4A5065"
                    _dark={{ color: "#C6C5D7" }}
                  >
                    Xray Core &amp; SSH Over WebSocket
                  </Text>
                </HStack>
                <HStack spacing={2.5}>
                  <Box
                    w="8px"
                    h="8px"
                    borderRadius="full"
                    bg="#5865F2"
                    _dark={{ bg: "#BEC2FF" }}
                    flexShrink={0}
                  />
                  <Text
                    fontSize="12.5px"
                    color="#4A5065"
                    _dark={{ color: "#C6C5D7" }}
                  >
                    {L(
                      "Sinkronisasi Traffic & Kuota Multi-Node",
                      "Multi-Node Traffic & Quota Sync"
                    )}
                  </Text>
                </HStack>
                <HStack spacing={2.5}>
                  <Box
                    w="8px"
                    h="8px"
                    borderRadius="full"
                    bg="#F59E0B"
                    _dark={{ bg: "#FFB689" }}
                    flexShrink={0}
                  />
                  <Text
                    fontSize="12.5px"
                    color="#4A5065"
                    _dark={{ color: "#C6C5D7" }}
                  >
                    {L(
                      "Telemetri Resource VPS Real-Time",
                      "Live VPS Resource Telemetry"
                    )}
                  </Text>
                </HStack>
              </VStack>
            </Flex>

            {/* Right Login Form Panel */}
            <Flex
              direction="column"
              justify="center"
              gap={6}
              p={{ base: 6, md: 8 }}
            >
              <VStack align="stretch" spacing={1}>
                <Heading
                  as="h1"
                  fontFamily="heading"
                  fontSize="22px"
                  lineHeight="28px"
                  letterSpacing="-0.25px"
                  fontWeight="700"
                  color="#141824"
                  _dark={{ color: "#DFE2F1" }}
                >
                  {t("login.loginYourAccount")}
                </Heading>
                <Text
                  fontSize="14px"
                  lineHeight="20px"
                  color="#687086"
                  _dark={{ color: "#8F8FA0" }}
                >
                  {t("login.welcomeBack")}
                </Text>
              </VStack>

              <form onSubmit={handleSubmit(login)}>
                <VStack align="stretch" spacing={4}>
                  <FormControl isInvalid={Boolean(errors?.username)}>
                    <FormLabel
                      fontSize="12px"
                      fontWeight="600"
                      letterSpacing="0.3px"
                      mb={1.5}
                      color="#4A5065"
                      _dark={{ color: "#C6C5D7" }}
                    >
                      {t("username")}
                    </FormLabel>
                    <InputGroup>
                      <InputLeftElement
                        h="42px"
                        pointerEvents="none"
                        color="#8F8FA0"
                      >
                        <MaterialIcon name="person" size={18} />
                      </InputLeftElement>
                      <ChakraInput
                        {...inputStyle}
                        pl="38px"
                        autoComplete="username"
                        placeholder={L("Masukkan username", "Enter username")}
                        {...register("username")}
                      />
                    </InputGroup>
                    {errors?.username?.message && (
                      <FormErrorMessage fontSize="12px">
                        {t(errors.username.message as string)}
                      </FormErrorMessage>
                    )}
                  </FormControl>

                  <FormControl isInvalid={Boolean(errors?.password)}>
                    <FormLabel
                      fontSize="12px"
                      fontWeight="600"
                      letterSpacing="0.3px"
                      mb={1.5}
                      color="#4A5065"
                      _dark={{ color: "#C6C5D7" }}
                    >
                      {t("password")}
                    </FormLabel>
                    <InputGroup>
                      <InputLeftElement
                        h="42px"
                        pointerEvents="none"
                        color="#8F8FA0"
                      >
                        <MaterialIcon name="lock" size={18} />
                      </InputLeftElement>
                      <ChakraInput
                        {...inputStyle}
                        pl="38px"
                        pr="42px"
                        type={showPassword ? "text" : "password"}
                        autoComplete="current-password"
                        placeholder={L("Masukkan password", "Enter password")}
                        {...register("password")}
                      />
                      <InputRightElement h="42px" w="40px">
                        <Box
                          as="button"
                          type="button"
                          aria-label={
                            showPassword
                              ? L("Sembunyikan password", "Hide password")
                              : L("Tampilkan password", "Show password")
                          }
                          onClick={() => setShowPassword((prev) => !prev)}
                          display="inline-flex"
                          alignItems="center"
                          justifyContent="center"
                          w="28px"
                          h="28px"
                          borderRadius="6px"
                          color="#8F8FA0"
                          transition="color 120ms ease-out"
                          _hover={{ color: "#141824" }}
                          _dark={{ _hover: { color: "#DFE2F1" } }}
                        >
                          <MaterialIcon
                            name={showPassword ? "visibility_off" : "visibility"}
                            size={18}
                          />
                        </Box>
                      </InputRightElement>
                    </InputGroup>
                    {errors?.password?.message && (
                      <FormErrorMessage fontSize="12px">
                        {t(errors.password.message as string)}
                      </FormErrorMessage>
                    )}
                  </FormControl>

                  {error && (
                    <Alert status="error" borderRadius="8px" fontSize="13px">
                      <AlertIcon />
                      <AlertDescription>{error}</AlertDescription>
                    </Alert>
                  )}

                  <Button
                    isLoading={loading}
                    type="submit"
                    mt={1}
                    w="full"
                    h="42px"
                    fontSize="14px"
                    fontWeight="600"
                    borderRadius="8px"
                    bg="#5865F2"
                    color="#FFFFFF"
                    _hover={{ bg: "#4752C4" }}
                    _active={{ bg: "#3C45A5" }}
                    leftIcon={<MaterialIcon name="login" size={18} />}
                  >
                    {t("login")}
                  </Button>
                </VStack>
              </form>
            </Flex>
          </Grid>
        </Flex>

        <Footer />
      </Flex>
    </Flex>
  );
};

export default Login;
