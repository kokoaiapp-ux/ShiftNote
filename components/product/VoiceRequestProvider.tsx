"use client";
import { createContext, useContext } from 'react';
export type VoiceRequest = (body: FormData, signal: AbortSignal) => Promise<Response>;
export const VoiceRequestContext = createContext<VoiceRequest | null>(null);
export function useVoiceRequest() { return useContext(VoiceRequestContext); }
