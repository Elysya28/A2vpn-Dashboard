import { Box, Button, Flex, HStack, Menu, MenuButton, MenuItem, MenuList, Text } from "@chakra-ui/react";
import { useDashboard } from "contexts/DashboardContext";
import { FC } from "react";
import { useTranslation } from "react-i18next";
import { setUsersPerPageLimitSize } from "utils/userPreferenceStorage";
import { MaterialIcon } from "./MaterialIcon";

const MINIMAL_PAGE_ITEM_COUNT = 5;

function generatePageItems(total: number, current: number, width: number) {
  if (width < MINIMAL_PAGE_ITEM_COUNT) {
    throw new Error(
      `Must allow at least ${MINIMAL_PAGE_ITEM_COUNT} page items`
    );
  }
  if (width % 2 === 0) {
    throw new Error("Must allow odd number of page items");
  }
  if (total <= 0) {
    return [0];
  }
  if (total < width) {
    return [...new Array(total).keys()];
  }
  const left = Math.max(
    0,
    Math.min(total - width, current - Math.floor(width / 2))
  );
  const items: (string | number)[] = new Array(width);
  for (let i = 0; i < width; i += 1) {
    items[i] = i + left;
  }
  if ((items[0] as number) > 0) {
    items[0] = 0;
    items[1] = "prev-more";
  }
  if ((items[items.length - 1] as number) < total - 1) {
    items[items.length - 1] = total - 1;
    items[items.length - 2] = "next-more";
  }
  return items;
}

