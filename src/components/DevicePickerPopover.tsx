/**
 * Lawaih Phase 4 — "Lawaih Connect" Device Picker & Stream Quality Popover
 *
 * Clean Spotify-style device switcher popover anchored to the Player Bar:
 *  - Shows all live devices connected to `UserConnectDO`
 *  - One-tap "Listen on This Device" (atomic <200ms transfer_playback)
 *  - One-tap "Control Remotely" (sends remote commands without moving audio)
 *  - Quick Adaptive Stream Quality selector (`Auto`, `Data Saver`, `Standard`, `High`)
 *  - One-tap Drive / Commute Mode trigger
 */

import React, { useEffect, useState } from 'react';
import { Platform } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { ENCORE, Z_INDEX } from '../constants/encoreTheme';
import {
  ConnectPlaybackSnapshot,
  connectService,
} from '../services/connectService';
import {
  adaptiveStreamService,
  StreamQualityPreference,
  StreamQualityTier,
} from '../services/adaptiveStreamService';

interface DevicePickerPopoverProps {
  open: boolean;
  onClose: () => void;
  onOpenDriveMode: () => void;
  onShowToast?: (msg: string) => void;
}

const QUALITY_OPTIONS: Array<{ id: StreamQualityPreference; label: string; sub: string }> = [
  { id: 'auto', label: 'Auto', sub: 'Network-aware zero-buffer' },
  { id: 'low', label: 'Data Saver', sub: '48–64 kbps · ~0.4 MB/min' },
  { id: 'medium', label: 'Standard', sub: '128 kbps · Balanced' },
  { id: 'high', label: 'High', sub: '256–320 kbps · Wi-Fi master' },
];

