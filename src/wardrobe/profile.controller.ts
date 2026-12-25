import {
  BadRequestException,
  Body,
  Controller,
  Get,
  HttpCode,
  Post,
  Render,
  Req,
  UseGuards,
} from '@nestjs/common';
import { FastifyRequest } from 'fastify';
import { I18n, I18nContext } from 'nestjs-i18n';
import { ConditionalAuthGuard } from '../auth/conditional-auth.guard';
import { Payload } from '../auth/dto/payload.dto';
import { CalendarService } from './calendar.service';
import { GarmentService } from './garment.service';
import { OutfitService } from './outfit.service';
import { ProfileBackupService } from './profile-backup.service';
import { validateBackupPayload } from './profile-backup.validation';

@UseGuards(ConditionalAuthGuard)
@Controller()
export class ProfileController {
  constructor(
    private readonly garmentService: GarmentService,
    private readonly outfitService: OutfitService,
    private readonly calendarService: CalendarService,
    private readonly profileBackupService: ProfileBackupService,
  ) {}

  private userId(req: FastifyRequest): number | undefined {
    return (req['user'] as Payload | undefined)?.userId;
  }

  @Get('profile')
  @Render('profile')
  async profile(@Req() req: FastifyRequest, @I18n() i18n: I18nContext) {
    const userId = this.userId(req);
    const [garments, outfits, calendarEntries] = await Promise.all([
      this.garmentService.findAll(userId),
      this.outfitService.findAll(userId),
      this.calendarService.findAll(userId),
    ]);

    return {
      pageTitle: 'Wardrobe Hub & Profile',
      ogTitle: 'Wardrobe Hub & Profile',
      ogDescription: i18n.t('lang.PROFILE_SUBTITLE'),
      profileData: {
        garments: garments.map((garment) => ({
          id: garment.id,
          name: garment.name ?? garment.category,
          category: garment.category,
          color: garment.color ?? null,
          photoUrl: garment.photo?.fileName
            ? `/file/nobg/${encodeURIComponent(garment.photo.fileName)}`
            : null,
          dateAquired: garment.dateAquired?.toISOString() ?? null,
        })),
        savedOutfits: outfits.map((outfit) => ({
          id: outfit.id,
          name: outfit.name ?? 'Untitled outfit',
          notes: outfit.notes ?? null,
          favorite: outfit.favorite,
          slots: (outfit.slots ?? []).map((slot) => ({
            category: slot.category,
            garmentId: slot.garmentId,
          })),
        })),
        calendarEntries: calendarEntries.map((entry) => ({
          id: entry.id,
          date: entry.date.toISOString(),
          outfitId: entry.outfit.id,
          notes: entry.notes ?? null,
        })),
      },
    };
  }

  @Post('profile/backup/import')
  @HttpCode(200)
  async importBackup(@Req() req: FastifyRequest, @Body() body: unknown) {
    if (
      typeof body !== 'object' ||
      body === null ||
      Array.isArray(body) ||
      !('payload' in body) ||
      !('mode' in body)
    ) {
      throw new BadRequestException('Invalid backup import request.');
    }
    const { payload, mode } = body as {
      payload: unknown;
      mode: unknown;
    };
    if (mode !== 'merge' && mode !== 'replace') {
      throw new BadRequestException('Choose merge or replace to restore data.');
    }
    if (!validateBackupPayload(payload)) {
      throw new BadRequestException(
        'This file is not a supported Closet Mate backup.',
      );
    }
    const result = await this.profileBackupService.restore(
      payload,
      mode,
      this.userId(req),
    );
    return {
      importedGarments: Object.keys(result.garmentIdMap).length,
      importedOutfits: Object.keys(result.outfitIdMap).length,
      ...result,
    };
  }
}
