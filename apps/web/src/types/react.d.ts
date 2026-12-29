import "react";

// Allow CSS custom properties (e.g. --chars, --type-ms) on React inline styles
// without unsafe type assertions.
declare module "react" {
  interface CSSProperties {
    [key: `--${string}`]: string | number | undefined;
  }
}
