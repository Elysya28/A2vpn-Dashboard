import {
  Alert,
  AlertDescription,
  AlertIcon,
  Box,
  Button,
  Flex,
  FormControl,
  FormErrorMessage,
  FormLabel,
  Heading,
  Input as ChakraInput,
  InputGroup,
  InputLeftElement,
  InputRightElement,
  Text,
  VStack,
} from "@chakra-ui/react";
import { zodResolver } from "@hookform/resolvers/zod";
import { MaterialIcon } from "components/MaterialIcon";
import React, { FC, useEffect, useRef, useState } from "react";
import { FieldValues, useForm } from "react-hook-form";
import { useTranslation } from "react-i18next";
import { useLocation, useNavigate } from "react-router-dom";
import { fetch } from "service/http";
import { removeAuthToken, setAuthToken } from "utils/authStorage";
import { z } from "zod";

const schema = z.object({
  username: z.string().min(1, "login.fieldRequired"),
  password: z.string().min(1, "login.fieldRequired"),
});

const effectStyles = `
  @keyframes a2-shake {
    0% { transform: translate(0, 0) rotate(0deg) scale(1); }
    8% { transform: translate(-7px, 2px) rotate(-0.7deg) scale(0.992); }
    18% { transform: translate(8px, -2px) rotate(0.6deg); }
    30% { transform: translate(-9px, 1px) rotate(-0.45deg); }
    43% { transform: translate(6px, -1px) rotate(0.3deg); }
    56% { transform: translate(-4px, 1px) rotate(-0.18deg); }
    70% { transform: translate(3px, 0) rotate(0.1deg); }
    84% { transform: translate(-1px, 0) rotate(-0.04deg); }
    100% { transform: translate(0, 0) rotate(0deg) scale(1); }
  }
  @keyframes a2-crack-in {
    0% { opacity: 0; }
    6% { opacity: 1; }
    82% { opacity: 1; }
    100% { opacity: 0; }
  }
  .a2-crack-svg path {
    stroke-dasharray: 340;
    stroke-dashoffset: 340;
    animation: a2-crack-draw 0.5s cubic-bezier(0.16, 0.84, 0.3, 1) forwards;
  }
  .a2-crack-svg path:nth-child(1) { animation-delay: 0s; }
  .a2-crack-svg path:nth-child(2) { animation-delay: 0.03s; }
  .a2-crack-svg path:nth-child(3) { animation-delay: 0.06s; }
  .a2-crack-svg path:nth-child(4) { animation-delay: 0.02s; }
  .a2-crack-svg path:nth-child(5) { animation-delay: 0.09s; }
  .a2-crack-svg path:nth-child(6) { animation-delay: 0.05s; }
  .a2-crack-svg path:nth-child(7) { animation-delay: 0.22s; animation-duration: 0.4s; }
  .a2-crack-svg path:nth-child(8) { animation-delay: 0.3s; animation-duration: 0.4s; }
  .a2-crack-svg path:nth-child(9) { animation-delay: 0.38s; animation-duration: 0.35s; }
  .a2-crack-svg circle {
    transform-origin: 210px 190px;
    animation: a2-crack-ring 0.55s ease-out both;
  }
  .a2-crack-svg circle:nth-of-type(2) { animation-delay: 0.08s; }
  .a2-crack-svg circle:nth-of-type(3) { animation-delay: 0.16s; }
  @keyframes a2-crack-draw { to { stroke-dashoffset: 0; } }
  @keyframes a2-crack-ring {
    0% { opacity: 0; transform: scale(0.25); }
    55% { opacity: 1; }
    100% { opacity: 0.85; transform: scale(1); }
  }
  .a2-shard {
    position: absolute;
    width: 0; height: 0;
    border-left: 5px solid transparent;
    border-right: 4px solid transparent;
    border-bottom: 11px solid rgba(255, 255, 255, 0.75);
    filter: drop-shadow(0 2px 3px rgba(0,0,0,0.4));
    opacity: 0;
    animation: a2-shard-fall 1.05s cubic-bezier(0.3, 0.1, 0.7, 1) forwards;
  }
  @keyframes a2-shard-fall {
    0% { opacity: 0; transform: translate(0, 0) rotate(0deg); }
    12% { opacity: 1; }
    100% { opacity: 0; transform: translate(var(--dx, 0px), 150px) rotate(var(--rot, 240deg)); }
  }
  /* Halaman seperti kain ditarik dari bawah masuk lubang di tengah */
  @keyframes a2-page-pull {
    0% {
      transform: translateY(0) rotate(0deg) scale(1, 1);
      clip-path: circle(150% at 50% 50%);
      border-radius: 0;
    }
    16% {
      transform: translateY(-1.5%) rotate(-0.6deg) scale(1.005, 0.96);
      clip-path: circle(138% at 50% 50%);
      border-radius: 22px;
    }
    42% {
      transform: translateY(-4%) rotate(1.2deg) scale(0.88, 0.72);
      clip-path: circle(95% at 50% 50%);
      border-radius: 36px;
    }
    68% {
      transform: translateY(-3%) rotate(-1.5deg) scale(0.6, 0.48);
      clip-path: circle(58% at 50% 50%);
      border-radius: 48px;
    }
    86% {
      transform: translateY(-1.5%) rotate(2deg) scale(0.32, 0.26);
      clip-path: circle(30% at 50% 50%);
      border-radius: 56px;
    }
    100% {
      transform: translateY(0) rotate(-3deg) scale(0.06, 0.05);
      clip-path: circle(0% at 50% 50%);
      border-radius: 64px;
      opacity: 0.92;
    }
  }
  @keyframes a2-hole-pulse {
    0% { transform: translate(-50%, -50%) scale(0.35); opacity: 0; }
    25% { opacity: 1; }
    70% { transform: translate(-50%, -50%) scale(1.08); opacity: 1; }
    100% { transform: translate(-50%, -50%) scale(0.9); opacity: 0; }
  }
  @keyframes a2-welcome-in {
    from { opacity: 0; transform: scale(1.04); filter: blur(10px); }
    to { opacity: 1; transform: scale(1); filter: blur(0); }
  }
`;

