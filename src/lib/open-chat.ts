"use client";

import { useSyncExternalStore } from "react";
import type { ChannelType } from "./types";

/** ช่องทางของแชทที่เปิดอยู่ (หน้าแชทบอก · แถบโควตา LINE ใน layout ใช้) · null = ไม่ได้เปิดแชท */
let current: ChannelType | null = null;
const listeners = new Set<() => void>();

export function setOpenChatChannel(type: ChannelType | null) {
  if (type === current) return;
  current = type;
  for (const fn of listeners) fn();
}
const subscribe = (fn: () => void) => { listeners.add(fn); return () => { listeners.delete(fn); }; };
export const useOpenChatChannel = () => useSyncExternalStore(subscribe, () => current, () => null);
