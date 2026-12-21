import { Box, BoxProps, Flex, FlexProps } from "@chakra-ui/react";
import { FC, ReactNode } from "react";

export const PagePanel: FC<{ isOpen: boolean; children?: ReactNode } & BoxProps> = ({
  isOpen,
  children,
  ...rest
}) => {
  if (!isOpen) return null;
  return (
    <Box
      w="full"
      bg="#FFFFFF"
      border="1px solid #D5DAE6"
      borderRadius="14px"
      overflow="hidden"
      _dark={{ bg: "#1B1F2A", borderColor: "#262C3D" }}
      {...rest}
    >
      {children}
    </Box>
  );
};

export const PagePanelHeader: FC<{ children?: ReactNode } & FlexProps> = ({
  children,
  ...rest
}) => (
  <Flex
    px={6}
    py={4}
    align="center"
    justify="space-between"
    gap={4}
    borderBottom="1px solid #D5DAE6"
    _dark={{ borderColor: "#262C3D" }}
    fontWeight="600"
    fontSize="18px"
    {...rest}
  >
    {children}
  </Flex>
);

export const PagePanelBody: FC<{ children?: ReactNode } & BoxProps> = ({
  children,
  ...rest
}) => (
  <Box px={6} py={5} {...rest}>
    {children}
  </Box>
);

export const PagePanelFooter: FC<{ children?: ReactNode } & FlexProps> = ({
  children,
  ...rest
}) => (
  <Flex
    px={6}
    py={4}
    align="center"
    justify="flex-end"
    gap={3}
    borderTop="1px solid #D5DAE6"
    bg="#F7F8FC"
    _dark={{ borderColor: "#262C3D", bg: "#161A25" }}
    {...rest}
  >
    {children}
  </Flex>
);
