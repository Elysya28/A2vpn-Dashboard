import {
  Box,
  BoxProps,
  Button,
  chakra,
  Flex,
  HStack,
  Input,
  InputGroup,
  InputLeftElement,
  InputRightElement,
  Spinner,
} from "@chakra-ui/react";
import { ArrowPathIcon } from "@heroicons/react/24/outline";
import classNames from "classnames";
import { useDashboard } from "contexts/DashboardContext";
import debounce from "lodash.debounce";
import React, { FC, useState } from "react";
import { useTranslation } from "react-i18next";
import { MaterialIcon } from "./MaterialIcon";

export const ReloadIcon = chakra(ArrowPathIcon, {
  baseStyle: {
    w: 4,
    h: 4,
  },
});

export type FilterProps = {} & BoxProps;

const setSearchField = debounce((search: string) => {
  useDashboard.getState().onFilterChange({
    ...useDashboard.getState().filters,
    offset: 0,
    search,
  });
}, 300);

export const Filters: FC<FilterProps> = ({ ...props }) => {
  const { loading, filters, onFilterChange, refetchUsers, onCreateUser, groups } =
    useDashboard();
  const { t } = useTranslation();
  const [search, setSearch] = useState(filters.search || "");

  const onChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setSearch(e.target.value);
    setSearchField(e.target.value);
  };

  const clear = () => {
    setSearch("");
    onFilterChange({
      ...filters,
      offset: 0,
      search: "",
    });
  };

  const setModeFilter = (mode?: "xray" | "ssh") => {
    onFilterChange({
      ...filters,
      offset: 0,
      mode,
    });
  };

  const modeOptions: { value?: "xray" | "ssh"; label: string; icon?: string }[] = [
    { value: undefined, label: "All" },
    { value: "xray", label: "Xray", icon: "hub" },
    { value: "ssh", label: "SSH", icon: "terminal" },
  ];

  return (
    <Flex
      as="section"
      id="filters"
      aria-label="User filters and actions"
      direction={{ base: "column", md: "row" }}
      alignItems={{ base: "stretch", md: "center" }}
      justifyContent="space-between"
      flexWrap="wrap"
      gap={3}
      w="full"
      {...props}
    >
      <Flex
        direction={{ base: "column", sm: "row" }}
        alignItems={{ base: "stretch", sm: "center" }}
        gap={2.5}
        order={{ base: 2, md: 1 }}
        w={{ base: "full", md: "auto" }}
      >
      <InputGroup
        w={{ base: "full", sm: "260px", lg: "300px" }}
      >
        <InputLeftElement pointerEvents="none" h="38px" pl={1}>
          <Box color="#6E748A" _dark={{ color: "#8F8FA0" }} display="inline-flex">
            <MaterialIcon name="search" size={18} />
          </Box>
        </InputLeftElement>
        <Input
          id="user-search"
          name="a2vpn-user-search"
          autoComplete="off"
          type="search"
          placeholder={t("search")}
          value={search}
          onChange={onChange}
          h="38px"
          pl="36px"
          pr="36px"
          fontSize="14px"
          borderRadius="8px"
          bg="#FFFFFF"
          borderColor="#D5DAE6"
          _placeholder={{ color: "#6E748A" }}
          _focusVisible={{
            borderColor: "#5865F2",
            boxShadow: "0 0 0 1px #5865F2",
          }}
          _dark={{
            bg: "#1B1F2A",
            borderColor: "#32384A",
            color: "#DFE2F1",
            _placeholder: { color: "#8F8FA0" },
            _focusVisible: {
              borderColor: "#BEC2FF",
              boxShadow: "0 0 0 1px #BEC2FF",
            },
          }}
        />
        <InputRightElement h="38px" pr={1}>
          {loading ? (
            <Spinner size="xs" color="#BEC2FF" />
          ) : filters.search && filters.search.length > 0 ? (
            <Box
              as="button"
              type="button"
              onClick={clear}
              aria-label="Clear search"
              display="inline-flex"
              alignItems="center"
              justifyContent="center"
              p={1}
              borderRadius="4px"
              color="#8F8FA0"
              _hover={{ color: "#DFE2F1" }}
            >
              <MaterialIcon name="close" size={16} />
            </Box>
          ) : null}
        </InputRightElement>
      </InputGroup>

      <HStack
        role="group"
        aria-label="Filter by mode"
        spacing={0}
        h="38px"
        p="3px"
        borderRadius="8px"
        bg="#FFFFFF"
        border="1px solid #D5DAE6"
        _dark={{ bg: "#1B1F2A", borderColor: "#32384A" }}
        flexShrink={0}
      >
        {modeOptions.map((opt) => {
          const active = (filters.mode || undefined) === opt.value;
          return (
            <Box
              key={opt.label}
              as="button"
              type="button"
              onClick={() => setModeFilter(opt.value)}
              flex={{ base: 1, sm: "none" }}
              display="inline-flex"
              alignItems="center"
              justifyContent="center"
              gap={1.5}
              h="30px"
              px={3}
              borderRadius="6px"
              fontSize="12px"
              fontWeight="600"
              letterSpacing="0.2px"
              transition="all 120ms ease-out"
              bg={active ? "#5865F2" : "transparent"}
              color={active ? "#FFFDFF" : "#4A5065"}
              _hover={{
                bg: active ? "#4B57E0" : "#EEF1F8",
                color: active ? "#FFFDFF" : "#141824",
              }}
              _dark={{
                bg: active ? "#5865F2" : "transparent",
                color: active ? "#FFFDFF" : "#C6C5D7",
                _hover: {
                  bg: active ? "#4B57E0" : "#262A35",
                  color: active ? "#FFFDFF" : "#DFE2F1",
                },
              }}
            >
              {opt.icon && <MaterialIcon name={opt.icon} size={14} />}
              <span>{opt.label}</span>
            </Box>
          );
        })}
      </HStack>
      </Flex>

      <HStack
        spacing={2.5}
        justifyContent="flex-end"
        order={{ base: 1, md: 2 }}
      >
        <Box
          as="button"
          type="button"
          aria-label="Refresh users"
          disabled={loading}
          onClick={refetchUsers}
          display="inline-flex"
          alignItems="center"
          justifyContent="center"
          w="38px"
          h="38px"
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
            name="refresh"
            size={18}
            className={classNames({ "animate-spin": loading })}
          />
        </Box>

        <Button
          type="button"
          onClick={() => onCreateUser(true)}
          h="38px"
          px={5}
          borderRadius="8px"
          bg="#5865F2"
          color="#FFFDFF"
          fontSize="14px"
          fontWeight="600"
          letterSpacing="0.1px"
          _hover={{ bg: "#3F4CDA" }}
          _active={{ bg: "#313CB8" }}
        >
          {t("createUser")}
        </Button>
      </HStack>
      {groups.length > 0 && (
        <Flex
          w="full"
          gap={1.5}
          flexWrap="wrap"
          alignItems="center"
          order={3}
          pt={0.5}
        >
          <Box
            as="button"
            type="button"
            px={2.5}
            h="28px"
            borderRadius="full"
            fontSize="11.5px"
            fontWeight="600"
            border="1px solid"
            borderColor={filters.group_id === undefined || filters.group_id === null ? "#5865F2" : "#D5DAE6"}
            bg={filters.group_id === undefined || filters.group_id === null ? "rgba(88, 101, 242, 0.14)" : "transparent"}
            color={filters.group_id === undefined || filters.group_id === null ? "#5865F2" : "#64748B"}
            _dark={{
              borderColor: filters.group_id === undefined || filters.group_id === null ? "#5865F2" : "#32384A",
              color: filters.group_id === undefined || filters.group_id === null ? "#A5B4FC" : "#94A3B8",
            }}
            onClick={() => onFilterChange({ ...filters, offset: 0, group_id: undefined })}
          >
            All Groups
          </Box>
          {groups.map((g) => {
            const active = filters.group_id === g.id;
            return (
              <Box
                key={g.id}
                as="button"
                type="button"
                px={2.5}
                h="28px"
                borderRadius="full"
                fontSize="11.5px"
                fontWeight="600"
                display="inline-flex"
                alignItems="center"
                gap={1.5}
                border="1px solid"
                borderColor={active ? g.color : "#D5DAE6"}
                bg={active ? `${g.color}22` : "transparent"}
                color={active ? g.color : "#4A5065"}
                _dark={{
                  borderColor: active ? g.color : "#32384A",
                  color: active ? g.color : "#CBD5E1",
                }}
                onClick={() =>
                  onFilterChange({
                    ...filters,
                    offset: 0,
                    group_id: active ? undefined : g.id,
                  })
                }
              >
                <Box w="7px" h="7px" borderRadius="full" bg={g.color} />
                <span>{g.name}</span>
              </Box>
            );
          })}
        </Flex>
      )}
    </Flex>
  );
};
