import { prisma } from '@/lib/db';

/**
 * Ensures globalThis.__raffleWheelSettings is hydrated from SystemSetting DB rows
 * on cold start so /api/wheel, /api/wheel/state, and /api/admin/stats always share
 * the exact same activeLocation, activeYear, and activeEventCode.
 */
export async function ensureWheelSettingsLoaded() {
  if (!globalThis.__raffleWheelSettings) {
    globalThis.__raffleWheelSettings = {
      duration: 8,
      power: 'high',
      fontSize: 13,
      wheelSize: 900,
      activeLocation: 'ALL',
      activeYear: 2026,
      activeEventCode: 'XMAS-2026',
      activeEventName: 'Christmas Party 2026',
      updatedAt: Date.now(),
    };
  }

  if (globalThis.__raffleWheelSettingsLoaded) return globalThis.__raffleWheelSettings;

  try {
    const dbSettings = await prisma.systemSetting.findMany();
    if (dbSettings && dbSettings.length > 0) {
      const map = new Map(dbSettings.map((s) => [s.key, s.value]));
      const current = globalThis.__raffleWheelSettings;

      if (map.has('duration')) current.duration = parseInt(map.get('duration')!, 10);
      if (map.has('power')) current.power = map.get('power')! as 'low' | 'medium' | 'high';
      if (map.has('fontSize')) current.fontSize = parseInt(map.get('fontSize')!, 10);
      if (map.has('wheelSize')) current.wheelSize = parseInt(map.get('wheelSize')!, 10);
      if (map.has('activeLocation')) current.activeLocation = map.get('activeLocation')! as 'ALL' | 'TAYUD' | 'MAKATI';
      if (map.has('activeYear')) current.activeYear = parseInt(map.get('activeYear')!, 10);
      if (map.has('activeEventCode')) current.activeEventCode = map.get('activeEventCode')!;
      if (map.has('activeEventName')) current.activeEventName = map.get('activeEventName')!;

      if (globalThis.__raffleStageState && current.activeLocation) {
        globalThis.__raffleStageState.location = current.activeLocation;
        globalThis.__raffleStageState.eventYear = current.activeYear;
        if (current.activeEventCode) globalThis.__raffleStageState.eventCode = current.activeEventCode;
      }
    }
    globalThis.__raffleWheelSettingsLoaded = true;
  } catch (err) {
    console.warn('Could not load wheel settings from database:', err);
  }

  return globalThis.__raffleWheelSettings;
}

export interface RaffleScopeParams {
  location?: string | null;
  eventYear?: number;
  eventCode?: string | null;
}

/**
 * Shared scope filter for Guest and Prize queries so /admin, /stage, and /raffle
 * always compute identical counts for a given location + event scope.
 */
export function buildScopeWhere({ location, eventYear, eventCode }: RaffleScopeParams): Record<string, unknown> {
  const where: Record<string, unknown> = {};

  if (eventCode) {
    where.OR = [
      { eventCode },
      { eventCode: null, ...(eventYear ? { eventYear } : {}) },
    ];
  } else if (eventYear) {
    where.eventYear = eventYear;
  }

  if (location && location !== 'ALL') {
    const locCondition = [{ location }, { location: 'ALL' }];
    if (where.OR) {
      where.AND = [{ OR: locCondition }];
    } else {
      where.OR = locCondition;
    }
  }

  return where;
}

/**
 * Regular Prize eligibility: must be in the wheel and not yet won any prize.
 */
export function buildRegularEligibleWhere(scopeWhere: Record<string, unknown>): Record<string, unknown> {
  return {
    ...scopeWhere,
    inWheel: true,
    isWinner: false,
  };
}

/**
 * Fetch all Grand Prize names in the current event (across all locations) so that
 * even for multi-quantity Grand Prizes (where Prize.wonByGuestId only stores the
 * most recent winner) or re-stocked Grand Prizes, every past Grand Prize winner
 * remains reliably excluded from subsequent Grand Prize draws (Issue #21).
 */
export async function getEventGrandPrizeNames({
  eventYear,
  eventCode,
}: Pick<RaffleScopeParams, 'eventYear' | 'eventCode'>): Promise<string[]> {
  const prizeWhere: Record<string, unknown> = {
    isGrandPrize: true,
  };
  if (eventCode) {
    prizeWhere.OR = [
      { eventCode },
      { eventCode: null, ...(eventYear ? { eventYear } : {}) },
    ];
  } else if (eventYear) {
    prizeWhere.eventYear = eventYear;
  }

  const grandPrizes = await prisma.prize.findMany({
    where: prizeWhere,
    select: { name: true },
  });

  return Array.from(new Set(grandPrizes.map((p) => p.name).filter(Boolean)));
}

function buildGrandWinnerCondition(grandPrizeNames: string[]): Record<string, unknown> {
  const conditions: Record<string, unknown>[] = [
    { grandPrizeWon: { is: { isGrandPrize: true } } },
  ];
  if (grandPrizeNames.length > 0) {
    conditions.push({
      isWinner: true,
      prizeWon: { in: grandPrizeNames },
    });
  }
  return conditions.length === 1 ? conditions[0] : { OR: conditions };
}

/**
 * Grand Prize eligibility (Issues #10, #20 & #21):
 * Every checked-in (registered) participant returns to the wheel, including past
 * regular prize winners. Excluded if they have already won ANY Grand Prize
 * (checked via both Prize.wonByGuestId relation and guest.prizeWon matching any
 * Grand Prize name in the event).
 */
export function buildGrandEligibleWhere(
  scopeWhere: Record<string, unknown>,
  grandPrizeNames: string[] = []
): Record<string, unknown> {
  return {
    ...scopeWhere,
    isRegistered: true,
    NOT: buildGrandWinnerCondition(grandPrizeNames),
  };
}

/**
 * Registered participants who have already won a Grand Prize in this scope.
 */
export function buildGrandWinnersWhere(
  scopeWhere: Record<string, unknown>,
  grandPrizeNames: string[] = []
): Record<string, unknown> {
  const existingAnd = Array.isArray(scopeWhere.AND) ? scopeWhere.AND : [];
  return {
    ...scopeWhere,
    isRegistered: true,
    AND: [...existingAnd, buildGrandWinnerCondition(grandPrizeNames)],
  };
}

