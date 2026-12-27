import React, { type CSSProperties as CSS, type ReactNode } from "react";
import { Easing, interpolate } from "remotion";
import { measureDisplayChars } from "@workbench/schema";

export const ink = "#102c40",
  muted = "#536c80",
  blue = "#215eaf",
  teal = "#006f62",
  rust = "#b6411c",
  line = "#dce5ed";
export const hues = ["#206bd5", "#048779", "#d46c1e", "#8653c8"];
export const box = (
  left: number,
  top: number,
  width?: number,
  height?: number,
): CSS => ({ position: "absolute", left, top, width, height });
export const row: CSS = { display: "flex", alignItems: "center", gap: 20 };
export const center: CSS = { ...row, justifyContent: "center" };
export const pct = (x: number, a: number, b: number) =>
  interpolate(x, [a, b], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });
export const ease = (x: number, a: number, b: number) =>
  Easing.bezier(0.33, 0, 0.17, 1)(pct(x, a, b));
export function arrive(f: number, at = 0): CSS {
  const k = ease(f, at, at + 13);
  return { opacity: k, translate: "0 " + (1 - k) * 20 + "px" };
}
// 等效宽度用于保守缩小字号，避免英文长文件名把图标或相邻列挤出画面。
export function Label({
  children,
  width,
  size = 36,
}: {
  children: string;
  width: number;
  size?: number;
}) {
  return (
    <span
      style={{
        fontSize: Math.min(
          size,
          Math.floor(width / (measureDisplayChars(children) * 1.12)),
        ),
        lineHeight: 1.4,
      }}
    >
      {children}
    </span>
  );
}
export function Doc({
  color = blue,
  w = 54,
  table = false,
}: {
  color?: string;
  w?: number;
  table?: boolean;
}) {
  return (
    <svg
      style={{ flexShrink: 0 }}
      width={w}
      height={w * 1.14}
      viewBox="0 0 90 104"
      fill="none"
    >
      <path d="M15 9h41l22 22v65H15Z" fill="#183851" opacity=".1" />
      <path
        d="M20 4h34l22 22v61q0 6-6 6H20q-6 0-6-6V10q0-6 6-6Z"
        stroke={color}
        strokeWidth="3"
        fill="#fff"
      />
      <path d="M54 4v22h22Z" fill={color} opacity=".65" />
      <path
        d="M27 26h13M27 44h35M27 57h35M27 70h35"
        stroke={color}
        strokeWidth="4"
        strokeLinecap="round"
      />
      {table ? (
        <path d="M27 44v26m17-26v26m18-26v26" stroke={color} strokeWidth={3} />
      ) : (
        <rect x="6" y="72" width="33" height="14" rx="4" fill={color} />
      )}
    </svg>
  );
}
export function Folder({
  color = blue,
  w = 65,
  open = 0,
}: {
  color?: string;
  w?: number;
  open?: number;
}) {
  return (
    <svg
      style={{ flexShrink: 0 }}
      width={w}
      height={w * 0.81}
      viewBox="0 0 100 81"
    >
      <path d="M3 72V10Q3 4 10 4H38L48 14H90Q97 14 97 22V72Z" fill={color} />
      <rect
        x="10"
        y={22 - 13 * open}
        width="78"
        height="44"
        rx="4"
        fill="#c9def2"
      />
      <rect
        x="15"
        y={25 - 10 * open}
        width="75"
        height="42"
        rx="4"
        fill="#fff"
      />
      <rect
        y={30 + open * 7}
        width="100"
        height={47 - open * 7}
        rx="6"
        fill={color}
      />
      <rect
        y={30 + open * 7}
        width="100"
        height={47 - open * 7}
        rx="6"
        fill="#fff"
        opacity=".2"
      />
    </svg>
  );
}
export function Panel({
  title,
  info,
  children,
  x = 0,
  w = 1728,
  icon,
  style,
}: {
  title: string;
  info?: string;
  children: ReactNode;
  x?: number;
  w?: number;
  icon?: ReactNode;
  style?: CSS;
}) {
  return (
    <div
      style={{
        ...box(x, 0, w, 740),
        borderRadius: 25,
        background: "white",
        boxShadow: "0 20px 46px -14px #15394c35, 0 0 0 2px #23435a13",
        overflow: "hidden",
        ...style,
      }}
    >
      <div
        style={{
          ...row,
          padding: "0 34px",
          height: 92,
          borderBottom: "2px solid " + line,
          background: "linear-gradient(#fff,#f4f7fa)",
          fontWeight: 650,
        }}
      >
        {icon ?? (
          <div style={{ ...row, gap: 10 }}>
            {["#fa8063", "#f5bf50", "#5cbe98"].map((c) => (
              <div
                key={c}
                style={{
                  width: 19,
                  height: 19,
                  borderRadius: 15,
                  background: c,
                }}
              />
            ))}
          </div>
        )}
        <Label width={w - (info ? 355 : 180)} size={34}>
          {title}
        </Label>
        <span
          style={{
            marginLeft: "auto",
            color: muted,
            fontSize: 28,
            fontWeight: 500,
          }}
        >
          {info}
        </span>
      </div>
      {children}
    </div>
  );
}
export function Button({
  children,
  done = false,
  x = 1400,
  y = 607,
  w = 272,
}: {
  children: ReactNode;
  done?: boolean;
  x?: number;
  y?: number;
  w?: number;
}) {
  return (
    <div
      style={{
        ...box(x, y, w, 83),
        ...center,
        fontWeight: 640,
        fontSize: 35,
        color: "white",
        borderRadius: 17,
        background: done ? teal : ink,
      }}
    >
      {children}
    </div>
  );
}
// 路点与文件拖拽共用画布坐标，指针弧线只影响移动过程，落点始终与目标重合。
export type Key = [number, number, number];
export function position(f: number, path: Key[]) {
  const i = path.findIndex((k) => k[0] > f);
  if (i <= 0) return path[i === 0 ? 0 : path.length - 1].slice(1);
  const [a, x, y] = path[i - 1],
    [b, X, Y] = path[i],
    p = ease(f, a, b);
  return [
    x + (X - x) * p,
    y +
      (Y - y) * p -
      Math.min(60, Math.abs(X - x) * 0.1) * Math.sin(Math.PI * p),
  ];
}
export function Cursor({
  f,
  path,
  clicks = [],
}: {
  f: number;
  path: Key[];
  clicks?: number[];
}) {
  const [x, y] = position(f, path),
    dt = f - Math.max(-60, ...clicks.filter((v) => v <= f)),
    k = pct(dt, 0, 16);
  return (
    <div
      style={{
        ...box(x, y),
        opacity: ease(f, path[0][0] - 5, path[0][0] + 2),
        zIndex: 5,
      }}
    >
      <div
        style={{
          ...box(-41, -41, 82, 82),
          borderRadius: 80,
          background: "#f9ae3d40",
        }}
      />
      <div
        style={{
          ...box(-49, -49, 98, 98),
          border: "6px solid #eb872d",
          borderRadius: 80,
          opacity: 1 - k,
          scale: 0.25 + k,
        }}
      />
      <svg
        style={{
          ...box(-4, -4),
          scale: 1 - 0.22 * Math.sin(Math.PI * pct(dt, 0, 7)),
          filter: "drop-shadow(0 4px 3px #16294055)",
        }}
        width={55}
        height={70}
        viewBox="0 0 55 70"
      >
        <path
          d="M4 4L8 54 22 42 32 63 43 58 33 37 51 36Z"
          stroke="#fff"
          strokeWidth={4}
          strokeLinejoin="round"
          fill={ink}
        />
      </svg>
    </div>
  );
}
