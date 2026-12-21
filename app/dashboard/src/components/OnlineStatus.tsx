import { Text } from "@chakra-ui/react";
import { FC } from "react";
import { relativeExpiryDate } from "utils/dateFormatter";

type UserStatusProps = {
  lastOnline: string | null;
};

const convertDateFormat = (lastOnline: string | null): number | null => {
  if (!lastOnline) return null;
  const date = new Date(
    lastOnline.endsWith("Z") ? lastOnline : `${lastOnline}Z`
  );
  return Math.floor(date.getTime() / 1000);
};

export const OnlineStatus: FC<UserStatusProps> = ({ lastOnline }) => {
  const currentTimeInSeconds = Math.floor(Date.now() / 1000);
  const unixTime = convertDateFormat(lastOnline);
  const timeDifferenceInSeconds = unixTime
    ? currentTimeInSeconds - unixTime
    : null;
  const dateInfo = unixTime
    ? relativeExpiryDate(unixTime)
    : { status: "", time: "" };

  if (!unixTime) {
    return null;
  }

  const isOnline =
    timeDifferenceInSeconds !== null && timeDifferenceInSeconds <= 60;

  return (
    <Text
      as="span"
      fontSize="12px"
      lineHeight="16px"
      letterSpacing="0.1px"
      fontWeight="400"
      color={isOnline ? "#2F855A" : "#6E748A"}
      _dark={{ color: isOnline ? "#68B984" : "#8F8FA0" }}
      whiteSpace="nowrap"
    >
      {isOnline ? "Online" : `${dateInfo.time} ago`}
    </Text>
  );
};
