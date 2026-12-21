import { HStack, Text } from "@chakra-ui/react";
import { FC } from "react";
import { useTranslation } from "react-i18next";
import { Status as UserStatusType } from "types/User";
import { relativeExpiryDate } from "utils/dateFormatter";
import { MaterialIcon } from "./MaterialIcon";

type UserStatusProps = {
  expiryDate?: number | null;
  status: UserStatusType;
  compact?: boolean;
  showDetail?: boolean;
  extraText?: string | null;
};

const statusStyleMap: Record<
  string,
  {
    icon: string;
    lightBg: string;
    lightColor: string;
    darkBg: string;
    darkColor: string;
    darkBorder?: string;
  }
> = {
  active: {
    icon: "wifi",
    lightBg: "#D8F8EA",
    lightColor: "#065F3E",
    darkBg: "#005236",
    darkColor: "#6FFBBE",
  },
  connected: {
    icon: "wifi",
    lightBg: "#D8F8EA",
    lightColor: "#065F3E",
    darkBg: "#005236",
    darkColor: "#6FFBBE",
  },
  on_hold: {
    icon: "schedule",
    lightBg: "#E5E8FF",
    lightColor: "#343D9B",
    darkBg: "#3F447D",
    darkColor: "#BEC2FF",
  },
  expired: {
    icon: "schedule",
    lightBg: "#FFE8D6",
    lightColor: "#8A3B00",
    darkBg: "#512300",
    darkColor: "#FFB689",
  },
  connecting: {
    icon: "sync",
    lightBg: "#FFE8D6",
    lightColor: "#8A3B00",
    darkBg: "#512300",
    darkColor: "#FFB689",
  },
  limited: {
    icon: "error",
    lightBg: "#FFE2DF",
    lightColor: "#8C0009",
    darkBg: "#93000A",
    darkColor: "#FFDAD6",
  },
  error: {
    icon: "error",
    lightBg: "#FFE2DF",
    lightColor: "#8C0009",
    darkBg: "#93000A",
    darkColor: "#FFDAD6",
  },
  disabled: {
    icon: "block",
    lightBg: "#EEF1F8",
    lightColor: "#4A5065",
    darkBg: "#262A35",
    darkColor: "#C6C5D7",
    darkBorder: "1px solid #32384A",
  },
};

export const StatusBadge: FC<UserStatusProps> = ({
  expiryDate,
  status: userStatus,
  compact = false,
  showDetail = true,
  extraText,
}) => {
  const { t } = useTranslation();
  const dateInfo = relativeExpiryDate(expiryDate);
  const style = statusStyleMap[userStatus] || statusStyleMap.disabled;

  return (
    <HStack spacing={2.5} display="inline-flex" flexWrap="nowrap">
      <HStack
        as="span"
        role="status"
        display="inline-flex"
        alignItems="center"
        justifyContent="center"
        spacing={1.5}
        px={showDetail ? 2.5 : 2.5}
        py={showDetail ? 0.5 : 1}
        borderRadius="full"
        bg={style.lightBg}
        color={style.lightColor}
        _dark={{
          bg: style.darkBg,
          color: style.darkColor,
          border: style.darkBorder,
        }}
      >
        <MaterialIcon name={style.icon} size={compact && showDetail ? 13 : 14} />
        {showDetail && (
          <Text
            as="span"
            fontSize="12px"
            lineHeight="16px"
            fontWeight="600"
            letterSpacing="0.4px"
            textTransform="capitalize"
            whiteSpace="nowrap"
          >
            {userStatus && t(`status.${userStatus}`)}
            {extraText && `: ${extraText}`}
          </Text>
        )}
      </HStack>

      {showDetail && Boolean(expiryDate) && (
        <Text
          as="span"
          fontSize="12px"
          lineHeight="16px"
          letterSpacing="0.1px"
          color="#4A5065"
          _dark={{ color: "#C6C5D7" }}
          whiteSpace="nowrap"
        >
          {t(dateInfo.status, { time: dateInfo.time })}
        </Text>
      )}
    </HStack>
  );
};
