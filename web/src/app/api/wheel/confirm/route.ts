import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/db';
import { getNextAvailablePrize } from '@/app/api/wheel/state/route';

export async function POST(req: NextRequest) {
  try {
    const { guestId, prizeName, grandPrizeId, prizeId } = await req.json();

    if (!guestId) {
      return NextResponse.json({ error: 'guestId is required' }, { status: 400 });
    }

    const now = new Date();

    // 1. Mark guest as winner
    const updatedGuest = await prisma.guest.update({
      where: { id: guestId },
      data: {
        inWheel: false,
        isWinner: true,
        prizeWon: prizeName || 'Regular Prize',
        winOn: now,
      },
    });

    const activeLoc = globalThis.__raffleWheelSettings?.activeLocation || updatedGuest.location || 'TAYUD';
    const activeYr = globalThis.__raffleWheelSettings?.activeYear || updatedGuest.eventYear || 2026;
    const activeEventCode = globalThis.__raffleWheelSettings?.activeEventCode || updatedGuest.eventCode;

    // 2. Decrement prize quantity or mark as won
    const lookupPrizeId = prizeId || grandPrizeId;
    let matchedPrize = lookupPrizeId
      ? await prisma.prize.findUnique({ where: { id: Number(lookupPrizeId) } })
      : null;

    // Fallback to lookup by prizeName if ID wasn't provided or already depleted
    if ((!matchedPrize || matchedPrize.isWon || matchedPrize.quantity <= 0) && prizeName) {
      const prizeWhere: any = {
        name: prizeName,
        isWon: false,
        quantity: { gt: 0 },
        ...(activeLoc && activeLoc !== 'ALL' ? { OR: [{ location: activeLoc }, { location: 'ALL' }] } : {}),
      };
      if (activeEventCode) {
        prizeWhere.AND = [
          {
            OR: [
              { eventCode: activeEventCode },
              { eventCode: null, eventYear: activeYr },
            ],
          },
        ];
      } else {
        prizeWhere.eventYear = activeYr;
      }

      matchedPrize = await prisma.prize.findFirst({
        where: prizeWhere,
      });
    }

    if (matchedPrize) {
      const prizeUpdateData: any = {
        wonOn: now,
      };

      // Only link wonByGuestId for Grand Prizes (never for Regular Prizes,
      // otherwise regular prize winners get wrongly excluded from Grand Prize draws!)
      if (matchedPrize.isGrandPrize) {
        const existingLinked = await prisma.prize.findUnique({
          where: { wonByGuestId: guestId },
          select: { id: true },
        });
        if (!existingLinked || existingLinked.id === matchedPrize.id) {
          prizeUpdateData.wonByGuestId = guestId;
        }
      }

      if (matchedPrize.quantity > 1) {
        prizeUpdateData.quantity = matchedPrize.quantity - 1;
      } else {
        prizeUpdateData.quantity = 0;
        prizeUpdateData.isWon = true;
      }

      await prisma.prize.update({
        where: { id: matchedPrize.id },
        data: prizeUpdateData,
      });
    }

    // 3. Auto-queue next available prize if current prize ran out & trigger stage guest reload
    if (globalThis.__raffleStageState) {
      globalThis.__raffleStageState.winner = null;
      globalThis.__raffleStageState.status = 'IDLE';
      globalThis.__raffleStageState.reloadGuestsCount = (globalThis.__raffleStageState.reloadGuestsCount || 0) + 1;
      
      // Check if current prize still has remaining quantity
      const remWhere: any = {
        name: globalThis.__raffleStageState.prizeName,
        isWon: false,
        quantity: { gt: 0 },
        ...(activeLoc && activeLoc !== 'ALL' ? { OR: [{ location: activeLoc }, { location: 'ALL' }] } : {}),
      };
      if (activeEventCode) {
        remWhere.AND = [
          {
            OR: [
              { eventCode: activeEventCode },
              { eventCode: null, eventYear: activeYr },
            ],
          },
        ];
      } else {
        remWhere.eventYear = activeYr;
      }

      const remainingPrize = await prisma.prize.findFirst({
        where: remWhere,
      });

      if (!remainingPrize) {
        // Auto advance to next prize by priority
        const nextPrize = await getNextAvailablePrize(activeLoc, activeYr, activeEventCode || undefined);
        globalThis.__raffleStageState.prizeName = nextPrize.prizeName;
        globalThis.__raffleStageState.prizeImagePath = nextPrize.prizeImagePath;
        globalThis.__raffleStageState.isGrand = nextPrize.isGrand;
        globalThis.__raffleStageState.grandPrizeId = nextPrize.grandPrizeId;
        globalThis.__raffleStageState.allPrizesClaimed = nextPrize.allPrizesClaimed;
      }
      globalThis.__raffleStageState.timestamp = Date.now();
    }

    return NextResponse.json({
      success: true,
      guest: updatedGuest,
      nextPrize: globalThis.__raffleStageState?.prizeName,
      stageState: globalThis.__raffleStageState || null,
    });
  } catch (error) {
    console.error('Failed to confirm winner:', error);
    return NextResponse.json({ error: 'Failed to record winner' }, { status: 500 });
  }
}
