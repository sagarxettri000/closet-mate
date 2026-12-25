import { GarmentService } from './garment.service';

describe('GarmentService.clone', () => {
  it('keeps the source color when a clone has no color input', async () => {
    const entityManager = { persistAndFlush: jest.fn() };
    const source = {
      id: 10,
      name: 'Blue T-shirt',
      category: 't-shirts',
      color: 'blue',
    };
    const garmentRepository = {
      findOne: jest.fn().mockResolvedValue(source),
      create: jest.fn((data) => data),
      getEntityManager: jest.fn(() => entityManager),
    };
    const service = new GarmentService(
      garmentRepository as any,
      {} as any,
      {} as any,
      {} as any,
    );

    await service.clone(10, {
      name: 'Blue T-shirt (copy)',
      category: 't-shirts',
    });

    expect(garmentRepository.create).toHaveBeenCalledWith(
      expect.objectContaining({ color: 'blue' }),
    );
    expect(entityManager.persistAndFlush).toHaveBeenCalled();
  });
});
