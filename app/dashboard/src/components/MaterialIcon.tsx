import { FC } from "react";

type MaterialIconProps = {
  name: string;
  size?: number;
  filled?: boolean;
  className?: string;
};

export const MaterialIcon: FC<MaterialIconProps> = ({
  name,
  size = 18,
  filled = false,
  className = "",
}) => (
  <span
    className={`material-symbols-outlined notranslate ${className}`.trim()}
    translate="no"
    aria-hidden="true"
    style={{
      fontSize: `${size}px`,
      fontVariationSettings: `'FILL' ${filled ? 1 : 0}, 'wght' 400, 'GRAD' 0, 'opsz' 20`,
    }}
  >
    {name}
  </span>
);
