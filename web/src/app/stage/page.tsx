'use client';

import React, { useEffect, useState, useRef } from 'react';
import { RaffleWheel, WheelSegment, RaffleWheelHandle } from '@/components/wheel/RaffleWheel';
import { WinnerModal } from '@/components/stage/WinnerModal';
import { StageControls } from '@/components/stage/StageControls';
import { PrizeSelectorModal } from '@/components/stage/PrizeSelectorModal';
import { soundManager } from '@/lib/sound';

export default function StagePage() {
  const wheelRef = useRef<RaffleWheelHandle | null>(null);
  const [sessionId, setSessionId] = useState<string>('');
  const [isMaster, setIsMaster] = useState(true);
  const isMasterRef = useRef(true);
  useEffect(() => {
    isMasterRef.current = isMaster;
  }, [isMaster]);

  const sessionIdRef = useRef<string>('');
  useEffect(() => {
    sessionIdRef.current = sessionId;
  }, [sessionId]);

  useEffect(() => {
    let currentId = sessionStorage.getItem('raffle_stage_session_id');
    if (!currentId) {
      currentId = 'stage_' + Math.random().toString(36).substring(2, 11) + '_' + Date.now();
      sessionStorage.setItem('raffle_stage_session_id', currentId);
    }
    sessionIdRef.current = currentId;
    setSessionId(currentId);
  }, []);

  const [segments, setSegments] = useState<WheelSegment[]>([]);
  const segmentsRef = useRef<WheelSegment[]>([]);
  segmentsRef.current = segments;
  const [loading, setLoading] = useState(true);
  const [currentWinner, setCurrentWinner] = useState<WheelSegment | null>(null);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [isPrizeSelectorOpen, setIsPrizeSelectorOpen] = useState(false);
  const [isMuted, setIsMuted] = useState(false);
  const [isSpinning, setIsSpinning] = useState(false);
  const isSpinningRef = useRef(false);
  useEffect(() => {
    isSpinningRef.current = isSpinning;
  }, [isSpinning]);
  const lastSeenTriggerRef = useRef(-1);
  const lastSeenReloadGuestsRef = useRef(0);
  const ignoreNullWinnerUntilRef = useRef(0);
  const ignoreWinnerUntilRef = useRef(0);
  const isConfirmingRef = useRef(false);
  const [pointingAttendee, setPointingAttendee] = useState<WheelSegment | null>(null);
  const [lockedSpotlightName, setLockedSpotlightName] = useState<string | null>(null);

  // Hidden by default top header, Show prize card by default
  const [showTopHeader, setShowTopHeader] = useState(false);
  const [showPrizeCard, setShowPrizeCard] = useState(true);

  // Settings loaded from /api/settings
  const [duration, setDuration] = useState(8);
  const [power, setPower] = useState<'low' | 'medium' | 'high'>('high');
  const [fontSize, setFontSize] = useState(13);
  const [wheelSize, setWheelSize] = useState(900);
  const [allowManualSpin, setAllowManualSpin] = useState(false);

  const [allPrizesClaimed, setAllPrizesClaimed] = useState(false);
  const [modeAnnouncement, setModeAnnouncement] = useState<{
    type: 'GRAND' | 'REGULAR';
    count: number;
    title: string;
    subtitle: string;
  } | null>(null);
  const prevIsGrandRef = useRef<boolean | null>(null);

  const [selectedPrize, setSelectedPrize] = useState<{ id?: number; name: string; isGrand: boolean; imagePath?: string | null }>({
    name: 'Loading Prize...',
    isGrand: false,
    imagePath: null,
  });
  const selectedPrizeRef = useRef(selectedPrize);
  selectedPrizeRef.current = selectedPrize;

  const [activeLocation, setActiveLocation] = useState<string>('ALL');
  const activeLocationRef = useRef<string>('ALL');
  const [activeYear, setActiveYear] = useState<number>(2026);
  const activeYearRef = useRef<number>(2026);
  const [activeEventName, setActiveEventName] = useState<string>('Unified Event');
  const lastSeenSettingsUpdateRef = useRef<number>(0);
  const wheelFetchSeqRef = useRef<number>(0);

  const loadSettingsAndWheel = async () => {
    try {
      const res = await fetch('/api/settings', { cache: 'no-store' });
      if (res.ok) {
        const data = await res.json();
        const loc = data.activeLocation || 'ALL';
        const yr = data.activeYear || 2026;
        const evName = data.activeEventName || 'Unified Event';
        if (data.duration) setDuration(data.duration);
        if (data.power) setPower(data.power);
        if (data.fontSize) setFontSize(data.fontSize);
        if (data.wheelSize) setWheelSize(data.wheelSize);
        if (data.updatedAt) lastSeenSettingsUpdateRef.current = data.updatedAt;
        activeLocationRef.current = loc;
        activeYearRef.current = yr;
        setActiveLocation(loc);
        setActiveYear(yr);
        setActiveEventName(evName);
        loadWheelData(loc, yr);
        return;
      }
    } catch (e) {
      console.warn('Failed to load settings:', e);
    }
    loadWheelData();
  };

  const loadWheelData = async (loc?: string, yr?: number, isGrand?: boolean) => {
    const reqSeq = ++wheelFetchSeqRef.current;
    try {
      const targetLoc = loc ?? activeLocationRef.current;
      const targetYr = yr ?? activeYearRef.current;
      const grandFlag = isGrand !== undefined ? isGrand : selectedPrizeRef.current.isGrand;
      const res = await fetch(
        `/api/wheel?location=${encodeURIComponent(targetLoc)}&year=${encodeURIComponent(targetYr)}&isGrand=${grandFlag}`,
        { cache: 'no-store' }
      );
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      // Discard out-of-order responses from earlier location/scope requests
      if (reqSeq !== wheelFetchSeqRef.current) return;
      if (Array.isArray(data.segments)) {
        setSegments(data.segments);
        // Defensive guard (Issue #14): never keep a removed attendee displayed under the wheel
        setPointingAttendee((prev) =>
          prev && data.segments.some((s: WheelSegment) => s.id === prev.id) ? prev : null
        );

        // Detect mode change transition (e.g., switched between Regular Draw and Grand Prize)
        if (prevIsGrandRef.current !== null && prevIsGrandRef.current !== grandFlag) {
          if (grandFlag) {
            setModeAnnouncement({
              type: 'GRAND',
              count: data.segments.length,
              title: '🌟 GRAND PRIZE MODE ACTIVATED 🌟',
              subtitle: `All ${data.segments.length} registered participants returned to the wheel!`,
            });
          } else {
            setModeAnnouncement({
              type: 'REGULAR',
              count: data.segments.length,
              title: '🎁 REGULAR DRAW MODE',
              subtitle: `Wheel updated with ${data.segments.length} eligible participants.`,
            });
          }
          setTimeout(() => {
            setModeAnnouncement(null);
          }, 4500);
        }
        prevIsGrandRef.current = grandFlag;
      }
      if (typeof data.allPrizesClaimed === 'boolean') {
        setAllPrizesClaimed(data.allPrizesClaimed);
      }
      // If no prize currently selected or still in initial state, sync with first prize from database
      if (data.regularPrizes?.length > 0 || data.grandPrizes?.length > 0) {
        const firstPrize = data.regularPrizes?.[0] || data.grandPrizes?.[0];
        const prev = selectedPrizeRef.current;
        if (!prev.id && (prev.name === 'Loading Prize...' || prev.name === 'General Raffle Prize')) {
          setSelectedPrize({
            id: firstPrize.id,
            name: firstPrize.name,
            isGrand: firstPrize.isGrandPrize,
            imagePath: firstPrize.imagePath || null,
          });
          // If the auto-selected first prize is Grand Prize while we loaded Regular segments, immediately reload Grand segments!
          if (Boolean(firstPrize.isGrandPrize) !== grandFlag) {
            loadWheelData(targetLoc, targetYr, Boolean(firstPrize.isGrandPrize));
            return;
          }
        }
      }
    } catch (err) {
      console.error('Failed to load wheel data:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    let isMounted = true;

    // 1. Initial fetch of settings & stage state before loading attendees
    Promise.all([
      fetch('/api/settings', { cache: 'no-store' }).then((r) => (r.ok ? r.json() : null)).catch(() => null),
      fetch('/api/wheel/state', { cache: 'no-store' }).then((r) => (r.ok ? r.json() : null)).catch(() => null),
    ]).then(([settingsData, stateData]) => {
      if (!isMounted) return;
      const loc = settingsData?.activeLocation || stateData?.state?.location || 'ALL';
      const yr = settingsData?.activeYear || stateData?.state?.eventYear || 2026;
      const evName = settingsData?.activeEventName || 'Unified Event';
      if (settingsData?.duration) setDuration(settingsData.duration);
      if (settingsData?.power) setPower(settingsData.power);
      if (settingsData?.fontSize) setFontSize(settingsData.fontSize);
      if (settingsData?.wheelSize) setWheelSize(settingsData.wheelSize);
      if (settingsData?.updatedAt) lastSeenSettingsUpdateRef.current = settingsData.updatedAt;

      activeLocationRef.current = loc;
      activeYearRef.current = yr;
      setActiveLocation(loc);
      setActiveYear(yr);
      setActiveEventName(evName);

      let initialIsGrand = false;
      if (stateData?.state?.prizeName) {
        initialIsGrand = Boolean(stateData.state.isGrand);
        setSelectedPrize({
          id: stateData.state.grandPrizeId,
          name: stateData.state.prizeName,
          isGrand: initialIsGrand,
          imagePath: stateData.state.prizeImagePath || null,
        });
      }
      if (stateData?.state?.reloadGuestsCount !== undefined) {
        lastSeenReloadGuestsRef.current = stateData.state.reloadGuestsCount;
      }
      loadWheelData(loc, yr, initialIsGrand);
    });

    // 2. Poll for remote spin triggers & live settings updates (500ms for master stage)
    let heartbeatTick = 0;

    const pollInterval = 500;

    const interval = setInterval(async () => {
      try {
        heartbeatTick++;
        // Stage heartbeat ping every ~2 seconds (every 4 ticks of 500ms)
        const sendHeartbeat = heartbeatTick % 4 === 1;

        const currentSessionId = sessionIdRef.current;
        const [stateRes, settingsRes] = await Promise.all([
          fetch(`/api/wheel/state?sessionId=${encodeURIComponent(currentSessionId)}`, { cache: 'no-store' }),
          fetch('/api/settings', { cache: 'no-store' }),
          sendHeartbeat && currentSessionId
            ? fetch('/api/wheel/state', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ action: 'STAGE_HEARTBEAT', sessionId: currentSessionId }),
              })
                .then((r) => r.json())
                .catch(() => null)
            : Promise.resolve(null),
        ]);

        if (!isMounted) return;

        // Process settings FIRST so activeLocationRef / activeYearRef are always up to date
        // before any reloadGuestsCount fetch runs!
        let locationOrYearChanged = false;
        if (settingsRes.ok) {
          const cfg = await settingsRes.json();
          if (cfg.updatedAt && cfg.updatedAt > lastSeenSettingsUpdateRef.current) {
            lastSeenSettingsUpdateRef.current = cfg.updatedAt;
            if (cfg.duration) setDuration(cfg.duration);
            if (cfg.power) setPower(cfg.power);
            if (cfg.fontSize) setFontSize(cfg.fontSize);
            if (cfg.wheelSize) setWheelSize(cfg.wheelSize);

            if (
              cfg.activeLocation &&
              (cfg.activeLocation !== activeLocationRef.current || (cfg.activeYear || 2026) !== activeYearRef.current)
            ) {
              activeLocationRef.current = cfg.activeLocation;
              activeYearRef.current = cfg.activeYear || 2026;
              setActiveLocation(activeLocationRef.current);
              setActiveYear(activeYearRef.current);
              locationOrYearChanged = true;
            }
          }
        }

        let reloadedFromState = false;
        if (stateRes.ok) {
          const data = await stateRes.json();
          const state = data.state;
          if (typeof data.isMaster === 'boolean') {
            setIsMaster(data.isMaster);
          }
          if (state) {
            // Initialize lastSeenTrigger on first poll so navigating to /stage doesn't fire stale past spins
            if (lastSeenTriggerRef.current === -1) {
              lastSeenTriggerRef.current = state.spinTriggerCount ?? 0;
            }

            // Reload wheel attendees when remote confirms a winner, location changes, or prize type switches
            if (state.reloadGuestsCount && state.reloadGuestsCount > lastSeenReloadGuestsRef.current) {
              lastSeenReloadGuestsRef.current = state.reloadGuestsCount;
              reloadedFromState = true;
              // Only clear active spotlight/winner when there is no active announced winner
              if (!state.winner && !isSpinningRef.current && Date.now() > ignoreNullWinnerUntilRef.current) {
                setLockedSpotlightName(null);
                setCurrentWinner(null);
                setPointingAttendee(null);
              }
              loadWheelData(activeLocationRef.current, activeYearRef.current, state.isGrand);
            } else if (locationOrYearChanged) {
              loadWheelData(activeLocationRef.current, activeYearRef.current, state.isGrand);
              reloadedFromState = true;
            }

            // Sync allPrizesClaimed from state
            if (state.allPrizesClaimed !== undefined) {
              setAllPrizesClaimed(Boolean(state.allPrizesClaimed));
            } else if (state.prizeName === 'All Prizes Claimed!') {
              setAllPrizesClaimed(true);
            }

            // Sync selected prize from remote (clean comparison outside updater so React 19 never drops side-effects)
            if (state.prizeName) {
              const prev = selectedPrizeRef.current;
              const nextIsGrand = Boolean(state.isGrand);
              const nextImage = state.prizeImagePath || null;
              if (
                prev.name !== state.prizeName ||
                prev.id !== state.grandPrizeId ||
                prev.isGrand !== nextIsGrand ||
                prev.imagePath !== nextImage
              ) {
                // Issue #14: Reset spotlight banner and previous winner when selecting a new prize
                setLockedSpotlightName(null);
                setCurrentWinner(null);
                setPointingAttendee(null);
                setIsModalOpen(false);
                setSelectedPrize({
                  id: state.grandPrizeId,
                  name: state.prizeName,
                  isGrand: nextIsGrand,
                  imagePath: nextImage,
                });
              }
            }

            // Trigger remote spin
            if (state.status === 'SPINNING' && state.spinTriggerCount > lastSeenTriggerRef.current) {
              lastSeenTriggerRef.current = state.spinTriggerCount;
              setIsModalOpen(false);
              setCurrentWinner(null);
              setLockedSpotlightName(null);
              setPointingAttendee(null);
              
              // If target winner segment ID is provided, find its index so all screens stop identically
              let targetIdx: number | undefined = undefined;
              if (state.targetWinnerId) {
                const foundIdx = segmentsRef.current.findIndex((s) => s.id === state.targetWinnerId);
                if (foundIdx !== -1) {
                  targetIdx = foundIdx;
                  const remoteTarget = segmentsRef.current[foundIdx];
                  const preloadSrc = remoteTarget?.imagePath || remoteTarget?.thumbPath;
                  if (preloadSrc) {
                    const preloadImg = new Image();
                    preloadImg.src = preloadSrc;
                  }
                }
              }
              wheelRef.current?.spinToWinner(targetIdx);
            }

            // If remote triggered respin, claim, or closed modal, dismiss winner dialog and clear spotlight cleanly
            if (state.winner === null) {
              if (!isSpinningRef.current && Date.now() > ignoreNullWinnerUntilRef.current) {
                setIsModalOpen(false);
                setCurrentWinner(null);
                setLockedSpotlightName(null);
                setPointingAttendee(null);
              }
            } else if (state.winner && !isSpinningRef.current && Date.now() > ignoreWinnerUntilRef.current) {
              // Synchronize announced winner across all stage screens (master and secondary displays)
              const syncedWinner = {
                id: state.winner.id,
                employeeId: state.winner.employeeId,
                name: state.winner.name,
                department: state.winner.department,
                imagePath: state.winner.imagePath,
                thumbPath: state.winner.thumbPath,
              };
              setCurrentWinner(syncedWinner);
              setLockedSpotlightName(state.winner.name);
              setPointingAttendee(syncedWinner);
              setIsModalOpen(true);
            }
          }
        }

        if (locationOrYearChanged && !reloadedFromState) {
          loadWheelData(activeLocationRef.current, activeYearRef.current);
        }
      } catch (e) {
        console.error(e);
      }
    }, pollInterval);

    return () => {
      isMounted = false;
      clearInterval(interval);
    };
  }, []);

  const handleTakeOverMaster = async () => {
    try {
      const res = await fetch('/api/wheel/state', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'TAKE_OVER_MASTER', sessionId }),
      });
      if (res.ok) {
        setIsMaster(true);
      }
    } catch (e) {
      console.error('Failed to take over master lock:', e);
    }
  };

  const handleSpinStart = async () => {
    if (!isMasterRef.current) return;
    if (segments.length === 0 || isSpinningRef.current) return;
    // Pick winner index upfront so all viewer screens (/raffle) and the stage wheel stop on the exact same person
    const winnerIdx = Math.floor(Math.random() * segments.length);
    const targetWinner = segments[winnerIdx];
    setLockedSpotlightName(null);
    setPointingAttendee(null);
    isSpinningRef.current = true;

    // 1. Immediately spin local wheel to the selected winner and preload their mugshot during the 8s spin
    if (targetWinner) {
      const preloadSrc = targetWinner.imagePath || targetWinner.thumbPath;
      if (preloadSrc) {
        const preloadImg = new Image();
        preloadImg.src = preloadSrc;
      }
    }
    wheelRef.current?.spinToWinner(winnerIdx);

    // 2. Broadcast spin trigger to /api/wheel/state so /raffle viewers spin synchronously
    try {
      const res = await fetch('/api/wheel/state', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'SPIN',
          sessionId,
          prizeName: selectedPrize.name,
          prizeImagePath: selectedPrize.imagePath,
          isGrand: selectedPrize.isGrand,
          grandPrizeId: selectedPrize.isGrand ? selectedPrize.id : null,
          targetWinnerId: targetWinner?.id,
          location: activeLocation,
          eventYear: activeYear,
        }),
      });
      if (res.ok) {
        const resData = await res.json();
        if (resData?.state?.spinTriggerCount !== undefined) {
          lastSeenTriggerRef.current = resData.state.spinTriggerCount;
        }
      }
    } catch (err) {
      console.error('Failed to broadcast spin:', err);
    }
  };

  const handleSpinEnd = async (winner: WheelSegment) => {
    // Grace window so an in-flight poll cannot dismiss the modal before WINNER_ANNOUNCED completes
    ignoreNullWinnerUntilRef.current = Date.now() + 2500;
    setCurrentWinner(winner);
    setLockedSpotlightName(winner.name);
    setPointingAttendee(winner);
    setIsModalOpen(true);

    if (!isMasterRef.current) return;

    try {
      await fetch('/api/wheel/state', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'WINNER_ANNOUNCED',
          sessionId,
          winner: {
            id: winner.id,
            employeeId: winner.employeeId,
            name: winner.name,
            department: winner.department,
            imagePath: winner.imagePath,
            thumbPath: winner.thumbPath,
          },
        }),
      });
    } catch (_) { }
  };

  const handleConfirmWinner = async () => {
    if (!currentWinner || isConfirmingRef.current) return;
    isConfirmingRef.current = true;
    const winnerToConfirm = currentWinner;
    const prizeToConfirm = selectedPrize;

    // Prevent any in-flight poll from re-opening the modal while the claim is processed
    ignoreWinnerUntilRef.current = Date.now() + 2500;
    setIsModalOpen(false);
    setCurrentWinner(null);
    setLockedSpotlightName(null);
    setPointingAttendee(null);

    try {
      const confirmRes = await fetch('/api/wheel/confirm', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          guestId: winnerToConfirm.id,
          prizeName: prizeToConfirm.name,
          prizeId: prizeToConfirm.id,
          grandPrizeId: prizeToConfirm.isGrand ? prizeToConfirm.id : null,
        }),
      });

      let nextIsGrand = prizeToConfirm.isGrand;
      if (confirmRes.ok) {
        const confirmData = await confirmRes.json();
        const st = confirmData?.stageState;
        if (st) {
          if (st.reloadGuestsCount !== undefined) {
            lastSeenReloadGuestsRef.current = st.reloadGuestsCount;
          }
          nextIsGrand = Boolean(st.isGrand);
          if (st.allPrizesClaimed !== undefined) {
            setAllPrizesClaimed(Boolean(st.allPrizesClaimed));
          }
          if (st.prizeName) {
            setSelectedPrize({
              id: st.grandPrizeId,
              name: st.prizeName,
              isGrand: nextIsGrand,
              imagePath: st.prizeImagePath || null,
            });
          }
        }
      }
      loadWheelData(activeLocationRef.current, activeYearRef.current, nextIsGrand);
    } catch (err) {
      console.error('Failed to confirm winner:', err);
    } finally {
      isConfirmingRef.current = false;
    }
  };

  const handleRespin = async () => {
    // Prevent any in-flight poll from re-opening the modal while RESPIN is processed
    ignoreWinnerUntilRef.current = Date.now() + 2500;
    setIsModalOpen(false);
    setCurrentWinner(null);
    setLockedSpotlightName(null);
    setPointingAttendee(null);
    try {
      await fetch('/api/wheel/state', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'RESPIN' }),
      });
    } catch (_) {}
  };

  const toggleMute = () => {
    const muted = soundManager.toggleMute();
    setIsMuted(muted);
  };

  const handleStopSpin = async () => {
    wheelRef.current?.resetWheel();
    setIsSpinning(false);
    try {
      await fetch('/api/wheel/state', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'STOP_SPIN', sessionId }),
      });
    } catch (_) {}
  };

  const handleLocationChange = async (newLoc: string) => {
    activeLocationRef.current = newLoc;
    setActiveLocation(newLoc);
    setLockedSpotlightName(null);
    setCurrentWinner(null);
    setPointingAttendee(null);
    setIsModalOpen(false);
    // Load immediately for instant UI responsiveness
    loadWheelData(newLoc, activeYearRef.current, selectedPrizeRef.current.isGrand);
    try {
      const res = await fetch('/api/settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ activeLocation: newLoc }),
      });
      if (res.ok) {
        const data = await res.json();
        if (data?.settings?.updatedAt) {
          lastSeenSettingsUpdateRef.current = data.settings.updatedAt;
        }
        const st = data?.stageState;
        if (st) {
          if (st.reloadGuestsCount !== undefined) {
            lastSeenReloadGuestsRef.current = st.reloadGuestsCount;
          }
          if (st.allPrizesClaimed !== undefined) {
            setAllPrizesClaimed(Boolean(st.allPrizesClaimed));
          }
          if (st.prizeName) {
            const nextIsGrand = Boolean(st.isGrand);
            setSelectedPrize({
              id: st.grandPrizeId,
              name: st.prizeName,
              isGrand: nextIsGrand,
              imagePath: st.prizeImagePath || null,
            });
            // Reload with authoritative isGrand mode for the newly selected location
            loadWheelData(newLoc, activeYearRef.current, nextIsGrand);
          }
        }
      }
    } catch (_) { }
  };

  return (
    <main className="min-h-screen bg-[radial-gradient(ellipse_at_top,_var(--tw-gradient-stops))] from-slate-900 via-indigo-950 to-black text-white flex flex-col items-center justify-between p-4 overflow-hidden relative">
      {/* Top Secondary Display Warning / Take-Over Banner */}
      {!isMaster && (
        <div className="fixed top-4 left-1/2 -translate-x-1/2 z-50 flex items-center gap-3 px-5 py-2.5 rounded-full bg-slate-900/95 border border-amber-500/50 text-amber-200 text-xs sm:text-sm font-semibold shadow-[0_4px_25px_rgba(245,158,11,0.25)] backdrop-blur-md animate-in fade-in slide-in-from-top-4">
          <span className="flex h-2.5 w-2.5 rounded-full bg-amber-400 animate-ping mr-1" />
          <span>Secondary Display (Master Stage Active on Another Window)</span>
          <button
            onClick={handleTakeOverMaster}
            className="ml-2 px-3 py-1 bg-gradient-to-r from-amber-500 to-orange-500 hover:from-amber-400 hover:to-orange-400 text-slate-950 font-bold rounded-full text-xs shadow transition-all cursor-pointer"
          >
            Take Over as Master
          </button>
        </div>
      )}

      {/* Top Right Options & Controls */}
      <StageControls
        isMuted={isMuted}
        toggleMute={toggleMute}
        showTopHeader={showTopHeader}
        setShowTopHeader={setShowTopHeader}
        showPrizeCard={showPrizeCard}
        setShowPrizeCard={setShowPrizeCard}
        isSpinning={isSpinning}
        onStopSpin={isMaster ? handleStopSpin : undefined}
        onRefresh={() => {
          loadSettingsAndWheel();
        }}
        activeLocation={activeLocation}
        onLocationChange={handleLocationChange}
        isViewer={false}
        allowManualSpin={allowManualSpin}
        onToggleManualSpin={setAllowManualSpin}
        onOpenPrizeSelector={() => setIsPrizeSelectorOpen(true)}
        currentPrizeName={selectedPrize.name}
        participantCount={segments.length}
        isGrandPrize={selectedPrize.isGrand}
      />

      {/* Stage Header Banner (Hidden by default) */}
      {showTopHeader && (
        <header className="w-full flex items-center justify-between px-8 py-3 border-b border-white/10 bg-black/40 backdrop-blur-md rounded-2xl shadow-lg z-20 transition-all duration-300">
          <div className="flex items-center gap-4">
            <div className="text-3xl font-black tracking-wider bg-gradient-to-r from-amber-400 to-orange-500 bg-clip-text text-transparent">
              AV-RAFFLE
            </div>
            <span className="text-xs uppercase px-3 py-1 rounded-full bg-blue-500/20 text-blue-300 border border-blue-500/30 font-bold tracking-wider">
              🎉 {activeEventName} ({activeYear})
            </span>
            <span className="text-xs uppercase px-3 py-1 rounded-full bg-amber-500/20 text-amber-300 border border-amber-500/30 font-semibold tracking-widest">
              {selectedPrize.isGrand ? '🌟 Grand Prize Mode' : '🎁 Regular Draw'}
            </span>
          </div>

          <div className="text-right pr-28">
            <div className="text-sm font-semibold text-slate-300">
              Draw: <span className="text-amber-400 font-bold">{selectedPrize.name}</span>
            </div>
            <div className="text-xs text-slate-400">
              Participants: <span className="text-white font-bold">{segments.length}</span>
            </div>
          </div>
        </header>
      )}

      {/* Main Stage Presentation Area */}
      <div className={`flex-1 flex items-center w-full my-auto z-10 transition-all duration-500 ${showPrizeCard ? 'justify-between px-8 lg:px-16' : 'justify-center'
        }`}>
        {/* Left/Center Wheel Container */}
        <div className={`flex flex-col items-center justify-center transition-all duration-500 -translate-y-4 ${showPrizeCard ? 'lg:-translate-x-6' : ''
          }`}>
          {loading ? (
            <div className="text-xl text-slate-400 animate-pulse font-semibold">
              Loading attendees into wheel...
            </div>
          ) : allPrizesClaimed ? (
            <div className="text-center p-8 lg:p-10 max-w-xl bg-slate-900/80 rounded-3xl border-2 border-amber-500/40 shadow-[0_0_50px_rgba(245,158,11,0.25)] backdrop-blur-xl animate-in zoom-in-95 duration-500">
              <div className="text-5xl lg:text-6xl mb-3">🏆🎉</div>
              <h2 className="text-3xl font-black text-amber-400 mb-2 tracking-wide">
                All Prizes Claimed!
              </h2>
              <p className="text-sm lg:text-base text-slate-300 font-medium leading-relaxed">
                Thank you for celebrating with us! All raffle prizes have been officially awarded.
              </p>
              
              {/* Event Feedback QR / Call to Action */}
              <div className="mt-6 p-4 rounded-2xl bg-amber-500/10 border border-amber-500/30 flex items-center justify-between gap-4 text-left">
                <div>
                  <div className="text-xs font-black uppercase text-amber-300 tracking-wider flex items-center gap-1.5">
                    <span>⭐</span> Tell Us How We Did!
                  </div>
                  <div className="text-xs text-slate-300 mt-1">
                    Scan or open <span className="text-amber-400 font-mono font-bold">/check</span> on your phone to rate food, drinks, games & the show!
                  </div>
                </div>
                <div className="text-2xl lg:text-3xl font-black text-amber-400 flex-shrink-0">
                  📱✨
                </div>
              </div>

              <div className="mt-4 inline-flex items-center gap-2 px-4 py-1.5 rounded-full bg-slate-800 text-slate-400 text-[11px] font-bold uppercase tracking-wider">
                ✨ Raffle Complete ✨
              </div>
            </div>
          ) : segments.length === 0 ? (
            <div className="text-center p-8 bg-slate-900/60 rounded-2xl border border-white/10">
              <h2 className="text-2xl font-bold mb-2">No Attendees in Active Wheel</h2>
              <p className="text-slate-400">Please check in attendees or activate them via the Admin panel.</p>
            </div>
          ) : (
            <div className="flex flex-col items-center relative">
              {/* Grand / Regular Mode Switch Transition Banner */}
              {modeAnnouncement && (
                <div className="absolute -top-14 z-30 flex flex-col items-center justify-center animate-in fade-in zoom-in-90 slide-in-from-top-4 duration-500 pointer-events-none">
                  <div className={`px-6 py-2.5 rounded-2xl shadow-[0_0_35px_rgba(245,158,11,0.5)] border-2 backdrop-blur-xl flex items-center gap-3 text-center ${
                    modeAnnouncement.type === 'GRAND'
                      ? 'bg-gradient-to-r from-amber-600/95 via-yellow-500/95 to-amber-600/95 border-amber-300 text-slate-950 font-black'
                      : 'bg-gradient-to-r from-blue-600/95 via-indigo-600/95 to-blue-600/95 border-blue-400 text-white font-black'
                  }`}>
                    <span className="text-2xl animate-bounce">
                      {modeAnnouncement.type === 'GRAND' ? '🌟' : '🎁'}
                    </span>
                    <div>
                      <div className="text-sm lg:text-base tracking-wider uppercase font-black">
                        {modeAnnouncement.title}
                      </div>
                      <div className={`text-xs font-semibold ${
                        modeAnnouncement.type === 'GRAND' ? 'text-amber-950' : 'text-blue-100'
                      }`}>
                        {modeAnnouncement.subtitle}
                      </div>
                    </div>
                    <span className="text-2xl animate-bounce">
                      {modeAnnouncement.type === 'GRAND' ? '🏆' : '✨'}
                    </span>
                  </div>
                </div>
              )}

              <RaffleWheel
                ref={wheelRef}
                segments={segments}
                onSpinStart={isMaster && allowManualSpin ? handleSpinStart : undefined}
                onSpinEnd={handleSpinEnd}
                onSpinStateChange={setIsSpinning}
                onPointingSegmentChange={setPointingAttendee}
                duration={duration}
                power={power}
                fontSize={fontSize}
                wheelSize={showPrizeCard ? Math.min(wheelSize, 780) : Math.min(wheelSize, 850)}
                isViewer={!isMaster || !allowManualSpin}
              />

              {/* Dynamic Live Attendee Spotlight Banner */}
              <div className="mt-3 min-w-[320px] max-w-[90vw] px-8 py-3 rounded-2xl bg-slate-900/90 border border-amber-500/40 shadow-[0_0_30px_rgba(245,158,11,0.25)] backdrop-blur-xl flex items-center justify-center text-center transition-all duration-100">
                <div className="text-2xl lg:text-3xl font-black text-amber-400 tracking-wide truncate max-w-full drop-shadow-[0_2px_10px_rgba(0,0,0,0.8)]">
                  {lockedSpotlightName || pointingAttendee?.name || '---'}
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Right Prize Spotlight Panel */}
        {showPrizeCard && !allPrizesClaimed && (
          <div className="hidden md:flex flex-col items-center justify-center w-80 lg:w-96 p-6 rounded-3xl bg-slate-900/80 border-2 border-amber-500/40 shadow-[0_0_40px_rgba(245,158,11,0.2)] backdrop-blur-xl animate-in fade-in slide-in-from-right-6 transition-all duration-300">
            <div className="px-4 py-1.5 rounded-full font-black text-xs uppercase tracking-widest bg-gradient-to-r from-amber-500 to-yellow-400 text-slate-950 shadow mb-2">
              {selectedPrize.isGrand ? '🌟 GRAND PRIZE DRAW 🌟' : '🎁 REGULAR DRAW PRIZE'}
            </div>

            {selectedPrize.isGrand && (
              <span className="text-[10px] font-black uppercase text-amber-300 bg-amber-500/20 border border-amber-500/30 px-2.5 py-0.5 rounded-full mb-3 text-center">
                ✨ All Attendees Eligible in Wheel!
              </span>
            )}

            {/* Prize Photo Preview */}
            <div className="w-full h-56 lg:h-64 rounded-2xl overflow-hidden bg-slate-950 border border-white/10 shadow-inner flex items-center justify-center mb-4 relative">
              {selectedPrize.imagePath ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={selectedPrize.imagePath}
                  alt={selectedPrize.name}
                  className="w-full h-full object-cover"
                />
              ) : (
                <div className="flex flex-col items-center justify-center text-slate-500 p-4 text-center">
                  <span className="text-6xl mb-2">{selectedPrize.isGrand ? '🏆' : '🎁'}</span>
                  <span className="text-xs uppercase font-bold tracking-wider text-slate-400">Featured Prize</span>
                </div>
              )}
            </div>

            {/* Prize Title & Subtitle */}
            <div className="text-center w-full">
              <h3 className="text-2xl lg:text-3xl font-extrabold text-white tracking-tight leading-tight">
                {selectedPrize.name}
              </h3>
              <p className="text-xs text-amber-400 font-semibold mt-2 uppercase tracking-widest">
                Current Item To Be Won
              </p>
            </div>
          </div>
        )}
      </div>

      {/* Winner Celebration Modal */}
      <WinnerModal
        isOpen={isModalOpen}
        winner={currentWinner}
        prizeName={selectedPrize.name}
        isGrandPrize={selectedPrize.isGrand}
        isViewer={!isMaster}
        onConfirm={handleConfirmWinner}
        onRespin={handleRespin}
      />

      {/* Backstage Live Prize Selector Modal */}
      <PrizeSelectorModal
        isOpen={isPrizeSelectorOpen}
        onClose={() => setIsPrizeSelectorOpen(false)}
        activeLocation={activeLocation}
        activeYear={activeYear}
        currentPrizeName={selectedPrize.name}
        onPrizeSelected={(p) => {
          setSelectedPrize({
            id: p.id,
            name: p.name,
            isGrand: p.isGrand,
            imagePath: p.imagePath || null,
          });
          setLockedSpotlightName(null);
          setCurrentWinner(null);
          setPointingAttendee(null);
          setIsModalOpen(false);
          loadWheelData(activeLocation, activeYear, p.isGrand);
        }}
      />
    </main>
  );
}
