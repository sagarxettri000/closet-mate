import { EntityManager } from '@mikro-orm/core';
import { BadRequestException, Injectable } from '@nestjs/common';
import { Garment } from '../dal/entity/garment.entity';
import { OutfitCalendar } from '../dal/entity/outfit-calendar.entity';
import { Outfit } from '../dal/entity/outfit.entity';
import { User } from '../dal/entity/user.entity';
import { GarmentColor } from './garment-color.enum';
import type { BackupPayload } from '../../types/preferences';

@Injectable()
export class ProfileBackupService {
  constructor(private readonly entityManager: EntityManager) {}

  async restore(
    payload: BackupPayload,
    mode: 'merge' | 'replace',
    userId?: number,
  ): Promise<{
    garmentIdMap: Record<string, number>;
    outfitIdMap: Record<string, number>;
  }> {
    return this.entityManager.transactional(async (em) => {
      const ownerFilter =
        userId != null ? { owner: { id: userId } } : { owner: null };
      const owner = userId != null ? em.getReference(User, userId) : undefined;

      if (mode === 'replace') {
        const [calendarEntries, outfits, garments] = await Promise.all([
          em.find(OutfitCalendar, ownerFilter),
          em.find(Outfit, ownerFilter),
          em.find(Garment, ownerFilter),
        ]);
        em.remove([...calendarEntries, ...outfits, ...garments]);
        await em.flush();
      }

      const garmentIdMap: Record<string, number> = {};
      const garmentsByBackupId = new Map<string, Garment>();
      const garments = payload.garments.map((item) => {
        const color =
          item.color == null
            ? undefined
            : Object.values(GarmentColor).find(
                (candidate) => candidate === item.color,
              );
        if (item.color != null && color == null) {
          throw new BadRequestException(
            `Unsupported garment color in backup: ${item.color}`,
          );
        }
        const garment = em.create(Garment, {
          name: item.name,
          category: item.category,
          color,
          dateAquired: item.dateAquired
            ? new Date(item.dateAquired)
            : undefined,
          owner,
        });
        garmentsByBackupId.set(String(item.id), garment);
        return garment;
      });
      em.persist(garments);
      await em.flush();
      for (const [backupId, garment] of garmentsByBackupId) {
        garmentIdMap[backupId] = garment.id;
      }

      const outfitIdMap: Record<string, number> = {};
      const outfitsByBackupId = new Map<string, Outfit>();
      const outfits = payload.savedOutfits.map((item) => {
        const slots = item.slots.map((slot) => {
          const garment =
            slot.garmentId == null
              ? undefined
              : garmentsByBackupId.get(String(slot.garmentId));
          if (slot.garmentId != null && !garment) {
            throw new BadRequestException(
              'An outfit references a garment that is missing from the backup.',
            );
          }
          return {
            category: slot.category,
            garmentId: garment?.id ?? null,
          };
        });
        const outfit = em.create(Outfit, {
          name: item.name,
          notes: item.notes ?? undefined,
          favorite: item.favorite,
          slots,
          owner,
        });
        for (const slot of item.slots) {
          if (slot.garmentId != null) {
            const garment = garmentsByBackupId.get(String(slot.garmentId));
            if (garment) outfit.garments.add(garment);
          }
        }
        outfitsByBackupId.set(String(item.id), outfit);
        return outfit;
      });
      em.persist(outfits);
      await em.flush();
      for (const [backupId, outfit] of outfitsByBackupId) {
        outfitIdMap[backupId] = outfit.id;
      }

      const entries = payload.calendarEntries.map((item) => {
        const outfit = outfitsByBackupId.get(String(item.outfitId));
        if (!outfit) {
          throw new BadRequestException(
            'A calendar entry references an outfit that is missing from the backup.',
          );
        }
        return em.create(OutfitCalendar, {
          date: new Date(item.date),
          outfit,
          notes: item.notes ?? undefined,
          owner,
        });
      });
      em.persist(entries);
      await em.flush();

      return { garmentIdMap, outfitIdMap };
    });
  }
}
