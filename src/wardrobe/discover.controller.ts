import {
  Controller,
  Get,
  Render,
  Req,
  UseGuards,
} from '@nestjs/common';
import { FastifyRequest } from 'fastify';
import { I18n, I18nContext } from 'nestjs-i18n';
import { ConditionalAuthGuard } from '../auth/conditional-auth.guard';
import { Payload } from '../auth/dto/payload.dto';
import { GarmentService } from './garment.service';

@UseGuards(ConditionalAuthGuard)
@Controller('discover')
export class DiscoverController {
  constructor(private readonly garmentService: GarmentService) {}

  private userId(req: FastifyRequest): number | undefined {
    return (req['user'] as Payload | undefined)?.userId;
  }

  @Get()
  @Render('discover')
  async index(
    @Req() req: FastifyRequest,
    @I18n() i18n: I18nContext,
  ) {
    const userId = this.userId(req);
    const garments = await this.garmentService.findAll(userId);

    return {
      pageTitle: i18n.t('lang.DISCOVER_TITLE'),
      ogTitle: i18n.t('lang.DISCOVER_TITLE'),
      discoverData: {
        garments: garments.map((garment) => ({
          id: garment.id,
          name: garment.name ?? garment.category,
          category: garment.category,
          color: garment.color ?? null,
          imageUrl: garment.photo?.fileName
            ? `/file/nobg/${encodeURIComponent(garment.photo.fileName)}`
            : null,
        })),
      },
    };
  }
}
