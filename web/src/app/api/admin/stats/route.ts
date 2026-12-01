import { NextResponse } from 'next/server';
import { prisma } from '@/lib/db';
import {
  ensureWheelSettingsLoaded,
  buildScopeWhere,
  buildRegularEligibleWhere,
  buildGrandEligibleWhere,
  buildGrandWinnersWhere,
  getEventGrandPrizeNames,
} from '@/lib/wheel-scope';

export async function GET(req: Request) {
  try {
    const settings = await ensureWheelSettingsLoaded();
    const { searchParams } = new URL(req.url);
    const location = searchParams.get('location') || settings.activeLocation || undefined;
    const yearStr = searchParams.get('year') || undefined;
    const eventYear = yearStr ? parseInt(yearStr, 10) : settings.activeYear || 2026;
    const eventCode = searchParams.get('eventCode') || settings.activeEventCode;

    const guestWhere = buildScopeWhere({ location, eventYear, eventCode });
    const prizeWhere = buildScopeWhere({ location, eventYear, eventCode });
    const grandPrizeNames = await getEventGrandPrizeNames({ eventYear, eventCode });

    const regularEligibleWhere = buildRegularEligibleWhere(guestWhere);
    const grandEligibleWhere = buildGrandEligibleWhere(guestWhere, grandPrizeNames);
    const grandWinnersWhere = buildGrandWinnersWhere(guestWhere, grandPrizeNames);

    const [
      totalGuests,
      checkedInGuests,
      regularEligibleCount,
      grandEligibleCount,
      grandWinnersCount,
      totalPrizes,
      grandPrizes,
      wonPrizes,
      adminCount,
    ] = await Promise.all([
      prisma.guest.count({ where: guestWhere }),
      prisma.guest.count({ where: { ...guestWhere, isRegistered: true } }),
      prisma.guest.count({ where: regularEligibleWhere }),
      prisma.guest.count({ where: grandEligibleWhere }),
      prisma.guest.count({ where: grandWinnersWhere }),
      prisma.prize.count({ where: prizeWhere }),
      prisma.prize.count({ where: { ...prizeWhere, isGrandPrize: true } }),
      prisma.prize.count({ where: { ...prizeWhere, isWon: true } }),
      prisma.user.count(),
    ]);

    return NextResponse.json(
      {
        stats: {
          totalGuests,
          checkedInGuests,
          activeWheelCount: regularEligibleCount,
          regularEligibleCount,
          grandEligibleCount,
          grandWinnersCount,
          totalPrizes,
          grandPrizes,
          wonPrizes,
          adminCount,
        },
      },
      { headers: { 'Cache-Control': 'no-store, max-age=0' } }
    );
  } catch (error) {
    console.error(error);
    return NextResponse.json({ error: 'Failed to fetch admin stats' }, { status: 500 });
  }
}