export const Login: FC = () => {
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [crack, setCrack] = useState(false);
  const [opening, setOpening] = useState(false);
  const clothRef = useRef<HTMLCanvasElement | null>(null);
  const [loginName, setLoginName] = useState("");
  const navigate = useNavigate();
  const { t, i18n } = useTranslation();
  const isEn = (i18n.language || "id").toLowerCase().startsWith("en");
  const L = (idText: string, enText: string) => (isEn ? enText : idText);
  const location = useLocation();
  const {
    register,
    formState: { errors },
    handleSubmit,
  } = useForm({
    resolver: zodResolver(schema),
  });

  // Simulasi kain: halaman digambar ulang sebagai tekstur, lalu jaring
  // titik-titiknya ditarik fisika masuk ke lubang di tengah.
  useEffect(() => {
    if (!opening) return;

    const canvas = clothRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const W = window.innerWidth;
    const H = window.innerHeight;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = W * dpr;
    canvas.height = H * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    // Tekstur: gambar ulang tampilan login ke canvas offscreen.
    const dark =
      (localStorage.getItem("chakra-ui-color-mode") || "dark") === "dark";
    const tex = document.createElement("canvas");
    tex.width = W;
    tex.height = H;
    const g = tex.getContext("2d");
    if (!g) return;
    const bg = g.createLinearGradient(0, 0, W, H);
    if (dark) {
      bg.addColorStop(0, "#070B18"); bg.addColorStop(0.48, "#11102B"); bg.addColorStop(1, "#071826");
    } else {
      bg.addColorStop(0, "#EEF2FF"); bg.addColorStop(0.45, "#F5F3FF"); bg.addColorStop(1, "#ECFEFF");
    }
    g.fillStyle = bg; g.fillRect(0, 0, W, H);
    const orb = (x: number, y: number, r: number, color: string) => {
      const rg = g.createRadialGradient(x, y, 0, x, y, r);
      rg.addColorStop(0, color); rg.addColorStop(1, "rgba(0,0,0,0)");
      g.fillStyle = rg; g.fillRect(x - r, y - r, r * 2, r * 2);
    };
    orb(W * 0.12, H * 0.08, 340, "rgba(124,58,237,0.50)");
    orb(W * 0.92, H * 0.95, 380, "rgba(37,99,235,0.42)");
    orb(W * 0.68, H * 0.45, 200, "rgba(236,72,153,0.24)");
    const cw = Math.min(420, W - 32), ch = 380;
    const cx0 = (W - cw) / 2, cy0 = (H - ch) / 2;
    const rr = (x: number, y: number, w: number, h: number, r: number) => {
      g.beginPath();
      g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r);
      g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r);
      g.arcTo(x, y, x + w, y, r); g.closePath();
    };
    rr(cx0, cy0, cw, ch, 24);
    g.fillStyle = dark ? "rgba(23,27,43,0.72)" : "rgba(255,255,255,0.62)";
    g.fill();
    g.strokeStyle = dark ? "rgba(255,255,255,0.20)" : "rgba(255,255,255,0.75)";
    g.stroke();
    g.fillStyle = dark ? "#F2F3FA" : "#141824";
    g.font = "700 24px system-ui, sans-serif";
    g.textAlign = "center";
    g.fillText(t("login"), W / 2, cy0 + 58);
    g.textAlign = "left";
    const field = (label: string, value: string, y: number, isPassword: boolean) => {
      g.font = "600 12px system-ui, sans-serif";
      g.fillStyle = dark ? "#D7DAEA" : "#3F465E";
      g.fillText(label, cx0 + 32, y);
      rr(cx0 + 32, y + 8, cw - 64, 46, 12);
      g.fillStyle = dark ? "rgba(255,255,255,0.08)" : "rgba(255,255,255,0.55)";
      g.fill();
      g.strokeStyle = dark ? "rgba(255,255,255,0.18)" : "rgba(255,255,255,0.75)";
      g.stroke();
      g.font = "14px system-ui, sans-serif";
      g.fillStyle = dark ? "#F2F3FA" : "#141824";
      g.fillText(isPassword ? "••••••••" : value || label, cx0 + 48, y + 37);
    };
    field(t("username"), loginName, cy0 + 104, false);
    field(t("password"), "", cy0 + 190, true);
    const btn = g.createLinearGradient(cx0, 0, cx0 + cw, 0);
    btn.addColorStop(0, "#8B5CF6"); btn.addColorStop(0.55, "#6D28D9"); btn.addColorStop(1, "#5865F2");
    rr(cx0 + 32, cy0 + 282, cw - 64, 46, 12);
    g.fillStyle = btn; g.fill();
    g.fillStyle = "#FFFFFF";
    g.font = "700 14px system-ui, sans-serif";
    g.textAlign = "center";
    g.fillText(t("login"), W / 2, cy0 + 311);

    // Jaring kain: titik-titik dengan fisika verlet + constraint.
    const COLS = 30, ROWS = 20;
    type ClothPoint = {
      x: number; y: number; px: number; py: number;
      u: number; v: number; row: number;
    };
    const pts: ClothPoint[] = [];
    for (let r = 0; r <= ROWS; r++) {
      for (let c = 0; c <= COLS; c++) {
        const x = (c / COLS) * W, y = (r / ROWS) * H;
        pts.push({ x, y, px: x, py: y, u: x, v: y, row: r });
      }
    }
    const at = (c: number, r: number) => pts[r * (COLS + 1) + c];
    const links: Array<[ClothPoint, ClothPoint, number]> = [];
    for (let r = 0; r <= ROWS; r++) {
      for (let c = 0; c <= COLS; c++) {
        if (c < COLS) links.push([at(c, r), at(c + 1, r), W / COLS]);
        if (r < ROWS) links.push([at(c, r), at(c, r + 1), H / ROWS]);
      }
    }
    const holeX = W / 2, holeY = H / 2;
    const drawTri = (a: ClothPoint, b: ClothPoint, c: ClothPoint) => {
      const denom = (b.v - c.v) * (a.u - c.u) + (c.u - b.u) * (a.v - c.v);
      if (Math.abs(denom) < 0.001) return;
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.lineTo(c.x, c.y);
      ctx.closePath(); ctx.clip();
      const m11 = ((b.v - c.v) * (a.x - c.x) + (c.u - b.u) * (a.y - c.y)) / denom;
      const m12 = ((c.v - a.v) * (a.x - c.x) + (a.u - c.u) * (a.y - c.y)) / denom;
      const m21 = ((b.v - c.v) * (b.x - c.x) + (c.u - b.u) * (b.y - c.y)) / denom;
      const m22 = ((c.v - a.v) * (b.x - c.x) + (a.u - c.u) * (b.y - c.y)) / denom;
      ctx.transform(m11, m12, m21, m22, c.x - m11 * c.u - m21 * c.v, c.y - m12 * c.u - m22 * c.v);
      ctx.drawImage(tex, 0, 0);
      ctx.restore();
      // Bayangan lipatan dari regangan kain.
      const rest = Math.hypot(b.u - a.u, b.v - a.v) + Math.hypot(c.u - b.u, c.v - b.v);
      const now = Math.hypot(b.x - a.x, b.y - a.y) + Math.hypot(c.x - b.x, c.y - b.y);
      const shade = Math.max(-0.32, Math.min(0.4, (now / Math.max(rest, 1) - 1) * 0.9));
      if (Math.abs(shade) > 0.02) {
        ctx.beginPath();
        ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.lineTo(c.x, c.y);
        ctx.closePath();
        ctx.fillStyle = shade > 0
          ? `rgba(0,0,0,${shade})`
          : `rgba(255,255,255,${-shade})`;
        ctx.fill();
      }
    };

    let raf = 0;
    const start = performance.now();
    const DURATION = 1450;
    const tick = (now: number) => {
      const p = Math.min((now - start) / DURATION, 1);
      const time = (now - start) / 1000;
      for (const pt of pts) {
        const vx = (pt.x - pt.px) * 0.92;
        const vy = (pt.y - pt.py) * 0.92;
        pt.px = pt.x; pt.py = pt.y;
        // Bagian bawah kain terangkat lebih dulu, lalu merambat ke atas.
        const rowFactor = pt.row / ROWS;
        const act = Math.max(0, Math.min(1, p * 1.7 - (1 - rowFactor) * 0.55));
        const dx = holeX - pt.x, dy = holeY - pt.y;
        const dist = Math.max(Math.hypot(dx, dy), 1);
        const pull = act * (0.004 + p * 0.05);
        const swirl = act * 1.6;
        pt.x += vx + dx * pull + (-dy / dist) * swirl
          + Math.sin(time * 7 + pt.u * 0.02 + pt.v * 0.015) * act * 0.7;
        pt.y += vy + dy * pull + (dx / dist) * swirl
          + 0.12 * (1 - act)
          + Math.cos(time * 6 + pt.u * 0.018) * act * 0.55;
        if (dist < 70) {
          pt.x += dx * 0.22;
          pt.y += dy * 0.22;
        }
      }
      for (let k = 0; k < 3; k++) {
        for (const [a, b, rest] of links) {
          const dx = b.x - a.x, dy = b.y - a.y;
          const dist = Math.max(Math.hypot(dx, dy), 0.001);
          const diff = ((dist - rest) / dist) * 0.42;
          a.x += dx * diff; a.y += dy * diff;
          b.x -= dx * diff; b.y -= dy * diff;
        }
      }
      ctx.clearRect(0, 0, W, H);
      ctx.globalAlpha = p > 0.92 ? Math.max(0, 1 - (p - 0.92) / 0.08) : 1;
      for (let r = 0; r < ROWS; r++) {
        for (let c = 0; c < COLS; c++) {
          const a = at(c, r), b = at(c + 1, r), d = at(c, r + 1), e = at(c + 1, r + 1);
          drawTri(a, b, d);
          drawTri(b, e, d);
        }
      }
      ctx.globalAlpha = 1;
      if (p < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [opening]);

  useEffect(() => {
    removeAuthToken();
    if (location.pathname !== "/login") {
      navigate("/login", { replace: true });
    }
  }, []);

  const login = (values: FieldValues) => {
    setError("");
    setCrack(false);
    setLoginName(values.username || "");
    const formData = new FormData();
    formData.append("username", values.username);
    formData.append("password", values.password);
    formData.append("grant_type", "password");
    setLoading(true);
    fetch("/admin/token", { method: "post", body: formData })
      .then(({ access_token: token }: { access_token: string }) => {
        setAuthToken(token);
        // Halaman login tersedot lubang di tengah, lalu masuk dashboard.
        setOpening(true);
        setTimeout(() => navigate("/"), 1600);
      })
      .catch((err) => {
        setError(
          err?.response?._data?.detail ||
            L("Login gagal, periksa username & password", "Login failed")
        );
        // Efek kaca pecah saat username / password salah.
        setCrack(true);
        setTimeout(() => setCrack(false), 1800);
      })
      .finally(setLoading.bind(null, false));
  };

  const inputStyle = {
    h: "46px",
    fontSize: "14px",
    borderRadius: "12px",
    bg: "rgba(255, 255, 255, 0.45)",
    backdropFilter: "blur(12px) saturate(160%)",
    border: "1px solid rgba(255, 255, 255, 0.65)",
    boxShadow:
      "inset 0 1px 0 rgba(255, 255, 255, 0.65), 0 8px 24px rgba(88, 101, 242, 0.10)",
    color: "#141824",
    _placeholder: { color: "#7A8199" },
    _hover: { borderColor: "rgba(88, 101, 242, 0.45)" },
    _focus: {
      borderColor: "#7C3AED",
      boxShadow:
        "0 0 0 3px rgba(124, 58, 237, 0.22), inset 0 1px 0 rgba(255, 255, 255, 0.7)",
      bg: "rgba(255, 255, 255, 0.65)",
    },
    _dark: {
      bg: "rgba(255, 255, 255, 0.06)",
      borderColor: "rgba(255, 255, 255, 0.16)",
      boxShadow:
        "inset 0 1px 0 rgba(255, 255, 255, 0.12), 0 8px 24px rgba(0, 0, 0, 0.22)",
      color: "#F2F3FA",
      _placeholder: { color: "#9BA0B5" },
      _hover: { borderColor: "rgba(190, 194, 255, 0.45)" },
      _focus: {
        borderColor: "#A78BFA",
        boxShadow:
          "0 0 0 3px rgba(167, 139, 250, 0.28), inset 0 1px 0 rgba(255, 255, 255, 0.16)",
        bg: "rgba(255, 255, 255, 0.10)",
      },
    },
  };

  return (
    <>
      {/* Canvas simulasi kain di atas sambutan dashboard */}
      {opening && (
        <canvas
          ref={clothRef}
          style={{
            position: "fixed",
            inset: 0,
            width: "100%",
            height: "100%",
            zIndex: 3,
            pointerEvents: "none",
          }}
        />
      )}

      {/* Lubang hitam di tengah tempat halaman tersedot masuk */}
      {opening && (
        <Box
          position="fixed"
          top="50%"
          left="50%"
          w="230px"
          h="230px"
          borderRadius="full"
          zIndex={2}
          pointerEvents="none"
          bg="radial-gradient(circle, #000000 0%, #1E1145 42%, rgba(124,58,237,0.55) 68%, transparent 78%)"
          boxShadow="inset 0 0 42px rgba(0,0,0,0.95), 0 0 64px rgba(124,58,237,0.55)"
          sx={{ animation: "a2-hole-pulse 1.25s ease-out forwards" }}
        />
      )}

      {/* Sambutan dashboard, terlihat saat halaman login ditarik pergi */}
      {opening && (
        <Flex
          position="fixed"
          inset={0}
          zIndex={0}
          direction="column"
          align="center"
          justify="center"
          gap={5}
          bgGradient="linear(135deg, #0B1024 0%, #17113A 52%, #071826 100%)"
          sx={{ animation: "a2-welcome-in 1s ease-out forwards" }}
        >
          <Text
            fontFamily="heading"
            fontSize={{ base: "30px", md: "42px" }}
            fontWeight="800"
            letterSpacing="-0.5px"
            color="#FFFFFF"
            textShadow="0 8px 32px rgba(124,58,237,0.55)"
          >
            {L("Selamat datang", "Welcome")}
          </Text>
          <Flex gap={3} w="full" maxW="560px" px={6}>
            {[0, 1, 2].map((i) => (
              <Box
                key={i}
                flex="1"
                h="74px"
                borderRadius="16px"
                bg="rgba(255,255,255,0.10)"
                border="1px solid rgba(255,255,255,0.22)"
                boxShadow="inset 0 1px 0 rgba(255,255,255,0.35), 0 18px 36px rgba(0,0,0,0.28)"
                sx={{
                  backdropFilter: "blur(18px) saturate(160%)",
                  WebkitBackdropFilter: "blur(18px) saturate(160%)",
                }}
              />
            ))}
          </Flex>
        </Flex>
      )}

    <Flex
      as="main"
      minH="100vh"
      w="full"
      align="center"
      justify="center"
      position="relative"
      overflow="hidden"
      px={4}
      py={8}
      bgGradient="linear(135deg, #EEF2FF 0%, #F5F3FF 45%, #ECFEFF 100%)"
      _dark={{
        bgGradient:
          "linear(135deg, #070B18 0%, #11102B 48%, #071826 100%)",
      }}
      zIndex={1}
      sx={{
        transformOrigin: "50% 50%",
        willChange: "transform",
        opacity: opening ? 0 : 1,
        boxShadow: opening
          ? "36px 36px 90px rgba(0, 0, 0, 0.55)"
          : undefined,
      }}
    >
      <style>{effectStyles}</style>

      {/* Cahaya warna di belakang kartu, sumber efek blur kaca */}
      <Box
        position="absolute"
        top="-140px"
        left="-100px"
        w="420px"
        h="420px"
        borderRadius="full"
        bg="#7C3AED"
        opacity={0.45}
        pointerEvents="none"
        style={{ filter: "blur(100px)" }}
      />
      <Box
        position="absolute"
        right="-120px"
        bottom="-160px"
        w="460px"
        h="460px"
        borderRadius="full"
        bg="#2563EB"
        opacity={0.38}
        pointerEvents="none"
        style={{ filter: "blur(110px)" }}
      />
      <Box
        position="absolute"
        top="38%"
        left="58%"
        w="240px"
        h="240px"
        borderRadius="full"
        bg="#EC4899"
        opacity={0.22}
        pointerEvents="none"
        style={{ filter: "blur(90px)" }}
      />

      {/* Kartu login glossy glass */}
      <Box
        position="relative"
        zIndex={1}
        w="full"
        maxW="420px"
        px={{ base: 6, sm: 8 }}
        py={{ base: 8, sm: 9 }}
        borderRadius="24px"
        overflow="hidden"
        bg="rgba(255, 255, 255, 0.42)"
        border="1px solid rgba(255, 255, 255, 0.65)"
        boxShadow="0 24px 60px rgba(76, 29, 149, 0.20), inset 0 1px 0 rgba(255, 255, 255, 0.75), inset 0 -1px 0 rgba(255, 255, 255, 0.25)"
        sx={{
          backdropFilter: "blur(24px) saturate(170%)",
          WebkitBackdropFilter: "blur(24px) saturate(170%)",
          animation: crack ? "a2-shake 0.55s ease-in-out" : undefined,
        }}
        _dark={{
          bg: "rgba(23, 27, 43, 0.42)",
          borderColor: "rgba(255, 255, 255, 0.16)",
          boxShadow:
            "0 24px 60px rgba(0, 0, 0, 0.45), inset 0 1px 0 rgba(255, 255, 255, 0.18), inset 0 -1px 0 rgba(255, 255, 255, 0.05)",
        }}
        _before={{
          content: '""',
          position: "absolute",
          top: 0,
          left: 0,
          right: 0,
          height: "55%",
          bgGradient:
            "linear(to-b, rgba(255,255,255,0.38), rgba(255,255,255,0))",
          pointerEvents: "none",
        }}
      >
        {/* Efek kaca pecah saat login gagal */}
        {crack && (
          <Box
            position="absolute"
            inset={0}
            zIndex={3}
            pointerEvents="none"
            sx={{ animation: "a2-crack-in 1.8s ease-out forwards" }}
          >
            <svg
              className="a2-crack-svg"
              viewBox="0 0 420 460"
              preserveAspectRatio="none"
              width="100%"
              height="100%"
            >
              <g
                stroke="rgba(255,255,255,0.92)"
                strokeWidth="1.6"
                fill="none"
                strokeLinecap="round"
                style={{
                  filter:
                    "drop-shadow(0 0 3px rgba(248,113,113,0.9)) drop-shadow(0 1px 1px rgba(0,0,0,0.45))",
                }}
              >
                <path d="M210 190 L96 42 L118 118 L34 84" />
                <path d="M210 190 L330 30 L306 116 L392 76" />
                <path d="M210 190 L52 238 L126 252 L20 330" />
                <path d="M210 190 L374 246 L292 262 L404 344" />
                <path d="M210 190 L168 330 L196 402 L150 452" />
                <path d="M210 190 L262 326 L238 398 L292 452" />
                <path d="M118 118 L210 190 L306 116" strokeWidth="1" opacity="0.75" />
                <path d="M126 252 L210 190 L292 262" strokeWidth="1" opacity="0.75" />
                <path d="M168 330 L262 326" strokeWidth="1" opacity="0.65" />
                <circle cx="210" cy="190" r="7" fill="rgba(255,255,255,0.9)" stroke="none" />
                <circle cx="210" cy="190" r="20" strokeWidth="1" opacity="0.8" />
                <circle cx="210" cy="190" r="42" strokeWidth="0.8" opacity="0.55" />
              </g>
            </svg>
            {[
              { left: "47%", top: "40%", dx: "-46px", rot: "-320deg", delay: "0.05s" },
              { left: "52%", top: "38%", dx: "38px", rot: "280deg", delay: "0.1s" },
              { left: "44%", top: "46%", dx: "-24px", rot: "210deg", delay: "0.16s" },
              { left: "55%", top: "47%", dx: "58px", rot: "-240deg", delay: "0.08s" },
              { left: "50%", top: "34%", dx: "6px", rot: "360deg", delay: "0.2s" },
              { left: "41%", top: "42%", dx: "-64px", rot: "-180deg", delay: "0.13s" },
              { left: "58%", top: "42%", dx: "72px", rot: "300deg", delay: "0.18s" },
            ].map((s, i) => (
              <span
                key={i}
                className="a2-shard"
                style={
                  {
                    left: s.left,
                    top: s.top,
                    animationDelay: s.delay,
                    "--dx": s.dx,
                    "--rot": s.rot,
                  } as React.CSSProperties
                }
              />
            ))}
            <Box
              position="absolute"
              inset={0}
              bg="radial-gradient(circle at 50% 42%, rgba(248,113,113,0.20), transparent 58%)"
            />
          </Box>
        )}

        <Box position="relative" zIndex={1}>
          <Heading
            as="h1"
            textAlign="center"
            fontFamily="heading"
            fontSize="24px"
            lineHeight="30px"
            letterSpacing="-0.25px"
            fontWeight="700"
            color="#141824"
            _dark={{ color: "#F2F3FA" }}
            mb={7}
          >
            {t("login")}
          </Heading>

          <form onSubmit={handleSubmit(login)}>
            <VStack align="stretch" spacing={4}>
              <FormControl isInvalid={Boolean(errors?.username)}>
                <FormLabel
                  fontSize="12px"
                  fontWeight="600"
                  letterSpacing="0.3px"
                  mb={1.5}
                  color="#3F465E"
                  _dark={{ color: "#D7DAEA" }}
                >
                  {t("username")}
                </FormLabel>
                <InputGroup>
                  <InputLeftElement h="46px" pointerEvents="none" color="#8F8FA0">
                    <MaterialIcon name="person" size={18} />
                  </InputLeftElement>
                  <ChakraInput
                    {...inputStyle}
                    pl="38px"
                    autoComplete="username"
                    placeholder={L("Masukkan username", "Enter username")}
                    {...register("username")}
                  />
                </InputGroup>
                {errors?.username?.message && (
                  <FormErrorMessage fontSize="12px">
                    {t(errors.username.message as string)}
                  </FormErrorMessage>
                )}
              </FormControl>

              <FormControl isInvalid={Boolean(errors?.password)}>
                <FormLabel
                  fontSize="12px"
                  fontWeight="600"
                  letterSpacing="0.3px"
                  mb={1.5}
                  color="#3F465E"
                  _dark={{ color: "#D7DAEA" }}
                >
                  {t("password")}
                </FormLabel>
                <InputGroup>
                  <InputLeftElement h="46px" pointerEvents="none" color="#8F8FA0">
                    <MaterialIcon name="lock" size={18} />
                  </InputLeftElement>
                  <ChakraInput
                    {...inputStyle}
                    pl="38px"
                    pr="42px"
                    type={showPassword ? "text" : "password"}
                    autoComplete="current-password"
                    placeholder={L("Masukkan password", "Enter password")}
                    {...register("password")}
                  />
                  <InputRightElement h="46px" w="40px">
                    <Box
                      as="button"
                      type="button"
                      aria-label={
                        showPassword
                          ? L("Sembunyikan password", "Hide password")
                          : L("Tampilkan password", "Show password")
                      }
                      onClick={() => setShowPassword((prev) => !prev)}
                      display="inline-flex"
                      alignItems="center"
                      justifyContent="center"
                      w="28px"
                      h="28px"
                      borderRadius="8px"
                      color="#8F8FA0"
                      transition="all 120ms ease-out"
                      _hover={{
                        color: "#141824",
                        bg: "rgba(255, 255, 255, 0.35)",
                      }}
                      _dark={{
                        _hover: {
                          color: "#FFFFFF",
                          bg: "rgba(255, 255, 255, 0.12)",
                        },
                      }}
                    >
                      <MaterialIcon
                        name={showPassword ? "visibility_off" : "visibility"}
                        size={18}
                      />
                    </Box>
                  </InputRightElement>
                </InputGroup>
                {errors?.password?.message && (
                  <FormErrorMessage fontSize="12px">
                    {t(errors.password.message as string)}
                  </FormErrorMessage>
                )}
              </FormControl>

              {error && (
                <Alert
                  status="error"
                  borderRadius="12px"
                  fontSize="13px"
                  bg="rgba(254, 226, 226, 0.65)"
                  border="1px solid rgba(248, 113, 113, 0.45)"
                  sx={{ backdropFilter: "blur(12px)" }}
                  _dark={{
                    bg: "rgba(127, 29, 29, 0.35)",
                    borderColor: "rgba(248, 113, 113, 0.35)",
                    color: "#FECACA",
                  }}
                >
                  <AlertIcon />
                  <AlertDescription>{error}</AlertDescription>
                </Alert>
              )}

              <Button
                isLoading={loading}
                type="submit"
                mt={2}
                w="full"
                h="46px"
                fontSize="14px"
                fontWeight="700"
                borderRadius="12px"
                color="#FFFFFF"
                bgGradient="linear(135deg, #8B5CF6 0%, #6D28D9 55%, #5865F2 100%)"
                border="1px solid rgba(255, 255, 255, 0.35)"
                boxShadow="0 14px 30px rgba(124, 58, 237, 0.38), inset 0 1px 0 rgba(255, 255, 255, 0.45)"
                transition="all 160ms ease-out"
                _hover={{
                  bgGradient:
                    "linear(135deg, #9D6BFF 0%, #7C3AED 55%, #6874FF 100%)",
                  transform: "translateY(-1px)",
                  boxShadow:
                    "0 18px 36px rgba(124, 58, 237, 0.45), inset 0 1px 0 rgba(255, 255, 255, 0.5)",
                }}
                _active={{ transform: "translateY(0)" }}
                leftIcon={<MaterialIcon name="login" size={18} />}
              >
                {t("login")}
              </Button>
            </VStack>
          </form>
        </Box>
      </Box>

    </Flex>
    </>
  );
};

export default Login;
