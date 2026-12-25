import { OutfitService } from './outfit.service';

jest.mock('@mikro-orm/core', () => {
  const actual = jest.requireActual('@mikro-orm/core');
  return {
    ...actual,
    wrap: (entity: Record<string, unknown>) => ({
      assign: (values: Record<string, unknown>) =>
        Object.assign(entity, values),
    }),
  };
});

describe('OutfitService garment owner filter', () => {
  let service: OutfitService;
  let outfitRepository: {
    create: jest.Mock;
    findOne: jest.Mock;
    getEntityManager: jest.Mock;
  };
  let garmentRepository: { find: jest.Mock };
  let userRepository: { findOneOrFail: jest.Mock };
  let em: { persistAndFlush: jest.Mock; flush: jest.Mock };

  const makeOutfit = () => ({
    id: 3,
    name: 'Old',
    notes: null,
    slots: [],
    favorite: false,
    owner: null as unknown,
    garments: { set: jest.fn() },
  });

  const slots = [
    { category: 'top', garmentId: 1 },
    { category: 'bottom', garmentId: 2 },
  ];

  beforeEach(() => {
    em = {
      persistAndFlush: jest.fn().mockResolvedValue(undefined),
      flush: jest.fn().mockResolvedValue(undefined),
    };
    outfitRepository = {
      create: jest.fn(() => makeOutfit()),
      findOne: jest.fn(),
      getEntityManager: jest.fn(() => em),
    };
    garmentRepository = {
      find: jest.fn().mockResolvedValue([]),
    };
    userRepository = {
      findOneOrFail: jest.fn(),
    };

    service = new OutfitService(
      outfitRepository as any,
      garmentRepository as any,
      userRepository as any,
      {} as any,
    );
  });

  describe('create', () => {
    it('only links garments owned by the signed-in user', async () => {
      const owned = [{ id: 1 }];
      garmentRepository.find.mockResolvedValue(owned);
      const user = { id: 7 };
      userRepository.findOneOrFail.mockResolvedValue(user);

      const result = await service.create({ name: 'Fit', slots } as any, 7);

      expect(garmentRepository.find).toHaveBeenCalledWith({
        id: { $in: [1, 2] },
        owner: { id: 7 },
      });
      expect(result.garments.set).toHaveBeenCalledWith(owned);
      expect(result.owner).toBe(user);
      expect(em.persistAndFlush).toHaveBeenCalledWith(result);
    });

    it('only links ownerless garments when auth is disabled', async () => {
      const result = await service.create(
        { name: 'Fit', slots } as any,
        undefined,
      );

      expect(garmentRepository.find).toHaveBeenCalledWith({
        id: { $in: [1, 2] },
        owner: null,
      });
      expect(userRepository.findOneOrFail).not.toHaveBeenCalled();
      expect(result.owner).toBeNull();
      expect(em.persistAndFlush).toHaveBeenCalledWith(result);
    });
  });

  describe('update', () => {
    it('only links garments owned by the signed-in user', async () => {
      const outfit = makeOutfit();
      outfit.owner = { id: 7 };
      outfitRepository.findOne.mockResolvedValue(outfit);
      const owned = [{ id: 5 }];
      garmentRepository.find.mockResolvedValue(owned);

      await service.update(
        3,
        {
          slots: [
            { category: 'top', garmentId: 5 },
            { category: 'top', garmentId: 6 },
          ],
        } as any,
        7,
      );

      expect(garmentRepository.find).toHaveBeenCalledWith({
        id: { $in: [5, 6] },
        owner: { id: 7 },
      });
      expect(outfit.garments.set).toHaveBeenCalledWith(owned);
      expect(em.flush).toHaveBeenCalledTimes(1);
    });

    it('only links ownerless garments when auth is disabled', async () => {
      const outfit = makeOutfit();
      outfitRepository.findOne.mockResolvedValue(outfit);

      await service.update(
        3,
        { slots: [{ category: 'top', garmentId: 5 }] } as any,
        undefined,
      );

      expect(garmentRepository.find).toHaveBeenCalledWith({
        id: { $in: [5] },
        owner: null,
      });
      expect(em.flush).toHaveBeenCalledTimes(1);
    });
  });

  describe('toggleFavorite', () => {
    it('toggles favorite on and flushes', async () => {
      const outfit = makeOutfit();
      outfitRepository.findOne.mockResolvedValue(outfit);

      const result = await service.toggleFavorite(3);

      expect(result.favorite).toBe(true);
      expect(em.flush).toHaveBeenCalledTimes(1);
    });

    it('toggles favorite off for an already favorited outfit', async () => {
      const outfit = { ...makeOutfit(), favorite: true };
      outfitRepository.findOne.mockResolvedValue(outfit);

      const result = await service.toggleFavorite(3);

      expect(result.favorite).toBe(false);
      expect(em.flush).toHaveBeenCalledTimes(1);
    });
  });
});
