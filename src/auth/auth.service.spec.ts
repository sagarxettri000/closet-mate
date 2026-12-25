import { EntityManager } from '@mikro-orm/core';
import { getRepositoryToken } from '@mikro-orm/nestjs';
import { BadRequestException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtModule } from '@nestjs/jwt';
import { Test, TestingModule } from '@nestjs/testing';
import * as bcrypt from 'bcryptjs';
import { PasswordReset } from '../dal/entity/passwordReset.entity';
import { User } from '../dal/entity/user.entity';
import { EmailService } from '../email/email.service';
import { AuthService } from './auth.service';
import { ResetPasswordDto } from './dto/resetPassword.dto';

describe('AuthService', () => {
  let service: AuthService;
  let userRepository: { findOne: jest.Mock; findOneOrFail: jest.Mock };
  let passwordResetRepository: {
    create: jest.Mock;
    findOne: jest.Mock;
    find: jest.Mock;
    persistAndFlush: jest.Mock;
  };
  let emailService: { sendEmailFromPrimaryAddress: jest.Mock };
  let em: {
    query: jest.Mock;
    flush: jest.Mock;
    persistAndFlush: jest.Mock;
    removeAndFlush: jest.Mock;
  };

  const email = 'owner@example.com';

  const buildUser = (reset: Partial<PasswordReset> | undefined) =>
    ({
      email,
      password: 'old-hash',
      passwordReset: {
        load: jest.fn().mockResolvedValue(reset),
      },
    }) as unknown as User & { passwordReset: any };

  const resetDto = (
    resetCode: string,
    password = 'NewPassword123!',
  ): ResetPasswordDto =>
    Object.assign(new ResetPasswordDto(), {
      email,
      resetCode,
      password,
      confirmPassword: password,
    });

  const sentMail = () =>
    emailService.sendEmailFromPrimaryAddress.mock.calls[0][0];
  const pinFromMail = (mail: { text: string }) =>
    mail.text.match(/(\d{6})$/)?.[1];

  beforeEach(async () => {
    userRepository = {
      findOne: jest.fn(),
      findOneOrFail: jest.fn(),
    };
    passwordResetRepository = {
      create: jest.fn((v: unknown) => v),
      findOne: jest.fn(),
      find: jest.fn(),
      persistAndFlush: jest.fn(),
    };
    emailService = {
      sendEmailFromPrimaryAddress: jest.fn().mockResolvedValue(undefined),
    };
    em = {
      query: jest.fn(),
      flush: jest.fn().mockResolvedValue(undefined),
      persistAndFlush: jest.fn().mockResolvedValue(undefined),
      removeAndFlush: jest.fn().mockResolvedValue(undefined),
    };

    const module: TestingModule = await Test.createTestingModule({
      imports: [
        JwtModule.register({
          secret: 'dummyaccesstoken',
        }),
      ],
      providers: [
        AuthService,
        ConfigService,
        {
          provide: EmailService,
          useValue: emailService,
        },
        {
          provide: getRepositoryToken(User),
          useValue: userRepository,
        },
        {
          provide: getRepositoryToken(PasswordReset),
          useValue: passwordResetRepository,
        },
        {
          provide: EntityManager,
          useValue: em,
        },
      ],
    }).compile();

    service = module.get<AuthService>(AuthService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  describe('resetPassword', () => {
    const resetError = async (dto: ResetPasswordDto) =>
      service.resetPassword(dto).catch((e: unknown) => e);

    it('rejects an expired PIN and keeps the old password', async () => {
      const user = buildUser({
        pin: '123456',
        expiresAt: new Date(Date.now() - 60_000),
      });
      userRepository.findOne.mockResolvedValue(user);

      await expect(
        service.resetPassword(resetDto('123456')),
      ).rejects.toBeInstanceOf(BadRequestException);
      expect(user.password).toBe('old-hash');
      expect(em.removeAndFlush).not.toHaveBeenCalled();
    });

    it('rejects a wrong PIN and keeps the old password', async () => {
      const user = buildUser({
        pin: '123456',
        expiresAt: new Date(Date.now() + 60_000),
      });
      userRepository.findOne.mockResolvedValue(user);

      const error = await resetError(resetDto('654321'));
      expect(error).toBeInstanceOf(BadRequestException);
      expect((error as BadRequestException).message).toBe(
        'Invalid or expired reset code',
      );
      expect(user.password).toBe('old-hash');
      expect(em.removeAndFlush).not.toHaveBeenCalled();
    });

    it('rejects an unknown email with the same error as a wrong PIN', async () => {
      userRepository.findOne.mockResolvedValue(null);

      const error = await resetError(resetDto('123456'));
      expect(error).toBeInstanceOf(BadRequestException);
      expect((error as BadRequestException).getStatus()).toBe(400);
      expect((error as BadRequestException).message).toBe(
        'Invalid or expired reset code',
      );
      expect(userRepository.findOneOrFail).not.toHaveBeenCalled();
      expect(em.removeAndFlush).not.toHaveBeenCalled();
    });

    it('rejects when the user has no reset row', async () => {
      const user = {
        email,
        password: 'old-hash',
        passwordReset: null,
      } as unknown as User;
      userRepository.findOne.mockResolvedValue(user);

      await expect(
        service.resetPassword(resetDto('123456')),
      ).rejects.toBeInstanceOf(BadRequestException);
      expect(user.password).toBe('old-hash');
      expect(em.removeAndFlush).not.toHaveBeenCalled();
    });

    it('changes the password and deletes the reset row for a valid PIN', async () => {
      const reset = {
        pin: '123456',
        expiresAt: new Date(Date.now() + 60_000),
      };
      const user = buildUser(reset);
      userRepository.findOne.mockResolvedValue(user);

      await service.resetPassword(resetDto('123456'));

      expect(user.password).not.toBe('old-hash');
      expect(await bcrypt.compare('NewPassword123!', user.password)).toBe(true);
      expect(user.passwordReset).toBeUndefined();
      expect(em.removeAndFlush).toHaveBeenCalledWith(reset);
    });
  });

  describe('sendPasswordResetEmail', () => {
    it('creates a new PIN row when the user has no reset row', async () => {
      const user = buildUser(undefined);
      userRepository.findOneOrFail.mockResolvedValue(user);

      await service.sendPasswordResetEmail(email);

      expect(emailService.sendEmailFromPrimaryAddress).toHaveBeenCalledTimes(1);
      const mail = sentMail();
      expect(mail.to).toBe(email);
      const pin = pinFromMail(mail);
      expect(pin).toMatch(/^\d{6}$/);

      expect(passwordResetRepository.create).toHaveBeenCalledTimes(1);
      const created = passwordResetRepository.create.mock.calls[0][0];
      expect(created.pin).toBe(pin);
      expect(created.user).toBe(user);
      expect(created.expiresAt).toBeInstanceOf(Date);
      const ttl = created.expiresAt.getTime() - Date.now();
      expect(ttl).toBeGreaterThan(14 * 60 * 1000);
      expect(ttl).toBeLessThanOrEqual(15 * 60 * 1000);
      expect(em.persistAndFlush).toHaveBeenCalledWith(created);
      expect(em.flush).not.toHaveBeenCalled();
    });

    it('creates a new PIN row when the passwordReset reference is null', async () => {
      const user = {
        email,
        password: 'old-hash',
        passwordReset: null,
      } as unknown as User;
      userRepository.findOneOrFail.mockResolvedValue(user);

      await expect(
        service.sendPasswordResetEmail(email),
      ).resolves.toBeUndefined();

      expect(passwordResetRepository.create).toHaveBeenCalledTimes(1);
      const created = passwordResetRepository.create.mock.calls[0][0];
      expect(created.user).toBe(user);
      expect(em.persistAndFlush).toHaveBeenCalledWith(created);
    });

    it('replaces an existing PIN and expiry instead of creating another row', async () => {
      const existing = {
        pin: '111111',
        expiresAt: new Date(Date.now() + 60_000),
      };
      const user = buildUser(existing);
      userRepository.findOneOrFail.mockResolvedValue(user);

      await service.sendPasswordResetEmail(email);

      const pin = pinFromMail(sentMail());
      expect(pin).toMatch(/^\d{6}$/);
      expect(existing.pin).toBe(pin);
      const ttl = existing.expiresAt.getTime() - Date.now();
      expect(ttl).toBeGreaterThan(14 * 60 * 1000);
      expect(ttl).toBeLessThanOrEqual(15 * 60 * 1000);
      expect(passwordResetRepository.create).not.toHaveBeenCalled();
      expect(em.persistAndFlush).not.toHaveBeenCalled();
      expect(em.flush).toHaveBeenCalledTimes(1);
    });
  });
});
