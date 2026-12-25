import { ForbiddenException } from '@nestjs/common';
import { WardrobeController } from './wardrobe.controller';

describe('WardrobeController clone MANAGE check', () => {
  let controller: WardrobeController;
  let garmentService: {
    findOne: jest.Mock;
    findAvailableFilters: jest.Mock;
    resolveCategoryLabel: jest.Mock;
    resolveColorLabel: jest.Mock;
    create: jest.Mock;
    clone: jest.Mock;
    update: jest.Mock;
  };
  let shareService: { canManage: jest.Mock };

  const garment = { id: 10, name: 'Shirt', category: 'tops', color: 'blue' };
  const i18n = { t: jest.fn((key: string) => key) } as any;
  const reqFor = (userId?: number) =>
    ({ user: userId == null ? undefined : { userId } }) as any;
  const makeReply = () => ({ redirect: jest.fn() }) as any;

  beforeEach(() => {
    garmentService = {
      findOne: jest.fn().mockResolvedValue(garment),
      findAvailableFilters: jest
        .fn()
        .mockResolvedValue({ categories: ['top'], sizes: [] }),
      resolveCategoryLabel: jest.fn((v: string) => v),
      resolveColorLabel: jest.fn((v: string) => v),
      create: jest.fn().mockResolvedValue({ id: 99 }),
      clone: jest.fn().mockResolvedValue({ id: 99 }),
      update: jest.fn().mockResolvedValue(garment),
    };
    shareService = { canManage: jest.fn() };

    // Construct directly so the class-level auth guard is not instantiated.
    controller = new WardrobeController(
      garmentService as any,
      shareService as any,
    );
  });

  it('rejects the clone form for a VIEW-only shared wardrobe', async () => {
    shareService.canManage.mockResolvedValue(false);

    await expect(
      controller.cloneForm(10, reqFor(5), i18n, '7'),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(shareService.canManage).toHaveBeenCalledWith(5, 7);
    expect(garmentService.findOne).not.toHaveBeenCalled();
  });

  it('rejects the clone POST for a VIEW-only shared wardrobe without cloning', async () => {
    shareService.canManage.mockResolvedValue(false);
    const reply = makeReply();

    await expect(
      controller.cloneCreate(
        10,
        { name: 'Copy', category: 'top' },
        reqFor(5),
        reply,
        '7',
      ),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(shareService.canManage).toHaveBeenCalledWith(5, 7);
    expect(garmentService.clone).not.toHaveBeenCalled();
    expect(reply.redirect).not.toHaveBeenCalled();
  });

  it('allows the clone form for a MANAGE shared wardrobe', async () => {
    shareService.canManage.mockResolvedValue(true);

    const result = await controller.cloneForm(10, reqFor(5), i18n, '7');

    expect(shareService.canManage).toHaveBeenCalledWith(5, 7);
    expect(garmentService.findOne).toHaveBeenCalledWith(10, 5, 7);
    expect(garmentService.findAvailableFilters).not.toHaveBeenCalled();
    expect(result.garment).toBe(garment);
    expect(result.isClone).toBe(true);
    expect(result.categories).toContainEqual(
      expect.objectContaining({
        value: 'tops',
        selectedAttribute: 'selected',
      }),
    );
  });

  it('allows the clone POST for a MANAGE shared wardrobe and redirects to the copy', async () => {
    shareService.canManage.mockResolvedValue(true);
    const reply = makeReply();

    await controller.cloneCreate(
      10,
      { name: 'Copy', category: 'hoodies' },
      reqFor(5),
      reply,
      '7',
    );

    expect(shareService.canManage).toHaveBeenCalledWith(5, 7);
    expect(garmentService.findOne).toHaveBeenCalledWith(10, 5, 7);
    expect(garmentService.clone).toHaveBeenCalledWith(
      10,
      {
        name: 'Copy',
        category: 'hoodies',
      },
      5,
    );
    expect(reply.redirect).toHaveBeenCalledWith('/wardrobe/99', 302);
  });

  it('skips the share check when the owner clones from their own wardrobe', async () => {
    await controller.cloneForm(10, reqFor(7), i18n, '7');

    expect(shareService.canManage).not.toHaveBeenCalled();
    expect(garmentService.findOne).toHaveBeenCalledWith(10, 7, 7);
  });

  it('updates only the fields shown in the garment form', async () => {
    const reply = makeReply();

    await controller.update(
      10,
      { name: 'Blue Shirt', category: 't-shirts' },
      reqFor(7),
      reply,
      undefined,
    );

    expect(garmentService.update).toHaveBeenCalledWith(
      10,
      { name: 'Blue Shirt', category: 't-shirts' },
      7,
      7,
    );
    expect(reply.redirect).toHaveBeenCalledWith('/wardrobe/10', 302);
  });

  it('offers the requested garment categories and color options', async () => {
    const result = await controller.newForm(reqFor(7), i18n, undefined);

    expect(result.categories.map(({ value }) => value)).toEqual([
      't-shirts',
      'shirts',
      'sweaters',
      'sweatshirts',
      'hoodies',
      'jackets',
      'coats',
      'blazers-suits',
      'jeans',
      'pants-trousers',
      'joggers-sweatpants',
      'shorts',
      'tracksuits-activewear',
      'traditional-ethnic-wear',
      'sleepwear-pajamas',
      'innerwear-underwear',
      'socks',
      'cap',
    ]);
    expect(result.colors.map(({ value }) => value)).toEqual([
      'red',
      'pink',
      'orange',
      'yellow',
      'green',
      'blue',
      'purple',
      'black',
      'white',
      'grey',
      'beige',
      'brown',
      'gold',
      'silver',
      'pattern',
      'other',
    ]);
    expect(result).not.toHaveProperty('colorValues');
  });

  it('saves the selected color when creating a garment', async () => {
    const reply = makeReply();

    await controller.create(
      { name: 'Blue Shirt', category: 'shirts', color: 'blue' },
      reqFor(7),
      reply,
      undefined,
    );

    expect(garmentService.create).toHaveBeenCalledWith(
      { name: 'Blue Shirt', category: 'shirts', color: 'blue' },
      7,
    );
    expect(reply.redirect).toHaveBeenCalledWith('/wardrobe/99?created=1', 302);
  });
});
