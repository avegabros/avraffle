'use client';

import React, { useEffect, useState, useRef, Suspense } from 'react';
import { useSearchParams } from 'next/navigation';
import { RaffleWheel, WheelSegment, RaffleWheelHandle } from '@/components/wheel/RaffleWheel';
import { WinnerModal } from '@/components/stage/WinnerModal';
import { soundManager } from '@/lib/sound';
import { Volume2, VolumeX, Maximize2 } from 'lucide-react';
import { APP_VERSION } from '@/lib/version';

export default function PublicRaffleViewPage() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-slate-950 text-white flex items-center justify-center font-bold">Loading Live Stream...</div>}>
      <RaffleViewContent />
    </Suspense>
  );
}

function RaffleViewContent() {
  const searchParams = useSearchParams();
  const lockedLocation = searchParams.get('location');

  const wheelRef = useRef<RaffleWheelHandle | null>(null);
  const [segments, setSegments] = useState<WheelSegment[]>([]);
  const segmentsRef = useRef<WheelSegment[]>([]);
  segmentsRef.current = segments;
  const [loading, setLoading] = useState(true);
  const [currentWinner, setCurrentWinner] = useState<WheelSegment | null>(null);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [isSpinning, setIsSpinning] = useState(false);
  const isSpinningRef = useRef(false);
  useEffect(() => {
    isSpinningRef.current = isSpinning;
  }, [isSpinning]);
  const ignoreNullWinnerUntilRef = useRef(0);
  const [isMuted, setIsMuted] = useState(true); // Default muted on phones
  const [pointingAttendee, setPointingAttendee] = useState<WheelSegment | null>(null);
  const [lockedSpotlightName, setLockedSpotlightName] = useState<string | null>(null);
  const [isStageActive, setIsStageActive] = useState(false);

  const [allPrizesClaimed, setAllPrizesClaimed] = useState(false);
  const [modeAnnouncement, setModeAnnouncement] = useState<{
    type: 'GRAND' | 'REGULAR';
    count: number;
    title: string;
    subtitle: string;
  } | null>(null);
  const prevIsGrandRef = useRef<boolean | null>(null);

  // Settings synced from server
  const [duration, setDuration] = useState(8);
  const [power, setPower] = useState<'low' | 'medium' | 'high'>('high');
  const [fontSize, setFontSize] = useState(13);
  const [wheelSize, setWheelSize] = useState(700);

  const [selectedPrize, setSelectedPrize] = useState<{ id?: number; name: string; isGrand: boolean; imagePath?: string | null }>({
    name: 'Loading Live Prize...',
    isGrand: false,
    imagePath: null,
  });
  const selectedPrizeRef = useRef(selectedPrize);
  selectedPrizeRef.current = selectedPrize;

  const [activeLocation, setActiveLocation] = useState<string>(lockedLocation || 'ALL');
  const activeLocationRef = useRef<string>(lockedLocation || 'ALL');
  const [activeYear, setActiveYear] = useState<number>(2026);
  const activeYearRef = useRef<number>(2026);
  const wheelFetchSeqRef = useRef<number>(0);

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
      if (reqSeq !== wheelFetchSeqRef.current) return;
      if (Array.isArray(data.segments)) {
        setSegments(data.segments);
        // Defensive guard (Issue #14): never keep a removed attendee displayed under the wheel
        setPointingAttendee((prev) =>
          prev && data.segments.some((s: WheelSegment) => s.id === prev.id) ? prev : null
        );

        // Detect mode change transition (e.g. Regular to Grand Prize or vice versa)
        if (prevIsGrandRef.current !== null && prevIsGrandRef.current !== grandFlag) {
          if (grandFlag) {
            setModeAnnouncement({
              type: 'GRAND',
              count: data.segments.length,
              title: '🌟 GRAND PRIZE MODE 🌟',
              subtitle: `All ${data.segments.length} participants return to wheel!`,
            });
          } else {
            setModeAnnouncement({
              type: 'REGULAR',
              count: data.segments.length,
              title: '🎁 REGULAR DRAW MODE',
              subtitle: `${data.segments.length} eligible participants in wheel.`,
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
      if (data.regularPrizes?.length > 0 || data.grandPrizes?.length > 0) {
        const firstPrize = data.regularPrizes?.[0] || data.grandPrizes?.[0];
        const prev = selectedPrizeRef.current;
        if (!prev.id && (prev.name === 'Loading Live Prize...' || prev.name === 'General Raffle Prize')) {
          setSelectedPrize({
            id: firstPrize.id,
            name: firstPrize.name,
            isGrand: firstPrize.isGrandPrize,
            imagePath: firstPrize.imagePath || null,
          });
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

    // 1. Initial settings fetch
    fetch('/api/settings', { cache: 'no-store' })
      .then((res) => res.json())
      .then((data) => {
        if (!isMounted) return;
        const loc = lockedLocation || data.activeLocation || 'ALL';
        const yr = data.activeYear || 2026;
        activeLocationRef.current = loc;
        activeYearRef.current = yr;
        if (data.duration) setDuration(data.duration);
        if (data.power) setPower(data.power);
        if (data.fontSize) setFontSize(data.fontSize);
        setActiveLocation(loc);
        setActiveYear(yr);
        loadWheelData(loc, yr);
      })
      .catch(() => {
        if (isMounted) loadWheelData(activeLocationRef.current, activeYearRef.current);
      });

    // 2. Poll stage state (1200ms lightweight poll)
    let lastSeenTrigger = -1;
    let lastSeenSettingsUpdate = 0;
    let lastSeenReloadGuests = 0;

    const interval = setInterval(async () => {
      try {
        const stateRes = await fetch('/api/wheel/state', { cache: 'no-store' });

        if (!isMounted) return;

        if (stateRes.ok) {
          const data = await stateRes.json();
          const state = data.state;
          const cfg = data.settings;

          // Sync settings FIRST so activeLocationRef / activeYearRef are updated before reloadGuestsCount runs
          let locationOrYearChanged = false;
          if (cfg && cfg.updatedAt && cfg.updatedAt > lastSeenSettingsUpdate) {
            lastSeenSettingsUpdate = cfg.updatedAt;
            if (cfg.duration) setDuration(cfg.duration);
            if (cfg.power) setPower(cfg.power);
            if (cfg.fontSize) setFontSize(cfg.fontSize);

            if (
              !lockedLocation &&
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

          let reloadedFromState = false;
          if (state) {
            // Check if stage is actively opened on the master projector
            setIsStageActive(Boolean(state.stageActive));

            // Initialize lastSeenTrigger on first poll so we don't fire stale spins
            if (lastSeenTrigger === -1) {
              lastSeenTrigger = state.spinTriggerCount ?? 0;
            }

            // Reload segments if winner claimed, location changed, guests updated, or grand prize toggled
            if (state.reloadGuestsCount && state.reloadGuestsCount > lastSeenReloadGuests) {
              lastSeenReloadGuests = state.reloadGuestsCount;
              reloadedFromState = true;
              if (!state.winner && !isSpinningRef.current) {
                setLockedSpotlightName(null);
                setCurrentWinner(null);
                setPointingAttendee(null);
              }
              loadWheelData(activeLocationRef.current, activeYearRef.current, state.isGrand);
            } else if (locationOrYearChanged) {
              loadWheelData(activeLocationRef.current, activeYearRef.current, state.isGrand);
              reloadedFromState = true;
            }

            // Sync allPrizesClaimed
            if (state.allPrizesClaimed !== undefined) {
              setAllPrizesClaimed(Boolean(state.allPrizesClaimed));
            } else if (state.prizeName === 'All Prizes Claimed!') {
              setAllPrizesClaimed(true);
            }

            // Sync current prize (clean comparison outside updater so React 19 never drops side-effects)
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

            // Sync live spin trigger whenever remote spins and trigger count increments
            if (state.status === 'SPINNING' && state.spinTriggerCount > lastSeenTrigger) {
              lastSeenTrigger = state.spinTriggerCount;
              setIsModalOpen(false);
              setCurrentWinner(null);
              setLockedSpotlightName(null);
              setPointingAttendee(null);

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

            // Sync winner modal (only if viewer is not actively spinning)
            if (state.winner === null) {
              if (!isSpinningRef.current && Date.now() > ignoreNullWinnerUntilRef.current) {
                setIsModalOpen(false);
                setCurrentWinner(null);
                setLockedSpotlightName(null);
                setPointingAttendee(null);
              }
            } else if (state.winner && !isSpinningRef.current) {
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

          if (locationOrYearChanged && !reloadedFromState) {
            loadWheelData(activeLocationRef.current, activeYearRef.current);
          }
        }
      } catch (_) { }
    }, 1200);

    return () => {
      isMounted = false;
      clearInterval(interval);
    };
  }, [lockedLocation]);

  const toggleFullscreen = () => {
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen();
    } else {
      document.exitFullscreen();
    }
  };

  const toggleMute = () => {
    const muted = soundManager.toggleMute();
    setIsMuted(muted);
  };

  return (
    <main className="min-h-screen bg-[radial-gradient(ellipse_at_top,_var(--tw-gradient-stops))] from-slate-900 via-indigo-950 to-black text-white flex flex-col items-center justify-between p-3 sm:p-4 overflow-hidden relative">
      {/* Top Header Floating Status */}
      <header className="w-full flex items-center justify-between px-4 py-2.5 bg-black/50 border border-white/10 backdrop-blur-xl rounded-2xl shadow-lg z-20">
        <div className="flex items-center gap-2 sm:gap-3">
          <span className="text-xl">🎡</span>
          <div className="flex flex-col">
            <div className="flex items-center gap-2">
              <span className="text-xs sm:text-sm font-black tracking-wide text-amber-400">
                LIVE RAFFLE STAGE
              </span>
              <span className={`text-[9px] px-1.5 py-0.5 rounded font-bold uppercase tracking-wider ${
                isStageActive
                  ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 animate-pulse'
                  : 'bg-slate-800 text-slate-400 border border-slate-700'
              }`}>
                {isStageActive ? '● Stage Active' : '○ Standby'}
              </span>
            </div>
            <span className="text-[10px] text-slate-400 font-mono">
              Venue: {activeLocation === 'ALL' ? 'Unified (All)' : activeLocation}
            </span>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {/* Audio toggle button */}
          <button
            onClick={toggleMute}
            className="p-2 bg-slate-800 hover:bg-slate-700 rounded-xl border border-white/10 transition text-xs flex items-center gap-1.5"
            title="Audio"
          >
            {isMuted ? <VolumeX className="w-4 h-4 text-red-400" /> : <Volume2 className="w-4 h-4 text-emerald-400" />}
          </button>

          {/* Fullscreen */}
          <button
            onClick={toggleFullscreen}
            className="p-2 bg-slate-800 hover:bg-slate-700 rounded-xl border border-white/10 transition"
            title="Fullscreen"
          >
            <Maximize2 className="w-4 h-4 text-amber-400" />
          </button>
        </div>
      </header>

      {/* Center Wheel Presentation */}
      <div className="flex-1 flex flex-col items-center justify-center w-full my-auto z-10 px-2 sm:px-4">
        {loading ? (
          <div className="text-lg text-slate-400 animate-pulse font-semibold">
            Loading attendees into wheel...
          </div>
        ) : allPrizesClaimed ? (
          <div className="text-center p-8 max-w-md bg-slate-900/80 rounded-3xl border border-amber-500/40 shadow-2xl backdrop-blur-xl animate-in zoom-in-95 duration-500">
            <div className="text-5xl mb-3">🏆🎉</div>
            <h2 className="text-2xl font-black text-amber-400 mb-2 tracking-wide">
              All Prizes Claimed!
            </h2>
            <p className="text-xs sm:text-sm text-slate-300 font-medium leading-relaxed">
              Thank you for celebrating with us! All raffle prizes have been officially awarded.
            </p>
            <div className="mt-5 inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-amber-500/20 border border-amber-500/40 text-amber-300 text-[11px] font-bold uppercase tracking-wider">
              ✨ Raffle Complete ✨
            </div>
          </div>
        ) : segments.length === 0 ? (
          <div className="text-center p-6 bg-slate-900/60 rounded-2xl border border-white/10">
            <h2 className="text-xl font-bold mb-1">No Active Attendees</h2>
            <p className="text-xs text-slate-400">Check-in at the registration desk to enter the wheel.</p>
          </div>
        ) : (
          <div className="flex flex-col items-center max-w-full relative">
            {/* Grand / Regular Mode Switch Transition Banner */}
            {modeAnnouncement && (
              <div className="absolute -top-12 z-30 flex flex-col items-center justify-center animate-in fade-in zoom-in-90 slide-in-from-top-3 duration-500 pointer-events-none">
                <div className={`px-5 py-2 rounded-2xl shadow-2xl border-2 backdrop-blur-xl flex items-center gap-2.5 text-center ${
                  modeAnnouncement.type === 'GRAND'
                    ? 'bg-gradient-to-r from-amber-600/95 via-yellow-500/95 to-amber-600/95 border-amber-300 text-slate-950 font-black'
                    : 'bg-gradient-to-r from-blue-600/95 via-indigo-600/95 to-blue-600/95 border-blue-400 text-white font-black'
                }`}>
                  <span className="text-xl animate-bounce">
                    {modeAnnouncement.type === 'GRAND' ? '🌟' : '🎁'}
                  </span>
                  <div>
                    <div className="text-xs sm:text-sm tracking-wider uppercase font-black">
                      {modeAnnouncement.title}
                    </div>
                    <div className={`text-[11px] font-semibold ${
                      modeAnnouncement.type === 'GRAND' ? 'text-amber-950' : 'text-blue-100'
                    }`}>
                      {modeAnnouncement.subtitle}
                    </div>
                  </div>
                  <span className="text-xl animate-bounce">
                    {modeAnnouncement.type === 'GRAND' ? '🏆' : '✨'}
                  </span>
                </div>
              </div>
            )}

            <RaffleWheel
              ref={wheelRef}
              segments={segments}
              onSpinEnd={(winner) => {
                ignoreNullWinnerUntilRef.current = Date.now() + 2500;
                setCurrentWinner(winner);
                setLockedSpotlightName(winner.name);
                setPointingAttendee(winner);
                setIsModalOpen(true);
              }}
              onSpinStateChange={setIsSpinning}
              onPointingSegmentChange={setPointingAttendee}
              duration={duration}
              power={power}
              fontSize={fontSize}
              wheelSize={Math.min(wheelSize, 720)}
              isViewer={true}
            />

            {/* Live Name Spotlight Banner */}
            <div className="mt-3 min-w-[280px] max-w-[90vw] px-6 py-2.5 rounded-2xl bg-slate-900/90 border border-amber-500/40 shadow-xl backdrop-blur-xl flex items-center justify-center text-center">
              <div className="text-xl sm:text-2xl font-black text-amber-400 tracking-wide truncate max-w-full">
                {lockedSpotlightName || pointingAttendee?.name || '---'}
              </div>
            </div>
          </div>
        )}

        {/* Current Prize Bar Below Wheel */}
        {!allPrizesClaimed && (
          <div className="mt-4 px-4 py-2 bg-slate-900/80 border border-white/10 rounded-xl text-center max-w-md w-full">
            <div className="text-[10px] uppercase font-bold text-slate-400 tracking-widest">Current Prize Draw</div>
            <div className="text-base sm:text-lg font-black text-amber-300 truncate">
              {selectedPrize.name}
            </div>
          </div>
        )}
      </div>

      {/* Bottom Footer Info */}
      <footer className="w-full text-center text-[11px] text-slate-500 py-2">
        AV-Raffle {APP_VERSION.tag} • Live Attendee Stream
      </footer>

      {/* Winner Celebration Modal */}
      <WinnerModal
        isOpen={isModalOpen}
        winner={currentWinner}
        prizeName={selectedPrize.name}
        isGrandPrize={selectedPrize.isGrand}
        isViewer={true}
        onConfirm={() => setIsModalOpen(false)}
        onRespin={() => setIsModalOpen(false)}
      />
    </main>
  );
}

