import {
  Box,
  Flex,
  HStack,
  Menu,
  MenuButton,
  MenuItem,
  MenuList,
  Text,
} from "@chakra-ui/react";
import { FC, ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { MaterialIcon } from "./MaterialIcon";

type HeaderProps = {
  actions?: ReactNode;
};

export const Language: FC<HeaderProps> = () => {
  const { i18n } = useTranslation();
  const isEn = (i18n.language || "id").toLowerCase().startsWith("en");

  const changeLanguage = (lang: "id" | "en") => {
    i18n.changeLanguage(lang);
  };

  return (
    <Menu placement="bottom-end" isLazy>
      <MenuButton
        as={Box}
        role="button"
        tabIndex={0}
        aria-label={isEn ? "Change language" : "Ganti bahasa"}
        display="inline-flex"
        alignItems="center"
        justifyContent="center"
        h="36px"
        px={2.5}
        borderRadius="8px"
        cursor="pointer"
        bg="#F7F8FC"
        border="1px solid #D5DAE6"
        color="#4A5065"
        transition="all 120ms ease-out"
        _hover={{ bg: "#EEF1F8", color: "#141824" }}
        _focusVisible={{
          outline: "none",
          boxShadow: "0 0 0 2px #BEC2FF",
        }}
        _dark={{
          bg: "#1B1F2A",
          borderColor: "#32384A",
          color: "#C6C5D7",
          _hover: { bg: "#262A35", color: "#DFE2F1" },
        }}
        sx={{
          "& > span": {
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            gap: "6px",
            height: "100%",
          },
        }}
      >
        <Flex alignItems="center" justifyContent="center" gap={1.5}>
          <MaterialIcon name="translate" size={17} />
          <Text fontSize="11.5px" fontWeight="700" letterSpacing="0.03em">
            {isEn ? "EN" : "ID"}
          </Text>
        </Flex>
      </MenuButton>

      <MenuList
        minW="165px"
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
        <MenuItem
          fontSize="13px"
          fontWeight={!isEn ? "700" : "500"}
          bg="transparent"
          color={!isEn ? "#4338CA" : "#141824"}
          _hover={{ bg: "#EEF1F8" }}
          _focus={{ bg: "#EEF1F8" }}
          _dark={{
            bg: "transparent",
            color: !isEn ? "#BEC2FF" : "#DFE2F1",
            _hover: { bg: "#262B3A", color: "#FFFFFF" },
            _focus: { bg: "#262B3A", color: "#FFFFFF" },
          }}
          onClick={() => changeLanguage("id")}
        >
          <HStack w="full" justify="space-between">
            <Text>Bahasa Indonesia</Text>
            {!isEn && <MaterialIcon name="check" size={16} />}
          </HStack>
        </MenuItem>
        <MenuItem
          fontSize="13px"
          fontWeight={isEn ? "700" : "500"}
          bg="transparent"
          color={isEn ? "#4338CA" : "#141824"}
          _hover={{ bg: "#EEF1F8" }}
          _focus={{ bg: "#EEF1F8" }}
          _dark={{
            bg: "transparent",
            color: isEn ? "#BEC2FF" : "#DFE2F1",
            _hover: { bg: "#262B3A", color: "#FFFFFF" },
            _focus: { bg: "#262B3A", color: "#FFFFFF" },
          }}
          onClick={() => changeLanguage("en")}
        >
          <HStack w="full" justify="space-between">
            <Text>English</Text>
            {isEn && <MaterialIcon name="check" size={16} />}
          </HStack>
        </MenuItem>
      </MenuList>
    </Menu>
  );
};