export const DevicePickerPopover: React.FC<DevicePickerPopoverProps> = ({
  open,
  onClose,
  onOpenDriveMode,
  onShowToast,
}) => {
  const [snapshot, setSnapshot] = useState<ConnectPlaybackSnapshot>(() => connectService.getSnapshot());
  const [connected, setConnected] = useState<boolean>(() => connectService.isConnected());
  const [qualityPref, setQualityPref] = useState<StreamQualityPreference>(() =>
    adaptiveStreamService.getPreference()
  );
  const [activeTier, setActiveTier] = useState<StreamQualityTier>(() =>
    adaptiveStreamService.getEffectiveTier()
  );

  const thisDevice = connectService.getDevice();

  useEffect(() => {
    const unsubConnect = connectService.subscribe((snap, isConn) => {
      setSnapshot(snap);
      setConnected(isConn);
    });
    const unsubStream = adaptiveStreamService.subscribe((tier, pref) => {
      setActiveTier(tier);
      setQualityPref(pref);
    });
    return () => {
      unsubConnect();
      unsubStream();
    };
  }, []);

  if (!open || Platform.OS !== 'web') return null;

  const deviceList =
    snapshot.devices.length > 0
      ? snapshot.devices
      : [thisDevice];

  const isThisActive =
    !snapshot.active_device_id || snapshot.active_device_id === thisDevice.id;

  const iconForType = (type: string): keyof typeof Ionicons.glyphMap => {
    if (type === 'android' || type === 'ios') return 'phone-portrait-outline';
    return 'desktop-outline';
  };

  return (
    <div
      onClick={onClose}
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: Z_INDEX.POPOVER_MENU,
        backgroundColor: 'rgba(15, 17, 18, 0.35)',
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          position: 'fixed',
          right: 16,
          bottom: 84,
          width: 312,
          maxWidth: 'calc(100vw - 32px)',
          backgroundColor: ENCORE.bgCharcoal,
          border: `1px solid ${ENCORE.borderSubtle}`,
          borderRadius: 12,
          padding: 16,
          boxShadow: '0 20px 48px rgba(0, 0, 0, 0.65)',
          display: 'flex',
          flexDirection: 'column',
          gap: 14,
        }}
      >
        {/* Header */}
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <div>
            <div style={{ color: '#FFFFFF', fontSize: 15, fontWeight: 800 }}>
              Lawaih Connect
            </div>
            <div style={{ color: ENCORE.textSecondary, fontSize: 12 }}>
              {connected ? 'Live cross-device sync ready' : 'Local playback mode'}
            </div>
          </div>
          <button
            type="button"
            aria-label="Close device picker"
            onClick={onClose}
            style={{
              width: 32,
              height: 32,
              borderRadius: '50%',
              border: 'none',
              background: 'transparent',
              color: ENCORE.textSecondary,
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <Ionicons name="close" size={18} color={ENCORE.textSecondary} />
          </button>
        </div>

        {/* Connected Devices List */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          {deviceList.map((dev) => {
            const active = dev.id === (snapshot.active_device_id || thisDevice.id);
            const isSelf = dev.id === thisDevice.id;
            return (
              <div
                key={dev.id}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 10,
                  padding: '10px 12px',
                  borderRadius: 8,
                  backgroundColor: active ? 'rgba(52, 136, 136,0.14)' : 'rgba(255,255,255,0.05)',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
                  <Ionicons
                    name={iconForType(dev.type)}
                    size={20}
                    color={active ? ENCORE.accentGreen : '#FFFFFF'}
                  />
                  <div style={{ minWidth: 0 }}>
                    <div
                      style={{
                        color: active ? ENCORE.accentGreen : '#FFFFFF',
                        fontSize: 13.5,
                        fontWeight: 700,
                        whiteSpace: 'nowrap',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                      }}
                    >
                      {dev.name} {isSelf ? '(This device)' : ''}
                    </div>
                    <div style={{ color: ENCORE.textSecondary, fontSize: 11.5 }}>
                      {active ? 'Active playback' : 'Available for handoff'}
                    </div>
                  </div>
                </div>

                {!active ? (
                  <button
                    type="button"
                    onClick={() => {
                      connectService.transferPlayback(dev.id, true);
                      onShowToast?.(
                        isSelf ? 'Switched playback to this device' : `Transferred playback to ${dev.name}`
                      );
                      onClose();
                    }}
                    style={{
                      height: 30,
                      padding: '0 10px',
                      borderRadius: 9999,
                      border: 'none',
                      backgroundColor: ENCORE.accentGreen,
                      color: '#000000',
                      fontSize: 11.5,
                      fontWeight: 800,
                      cursor: 'pointer',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    {isSelf ? 'Listen Here' : 'Transfer'}
                  </button>
                ) : null}
              </div>
            );
          })}
        </div>

        {/* Remote Control Strip when another device is active */}
        {!isThisActive ? (
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              padding: '8px 10px',
              borderRadius: 8,
              backgroundColor: 'rgba(255,255,255,0.06)',
            }}
          >
            <span style={{ color: ENCORE.textSecondary, fontSize: 12, fontWeight: 600 }}>
              Control Remotely
            </span>
            <div style={{ display: 'flex', gap: 6 }}>
              <button
                type="button"
                aria-label="Remote previous"
                onClick={() => connectService.sendRemoteCommand('prev')}
                style={{ width: 32, height: 32, borderRadius: '50%', border: 'none', backgroundColor: '#181818', color: '#FFF', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center' }}
              >
                <Ionicons name="play-skip-back" size={14} color="#FFF" />
              </button>
              <button
                type="button"
                aria-label="Remote play or pause"
                onClick={() =>
                  connectService.sendRemoteCommand(snapshot.is_playing ? 'pause' : 'play')
                }
                style={{ width: 32, height: 32, borderRadius: '50%', border: 'none', backgroundColor: '#FFF', color: '#000', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center' }}
              >
                <Ionicons name={snapshot.is_playing ? 'pause' : 'play'} size={14} color="#000" />
              </button>
              <button
                type="button"
                aria-label="Remote next"
                onClick={() => connectService.sendRemoteCommand('next')}
                style={{ width: 32, height: 32, borderRadius: '50%', border: 'none', backgroundColor: '#181818', color: '#FFF', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center' }}
              >
                <Ionicons name="play-skip-forward" size={14} color="#FFF" />
              </button>
            </div>
          </div>
        ) : null}

        {/* Adaptive Stream Quality Selector */}
        <div style={{ borderTop: '1px solid rgba(255,255,255,0.08)', paddingTop: 12 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
            <span style={{ color: '#FFFFFF', fontSize: 12.5, fontWeight: 700 }}>
              Stream Quality
            </span>
            <span style={{ color: ENCORE.accentGreen, fontSize: 11.5, fontWeight: 700 }}>
              {(() => {
                const tierLabel =
                  activeTier === 'low'
                    ? 'Data Saver'
                    : activeTier === 'medium'
                    ? 'Standard'
                    : 'High';
                return qualityPref === 'auto'
                  ? `Active: Auto (${tierLabel})`
                  : `Active: ${tierLabel}`;
              })()}
            </span>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
            {QUALITY_OPTIONS.map((opt) => {
              const selected = qualityPref === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => {
                    adaptiveStreamService.setPreference(opt.id);
                    onShowToast?.(`Audio quality set to ${opt.label}`);
                  }}
                  style={{
                    padding: '8px 10px',
                    borderRadius: 8,
                    border: 'none',
                    backgroundColor: selected ? '#FFFFFF' : 'rgba(255,255,255,0.07)',
                    color: selected ? '#000000' : '#FFFFFF',
                    textAlign: 'left',
                    cursor: 'pointer',
                  }}
                >
                  <div style={{ fontSize: 12.5, fontWeight: 700 }}>{opt.label}</div>
                  <div
                    style={{
                      fontSize: 10.5,
                      color: selected ? 'rgba(0,0,0,0.65)' : ENCORE.textSecondary,
                      marginTop: 2,
                    }}
                  >
                    {opt.sub}
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* One-Tap Car / Commute Drive Mode */}
        <button
          type="button"
          onClick={() => {
            onClose();
            onOpenDriveMode();
          }}
          style={{
            height: 40,
            borderRadius: 9999,
            border: 'none',
            backgroundColor: 'rgba(255,255,255,0.1)',
            color: '#FFFFFF',
            fontSize: 13,
            fontWeight: 700,
            cursor: 'pointer',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 8,
          }}
        >
          <Ionicons name="car-outline" size={18} color={ENCORE.accentGreen} />
          Open Car / Drive Mode
        </button>
      </div>
    </div>
  );
};
