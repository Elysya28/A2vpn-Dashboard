import { Box } from "@chakra-ui/react";
import { FC } from "react";

type UserStatusProps = {
  lastOnline?: string | null;
};

const convertDateFormat = (lastOnline?: string | null): number | null => {
  if (!lastOnline) return null;
  const date = new Date(
    lastOnline.endsWith("Z") ? lastOnline : `${lastOnline}Z`
  );
  return Math.floor(date.getTime() / 1000);
};

export const OnlineBadge: FC<UserStatusProps> = ({ lastOnline }) => {
  const currentTimeInSeconds = Math.floor(Date.now() / 1000);
  const unixTime = convertDateFormat(lastOnline);

  // Never connected yet: hollow ring
  if (!lastOnline || unixTime === null) {
    return (
      <Box
        role="status"
        aria-label="Not connected yet"
        bg="transparent"
        border="1.5px solid #9CA3AF"
        _dark={{ borderColor: "#6B7280" }}
        className="circle"
      />
    );
  }

  // Online within last 60s: vibrant green pulsing dot (Marzban style)
  if (currentTimeInSeconds - unixTime <= 60) {
    return (
      <Box
        role="status"
        aria-label="Online"
        bg="#16A34A"
        _dark={{ bg: "#22C55E" }}
        className="circle pulse green"
      />
    );
  }

  // Previously connected, currently offline: solid muted dot
  return (
    <Box
      role="status"
      aria-label="Offline"
      bg="#9CA3AF"
      _dark={{ bg: "#6B7280" }}
      className="circle"
    />
  );
};
