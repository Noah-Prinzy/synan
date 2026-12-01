import React, { useMemo } from "react";
import { View } from "react-native";
import Svg, { Path, Rect } from "react-native-svg";
import { buildQrSvgPath } from "../data/qr-matrix";

interface QrPassCodeProps {
  value: string;
  size: number;
}

/**
 * High-contrast rotating QR code rendered as a single SVG path on a pure white square pad
 * (mandatory for fast optical gate scans in both dark and light themes).
 */
export function QrPassCode({ value, size }: QrPassCodeProps) {
  const { viewBoxSize, path } = useMemo(() => buildQrSvgPath(value, 2), [value]);
  return (
    <View
      style={{
        width: size,
        height: size,
        backgroundColor: "#FFFFFF",
        alignItems: "center",
        justifyContent: "center",
      }}
      accessibilityLabel="Rotating gate QR pass"
      accessibilityRole="image"
    >
      <Svg width={size} height={size} viewBox={`0 0 ${viewBoxSize} ${viewBoxSize}`}>
        <Rect x={0} y={0} width={viewBoxSize} height={viewBoxSize} fill="#FFFFFF" />
        <Path d={path} fill="#0A0A0A" />
      </Svg>
    </View>
  );
}
