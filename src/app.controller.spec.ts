import { Test, TestingModule } from '@nestjs/testing';
import { AppController } from './app.controller';
import { AppService } from './app.service';
import { ConfigService } from '@nestjs/config';
import { FastifyReply, FastifyRequest } from 'fastify';

describe('AppController', () => {
  let appController: AppController;

  beforeEach(async () => {
    const app: TestingModule = await Test.createTestingModule({
      controllers: [AppController],
      providers: [AppService, ConfigService],
    }).compile();

    appController = app.get<AppController>(AppController);
  });

  describe('index', () => {
    it('redirects the removed landing page to the closet', () => {
      const reply = { redirect: jest.fn() } as unknown as FastifyReply;
      appController.index(reply);
      expect(reply.redirect).toHaveBeenCalledWith('/wardrobe', 302);
    });
  });

  describe('sitemap', () => {
    it('lists the closet instead of the removed landing page', () => {
      const req = {
        headers: {},
        protocol: 'https',
        host: 'closet.example',
      } as FastifyRequest;
      const replyMock = { header: jest.fn(), send: jest.fn() };
      appController.sitemap(req, replyMock as unknown as FastifyReply);
      expect(replyMock.send.mock.calls[0][0]).toContain(
        '<loc>https://closet.example/wardrobe</loc>',
      );
    });
  });
});
