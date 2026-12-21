import { extendTheme, type ThemeConfig } from "@chakra-ui/react";

const config: ThemeConfig = {
  initialColorMode: "dark",
  useSystemColorMode: false,
};

export const theme = extendTheme({
  config,
  shadows: {
    outline: "0 0 0 2px #BEC2FF",
  },
  fonts: {
    heading: `"Wix Madefor Display", "Instrument Sans", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`,
    body: `"Instrument Sans", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif`,
    mono: `"Spline Sans Mono", ui-monospace, SFMono-Regular, Menlo, monospace`,
  },
  colors: {
    "light-border": "#D5DAE6",
    primary: {
      50: "#EEF0FF",
      100: "#DCE0FF",
      200: "#BEC2FF",
      300: "#949BFF",
      400: "#727CF7",
      500: "#5865F2",
      600: "#3F4CDA",
      700: "#313CB8",
      800: "#252D8F",
      900: "#1B216B",
    },
    gray: {
      50: "#F4F6FB",
      100: "#EEF1F8",
      200: "#D5DAE6",
      300: "#DFE2F1",
      400: "#C6C5D7",
      500: "#8F8FA0",
      600: "#32384A",
      700: "#1B1F2A",
      750: "#1B1F2A",
      800: "#0F131E",
      900: "#0A0E18",
    },
    a2vpn: {
      surface: "#0F131E",
      surfaceLow: "#171B26",
      surfaceContainer: "#1B1F2A",
      surfaceHigh: "#262A35",
      surfaceHighest: "#313540",
      surfaceBright: "#353945",
      onSurface: "#DFE2F1",
      onSurfaceVariant: "#C6C5D7",
      outline: "#8F8FA0",
      outlineVariant: "#32384A",
      primary: "#BEC2FF",
      primaryContainer: "#5865F2",
      inversePrimary: "#3F4CDA",
      secondaryContainer: "#3F447D",
      onSecondaryContainer: "#AEB4F4",
      success: "#4EDEA3",
      successContainer: "#005236",
      onSuccessContainer: "#6FFBBE",
      tertiary: "#FFB689",
      tertiaryContainer: "#BB5A00",
      error: "#FFB4AB",
      errorContainer: "#93000A",
      onErrorContainer: "#FFDAD6",
    },
  },
  styles: {
    global: (props: { colorMode: string }) => ({
      body: {
        bg: props.colorMode === "dark" ? "#0F131E" : "#F4F6FB",
        color: props.colorMode === "dark" ? "#DFE2F1" : "#141824",
        fontFeatureSettings: '"cv02", "cv03", "cv04", "cv11"',
        WebkitFontSmoothing: "antialiased",
        MozOsxFontSmoothing: "grayscale",
      },
    }),
  },
  components: {
    Alert: {
      baseStyle: {
        container: {
          borderRadius: "8px",
          fontSize: "sm",
        },
      },
    },
    Modal: {
      baseStyle: {
        dialog: {
          borderRadius: "12px",
          bg: "#FFFFFF",
          borderWidth: "1px",
          borderColor: "#D5DAE6",
          _dark: {
            bg: "#1B1F2A",
            borderColor: "#32384A",
            color: "#DFE2F1",
          },
        },
        overlay: {
          bg: "blackAlpha.700",
          backdropFilter: "blur(4px)",
        },
      },
    },
    Menu: {
      baseStyle: {
        list: {
          borderRadius: "10px",
          py: "1.5",
          bg: "#FFFFFF",
          borderColor: "#D5DAE6",
          boxShadow: "lg",
          _dark: {
            bg: "#1B1F2A",
            borderColor: "#32384A",
            boxShadow: "0 12px 32px rgba(0, 0, 0, 0.45)",
          },
        },
        item: {
          bg: "transparent",
          fontSize: "13px",
          fontWeight: "500",
          color: "#141824",
          _hover: {
            bg: "#EEF1F8",
          },
          _focus: {
            bg: "#EEF1F8",
          },
          _dark: {
            color: "#DFE2F1",
            _hover: {
              bg: "#262A35",
            },
            _focus: {
              bg: "#262A35",
            },
          },
        },
      },
    },
    Popover: {
      baseStyle: {
        content: {
          borderRadius: "10px",
          bg: "#FFFFFF",
          borderColor: "#D5DAE6",
          _dark: {
            bg: "#1B1F2A",
            borderColor: "#32384A",
          },
        },
      },
    },
    Button: {
      variants: {
        solid: (props: { colorScheme: string }) =>
          props.colorScheme === "primary"
            ? {
                bg: "#5865F2",
                color: "#FFFDFF",
                borderRadius: "8px",
                fontWeight: "600",
                _hover: {
                  bg: "#3F4CDA",
                  _disabled: { bg: "#5865F2" },
                },
                _active: {
                  bg: "#313CB8",
                },
              }
            : {},
      },
    },
    Select: {
      baseStyle: {
        field: {
          borderRadius: "8px",
          _dark: {
            bg: "#1B1F2A",
            borderColor: "#32384A",
          },
        },
      },
    },
    FormHelperText: {
      baseStyle: {
        fontSize: "xs",
      },
    },
    FormLabel: {
      baseStyle: {
        fontSize: "sm",
        fontWeight: "medium",
        mb: "1",
        _dark: { color: "#C6C5D7" },
      },
    },
    Input: {
      baseStyle: {
        addon: {
          _dark: {
            bg: "#262A35",
            borderColor: "#32384A",
            _placeholder: {
              color: "#8F8FA0",
            },
          },
        },
        field: {
          borderRadius: "8px",
          _focusVisible: {
            boxShadow: "0 0 0 1px #BEC2FF",
            borderColor: "#BEC2FF",
          },
          _dark: {
            bg: "#171B26",
            borderColor: "#32384A",
            color: "#DFE2F1",
            _disabled: {
              color: "#8F8FA0",
              borderColor: "#32384A",
            },
            _placeholder: {
              color: "#8F8FA0",
            },
          },
        },
      },
    },
    Tooltip: {
      baseStyle: {
        borderRadius: "6px",
        px: "2.5",
        py: "1",
        fontSize: "xs",
        fontWeight: "600",
        bg: "#262A35",
        color: "#DFE2F1",
        border: "1px solid #32384A",
      },
    },
  },
});