export const Pagination: FC = () => {
  const {
    filters,
    onFilterChange,
    users: { total },
  } = useDashboard();
  const { limit: perPage, offset } = filters;
  const { t } = useTranslation();

  const currentPerPage = perPage || 10;
  const page = Math.floor((offset || 0) / currentPerPage);
  const noPages = Math.ceil(total / currentPerPage);
  const pages = generatePageItems(noPages, page, 7);

  const changePage = (nextPage: number) => {
    if (nextPage < 0 || (noPages > 0 && nextPage >= noPages)) return;
    onFilterChange({
      ...filters,
      offset: nextPage * currentPerPage,
    });
  };

  const handlePageSizeChange = (newLimit: number) => {
    onFilterChange({
      ...filters,
      offset: 0,
      limit: newLimit,
    });
    setUsersPerPageLimitSize(String(newLimit));
  };

  const sizeOptions = Array.from(
    new Set([10, 25, 50, 100, currentPerPage])
  ).sort((a, b) => a - b);

  const prevDisabled = page <= 0 || noPages <= 1;
  const nextDisabled = page + 1 >= noPages || noPages <= 1;

  return (
    <Flex
      direction={{ base: "column", md: "row" }}
      alignItems="center"
      justifyContent="space-between"
      gap={3.5}
      w="full"
      pt={1}
    >
      <HStack spacing={2.5} order={{ base: 2, md: 1 }}>
        <Menu placement="top-start" autoSelect={false}>
          <MenuButton
            as={Button}
            aria-label="Items per page"
            h="34px"
            minW="74px"
            px={3}
            fontSize="12px"
            fontWeight="600"
            borderRadius="8px"
            border="1px solid #D5DAE6"
            bg="#FFFFFF"
            color="#141824"
            _hover={{ bg: "#EEF1F8", borderColor: "#B8C0D4" }}
            _active={{ bg: "#EEF1F8" }}
            _dark={{
              bg: "#1B1F2A",
              borderColor: "#32384A",
              color: "#DFE2F1",
              _hover: { bg: "#262A35", borderColor: "#454D66" },
              _active: { bg: "#262A35" },
            }}
            rightIcon={<MaterialIcon name="expand_more" size={16} />}
            className="tabular-nums"
          >
            {currentPerPage}
          </MenuButton>
          <MenuList
            minW="88px"
            py={1}
            borderRadius="10px"
            border="1px solid #D5DAE6"
            bg="#FFFFFF"
            boxShadow="0 10px 30px rgba(15, 23, 42, 0.14)"
            _dark={{
              bg: "#1B1F2A",
              borderColor: "#32384A",
              boxShadow: "0 12px 32px rgba(0, 0, 0, 0.55)",
            }}
          >
            {sizeOptions.map((opt) => {
              const selected = opt === currentPerPage;
              return (
                <MenuItem
                  key={opt}
                  onClick={() => handlePageSizeChange(opt)}
                  fontSize="12px"
                  fontWeight={selected ? "700" : "500"}
                  className="tabular-nums"
                  bg={selected ? "#EEF1F8" : "transparent"}
                  color={selected ? "#4338CA" : "#141824"}
                  _hover={{ bg: "#EEF1F8" }}
                  _dark={{
                    bg: selected ? "#262A35" : "transparent",
                    color: selected ? "#818CF8" : "#DFE2F1",
                    _hover: { bg: "#262A35" },
                  }}
                >
                  {opt}
                </MenuItem>
              );
            })}
          </MenuList>
        </Menu>
        <Text
          fontSize="12px"
          lineHeight="16px"
          color="#4A5065"
          _dark={{ color: "#C6C5D7" }}
          whiteSpace="nowrap"
        >
          {t("itemsPerPage")}
        </Text>
      </HStack>

      <HStack
        as="nav"
        aria-label="Pagination"
        order={{ base: 1, md: 2 }}
        spacing={0}
        h="34px"
        borderRadius="8px"
        border="1px solid #D5DAE6"
        bg="#FFFFFF"
        _dark={{ borderColor: "#32384A", bg: "#1B1F2A" }}
        overflow="hidden"
      >
        <Box
          as="button"
          type="button"
          disabled={prevDisabled}
          onClick={() => changePage(page - 1)}
          display="inline-flex"
          alignItems="center"
          h="full"
          gap={1}
          px={3}
          fontSize="12px"
          fontWeight="600"
          letterSpacing="0.3px"
          color="#4A5065"
          opacity={prevDisabled ? 0.45 : 1}
          cursor={prevDisabled ? "not-allowed" : "pointer"}
          transition="all 120ms ease-out"
          _hover={prevDisabled ? undefined : { bg: "#EEF1F8", color: "#141824" }}
          _dark={{
            color: "#C6C5D7",
            _hover: prevDisabled
              ? undefined
              : { bg: "#262A35", color: "#DFE2F1" },
          }}
        >
          <MaterialIcon name="arrow_back" size={16} />
          <span>{t("previous")}</span>
        </Box>

        {pages.map((pageIndex) => {
          if (typeof pageIndex === "string") {
            return (
              <Flex
                key={pageIndex}
                alignItems="center"
                h="full"
                px={3}
                fontSize="12px"
                fontWeight="600"
                borderLeft="1px solid #D5DAE6"
                color="#4A5065"
                _dark={{ borderColor: "#32384A", color: "#8F8FA0" }}
              >
                …
              </Flex>
            );
          }
          const isActive = pageIndex === page;
          return (
            <Box
              as="button"
              type="button"
              key={pageIndex}
              aria-current={isActive ? "page" : undefined}
              onClick={() => changePage(pageIndex)}
              display="inline-flex"
              alignItems="center"
              h="full"
              px={3.5}
              fontSize="12px"
              fontWeight="600"
              letterSpacing="0.3px"
              borderLeft="1px solid #D5DAE6"
              bg={isActive ? "#EEF1F8" : "transparent"}
              color={isActive ? "#141824" : "#4A5065"}
              transition="all 120ms ease-out"
              _hover={{ bg: "#EEF1F8", color: "#141824" }}
              _dark={{
                borderColor: "#32384A",
                bg: isActive ? "#262A35" : "transparent",
                color: isActive ? "#DFE2F1" : "#C6C5D7",
                _hover: { bg: "#262A35", color: "#DFE2F1" },
              }}
              className="tabular-nums"
            >
              {pageIndex + 1}
            </Box>
          );
        })}

        <Box
          as="button"
          type="button"
          disabled={nextDisabled}
          onClick={() => changePage(page + 1)}
          display="inline-flex"
          alignItems="center"
          h="full"
          gap={1}
          px={3}
          fontSize="12px"
          fontWeight="600"
          letterSpacing="0.3px"
          borderLeft="1px solid #D5DAE6"
          color="#4A5065"
          opacity={nextDisabled ? 0.45 : 1}
          cursor={nextDisabled ? "not-allowed" : "pointer"}
          transition="all 120ms ease-out"
          _hover={nextDisabled ? undefined : { bg: "#EEF1F8", color: "#141824" }}
          _dark={{
            borderColor: "#32384A",
            color: "#C6C5D7",
            _hover: nextDisabled
              ? undefined
              : { bg: "#262A35", color: "#DFE2F1" },
          }}
        >
          <span>{t("next")}</span>
          <MaterialIcon name="arrow_forward" size={16} />
        </Box>
      </HStack>
    </Flex>
  );
};
