import {
  Badge,
  Box,
  Button,
  chakra,
  Flex,
  HStack,
  IconButton,
  Modal,
  ModalBody,
  ModalCloseButton,
  ModalContent,
  ModalHeader,
  ModalOverlay,
  Text,
  VStack,
  useToast,
} from "@chakra-ui/react";
import {
  ChevronLeftIcon,
  ChevronRightIcon,
  QrCodeIcon,
} from "@heroicons/react/24/outline";
import { QRCodeCanvas } from "qrcode.react";
import { FC, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import Slider from "react-slick";
import "slick-carousel/slick/slick-theme.css";
import "slick-carousel/slick/slick.css";
import { useDashboard } from "../contexts/DashboardContext";
import { copyTextToClipboard, parseProxyLinkMeta } from "../utils/proxyLinks";
import { Icon } from "./Icon";

const QRCode = chakra(QRCodeCanvas);
const NextIcon = chakra(ChevronRightIcon, {
  baseStyle: {
    w: 6,
    h: 6,
    color: "gray.600",
    _dark: {
      color: "white",
    },
  },
});
const PrevIcon = chakra(ChevronLeftIcon, {
  baseStyle: {
    w: 6,
    h: 6,
    color: "gray.600",
    _dark: {
      color: "white",
    },
  },
});
const QRIcon = chakra(QrCodeIcon, {
  baseStyle: {
    w: 5,
    h: 5,
  },
});

export const QRCodeDialog: FC = () => {
  const { QRcodeLinks, setQRCode, setSubLink, subscribeUrl } = useDashboard();
  const isOpen = QRcodeLinks !== null;
  const [index, setIndex] = useState(0);
  const sliderRef = useRef<Slider | null>(null);
  const toast = useToast();
  const { t } = useTranslation();

  useEffect(() => {
    setIndex(0);
  }, [QRcodeLinks]);

  const onClose = () => {
    setQRCode(null);
    setSubLink(null);
  };

  const links = QRcodeLinks || [];
  const parsedLinks = links.map((link) => parseProxyLinkMeta(link));
  const activeMeta = parsedLinks[index] || parsedLinks[0];

  const handleCopyActive = async (value: string, label: string) => {
    const ok = await copyTextToClipboard(value);
    if (ok) {
      toast({
        title: `${label} ${t("usersTable.copied").toLowerCase()}`,
        status: "success",
        duration: 1800,
        isClosable: true,
      });
    }
  };

  const subscribeQrLink = String(subscribeUrl).startsWith("/")
    ? window.location.origin + subscribeUrl
    : String(subscribeUrl);

  return (
    <Modal isOpen={isOpen} onClose={onClose}>
      <ModalOverlay bg="blackAlpha.300" backdropFilter="blur(10px)" />
      <ModalContent mx="3" w="fit-content" maxW="3xl">
        <ModalHeader pt={6}>
          <Icon color="primary">
            <QRIcon color="white" />
          </Icon>
        </ModalHeader>
        <ModalCloseButton mt={3} />
        {QRcodeLinks && (
          <ModalBody
            gap={{
              base: "20px",
              lg: "50px",
            }}
            pr={{
              lg: "60px",
            }}
            px={{
              base: "50px",
            }}
            display="flex"
            justifyContent="center"
            flexDirection={{
              base: "column",
              lg: "row",
            }}
          >
            {subscribeUrl && (
              <VStack>
                <QRCode
                  mx="auto"
                  size={300}
                  p="2"
                  level={"L"}
                  includeMargin={false}
                  value={subscribeQrLink}
                  bg="white"
                />
                <Text display="block" textAlign="center" pb={3} mt={1}>
                  {t("qrcodeDialog.sublink")}
                </Text>
              </VStack>
            )}
            <Box w="320px" maxW="full">
              {parsedLinks.length > 1 && (
                <Flex gap={1.5} flexWrap="wrap" justify="center" mb={3}>
                  {parsedLinks.map((meta, i) => {
                    const active = i === index;
                    return (
                      <Button
                        key={`${meta.shortLabel}-${i}`}
                        size="xs"
                        variant={active ? "solid" : "outline"}
                        colorScheme={meta.isTls ? "green" : meta.isNtls ? "orange" : "purple"}
                        onClick={() => {
                          setIndex(i);
                          sliderRef.current?.slickGoTo(i);
                        }}
                      >
                        {meta.shortLabel}
                      </Button>
                    );
                  })}
                </Flex>
              )}
              <Slider
                ref={sliderRef}
                centerPadding="0px"
                centerMode={true}
                slidesToShow={1}
                slidesToScroll={1}
                dots={false}
                afterChange={setIndex}
                onInit={() => setIndex(0)}
                nextArrow={
                  <IconButton
                    size="sm"
                    position="absolute"
                    display="flex !important"
                    _before={{ content: '""' }}
                    aria-label="next"
                    mr="-4"
                  >
                    <NextIcon />
                  </IconButton>
                }
                prevArrow={
                  <IconButton
                    size="sm"
                    position="absolute"
                    display="flex !important"
                    _before={{ content: '""' }}
                    aria-label="prev"
                    ml="-4"
                  >
                    <PrevIcon />
                  </IconButton>
                }
              >
                {links.map((link, i) => {
                  return (
                    <HStack key={i}>
                      <QRCode
                        mx="auto"
                        size={300}
                        p="2"
                        level={"L"}
                        includeMargin={false}
                        value={link}
                        bg="white"
                      />
                    </HStack>
                  );
                })}
              </Slider>
              <VStack spacing={1.5} pb={3} mt={2}>
                {activeMeta && (
                  <HStack spacing={2}>
                    <Badge
                      colorScheme={activeMeta.isTls ? "green" : activeMeta.isNtls ? "orange" : "purple"}
                      fontSize="xs"
                    >
                      {activeMeta.label}
                    </Badge>
                    <Text fontSize="xs" color="gray.500">
                      {index + 1} / {links.length}
                    </Text>
                  </HStack>
                )}
                {activeMeta && (
                  <HStack w="full" spacing={2}>
                    <Box
                      flex="1"
                      px={2}
                      py={1}
                      borderRadius="md"
                      border="1px solid"
                      borderColor="gray.200"
                      _dark={{ borderColor: "gray.700", bg: "gray.800" }}
                      fontSize="11px"
                      fontFamily="mono"
                      whiteSpace="nowrap"
                      overflow="hidden"
                      textOverflow="ellipsis"
                    >
                      {activeMeta.raw}
                    </Box>
                    <Button
                      size="xs"
                      colorScheme="purple"
                      flexShrink={0}
                      onClick={() => handleCopyActive(activeMeta.raw, activeMeta.shortLabel)}
                    >
                      Salin
                    </Button>
                  </HStack>
                )}
              </VStack>
            </Box>
          </ModalBody>
        )}
      </ModalContent>
    </Modal>
  );
};
