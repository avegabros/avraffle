import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/db';
import {
  ensureWheelSettingsLoaded,
  buildScopeWhere,
  buildRegularEligibleWhere,
  buildGrandEligibleWhere,
  getEventGrandPrizeNames,
} from '@/lib/wheel-scope';

export async function GET(req: NextRequest) {
  try {
    const settings = await ensureWheelSettingsLoaded();
    const { searchParams } = new URL(req.url);
    const systemYear = settings.activeYear || 2026;
    const systemEventCode = settings.activeEventCode;

    const queryLocation = searchParams.get('location');
    const location = (queryLocation && queryLocation !== 'ALL') ? queryLocation : undefined;

    const yearStr = searchParams.get('year');
    const eventYear = yearStr ? parseInt(yearStr, 10) : systemYear;
    const eventCode = searchParams.get('eventCode') || systemEventCode;
    const isGrandParam = searchParams.get('isGrand');

    // Determine if the current active draw prize is a Grand Prize
    // Either explicitly passed in query ?isGrand=true or inferred from global stage state
    const isGrandDraw = isGrandParam !== null
      ? isGrandParam === 'true'
      : Boolean(globalThis.__raffleStageState?.isGrand);

    const scopeWhere = buildScopeWhere({ location, eventYear, eventCode });
    const grandPrizeNames = isGrandDraw
      ? await getEventGrandPrizeNames({ eventYear, eventCode })
      : [];
    const guestWhere = isGrandDraw
      ? buildGrandEligibleWhere(scopeWhere, grandPrizeNames)
      : buildRegularEligibleWhere(scopeWhere);

    const prizeWhere: Record<string, unknown> = {
      ...buildScopeWhere({ location, eventYear, eventCode }),
      isWon: false,
      quantity: { gt: 0 },
    };

    const guests = await prisma.guest.findMany({
      where: guestWhere,
      orderBy: { id: 'asc' },
      select: {
        id: true,
        employeeId: true,
        firstName: true,
        lastName: true,
        department: true,
        thumbPath: true,
        imagePath: true,
      },
    });

    const segments = guests.map((g) => ({
      id: g.id,
      employeeId: g.employeeId,
      name: `${g.firstName} ${g.lastName}`,
      department: g.department,
      imagePath: g.imagePath || g.thumbPath,
      thumbPath: g.thumbPath || g.imagePath,
    }));

    const availableGrandPrizes = await prisma.prize.findMany({
      where: {
        ...prizeWhere,
        isGrandPrize: true,
      },
      orderBy: [
        { priority: 'desc' },
        { id: 'asc' },
      ],
    });

    const availableRegularPrizes = await prisma.prize.findMany({
      where: {
        ...prizeWhere,
        isGrandPrize: false,
      },
      orderBy: [
        { priority: 'desc' },
        { id: 'asc' },
      ],
    });

    const totalPrizesCount = availableGrandPrizes.length + availableRegularPrizes.length;

    return NextResponse.json(
      {
        segments,
        grandPrizes: availableGrandPrizes,
        regularPrizes: availableRegularPrizes,
        isGrandDraw,
        allPrizesClaimed: totalPrizesCount === 0,
      },
      { headers: { 'Cache-Control': 'no-store, max-age=0' } }
    );
  } catch (error) {
    console.error('Failed to fetch wheel guests:', error);
    return NextResponse.json({ error: 'Failed to load wheel data' }, { status: 500 });
  }
}
