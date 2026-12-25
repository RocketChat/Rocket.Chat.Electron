import { placePill } from './placePill';

const viewport = { width: 1000, height: 800 };
const pill = { width: 200, height: 30 };

describe('placePill', () => {
  it('centers the pill 8px above the field', () => {
    expect(
      placePill(
        { top: 700, bottom: 740, left: 100, width: 600 },
        pill,
        viewport
      )
    ).toEqual({ top: 662, left: 300 });
  });

  it('puts the pill below a field at the top of the window', () => {
    expect(
      placePill({ top: 10, bottom: 40, left: 100, width: 600 }, pill, viewport)
    ).toEqual({ top: 48, left: 300 });
  });

  it('keeps the pill inside the viewport edges', () => {
    expect(
      placePill({ top: 0, bottom: 800, left: 0, width: 20 }, pill, viewport)
    ).toEqual({ top: 762, left: 8 });
    expect(
      placePill({ top: 400, bottom: 440, left: 980, width: 20 }, pill, viewport)
    ).toEqual({ top: 362, left: 792 });
  });
});
