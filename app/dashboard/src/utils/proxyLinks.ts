export type ProxyLinkMode = "TLS" | "NTLS" | "Reality" | "SSH" | "Config";

export interface ProxyLinkMeta {
  raw: string;
  protocol: string;
  net: string;
  mode: ProxyLinkMode;
  port: string;
  isTls: boolean;
  isNtls: boolean;
  label: string;
  shortLabel: string;
}

const decodeBase64Utf8 = (input: string): string => {
  const normalized = input.trim().replace(/-/g, "+").replace(/_/g, "/");
  const padLen = (4 - (normalized.length % 4)) % 4;
  const padded = normalized + "=".repeat(padLen);
  const bin = atob(padded);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) {
    bytes[i] = bin.charCodeAt(i);
  }
  return new TextDecoder("utf-8", { fatal: false }).decode(bytes);
};

export const parseProxyLinkMeta = (link: string): ProxyLinkMeta => {
  const raw = (link || "").trim();
  const lower = raw.toLowerCase();

  if (lower.startsWith("vmess://")) {
    try {
      const obj = JSON.parse(decodeBase64Utf8(raw.slice(8)));
      const port = String(obj.port || "");
      const net = String(obj.net || "ws").toUpperCase();
      const tlsVal = String(obj.tls || "").toLowerCase();
      const isTls = tlsVal === "tls" || port === "443";
      const mode: ProxyLinkMode = isTls ? "TLS" : "NTLS";
      return {
        raw,
        protocol: "VMess",
        net,
        mode,
        port,
        isTls,
        isNtls: !isTls,
        label: `VMess ${net} ${mode}${port ? ` (Port ${port})` : ""}`,
        shortLabel: `VMess ${mode}${port ? ` (${port})` : ""}`,
      };
    } catch {
      // fall through
    }
  }

  if (raw.includes("://")) {
    try {
      const url = new URL(raw);
      const scheme = url.protocol.replace(":", "").toLowerCase();
      const protoMap: Record<string, string> = {
        vless: "VLESS",
        trojan: "Trojan",
        ss: "Shadowsocks",
        ssh: "SSH",
      };
      const protocol = protoMap[scheme] || scheme.toUpperCase();
      const port = url.port || (scheme === "trojan" ? "443" : "");
      if (scheme === "ssh") {
        return {
          raw,
          protocol: "SSH",
          net: "SSH",
          mode: "SSH",
          port,
          isTls: false,
          isNtls: false,
          label: `SSH${port ? ` (Port ${port})` : ""}`,
          shortLabel: `SSH${port ? ` (${port})` : ""}`,
        };
      }
      const net = (url.searchParams.get("type") || "ws").toUpperCase();
      const sec = (url.searchParams.get("security") || "").toLowerCase();
      if (sec === "reality") {
        return {
          raw,
          protocol,
          net,
          mode: "Reality",
          port,
          isTls: true,
          isNtls: false,
          label: `${protocol} ${net} Reality${port ? ` (Port ${port})` : ""}`,
          shortLabel: `${protocol} Reality${port ? ` (${port})` : ""}`,
        };
      }
      const isTls = sec === "tls" || (scheme === "trojan" && sec !== "none") || port === "443";
      const mode: ProxyLinkMode = isTls ? "TLS" : "NTLS";
      return {
        raw,
        protocol,
        net,
        mode,
        port,
        isTls,
        isNtls: !isTls,
        label: `${protocol} ${net} ${mode}${port ? ` (Port ${port})` : ""}`,
        shortLabel: `${protocol} ${mode}${port ? ` (${port})` : ""}`,
      };
    } catch {
      // fall through
    }
  }

  return {
    raw,
    protocol: "VPN",
    net: "",
    mode: "Config",
    port: "",
    isTls: false,
    isNtls: false,
    label: "VPN Config",
    shortLabel: "Config",
  };
};

export const copyTextToClipboard = async (text: string): Promise<boolean> => {
  if (!text) return false;
  if (navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // fallback below
    }
  }
  try {
    const el = document.createElement("textarea");
    el.value = text;
    el.setAttribute("readonly", "");
    el.style.position = "fixed";
    el.style.opacity = "0";
    document.body.appendChild(el);
    el.select();
    const ok = document.execCommand("copy");
    document.body.removeChild(el);
    return ok;
  } catch {
    return false;
  }
};
