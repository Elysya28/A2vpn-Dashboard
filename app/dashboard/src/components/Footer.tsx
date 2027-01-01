import { Box, BoxProps, Text } from "@chakra-ui/react";
import { useDashboard } from "contexts/DashboardContext";
import { FC } from "react";

export const Footer: FC<BoxProps> = (props) => {
  const { version } = useDashboard();
  return (
    <Box as="footer" w="full" pt={6} pb={2} textAlign="center" {...props}>
      <Text
        fontSize="12px"
        lineHeight="16px"
        letterSpacing="0.1px"
        color="#6E748A"
        _dark={{ color: "#8F8FA0" }}
      >
        <Text
          as="span"
          color="#5865F2"
          _dark={{ color: "#BEC2FF" }}
          fontWeight="600"
        >
          A2vpn
        </Text>{" "}
        {`v${version || "1.0.14"}`}
      </Text>
    </Box>
  );
};
